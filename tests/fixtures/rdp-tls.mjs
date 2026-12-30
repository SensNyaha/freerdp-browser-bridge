import net from 'node:net';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

export async function gitNativeOpenSsl() {
  const { stdout } = await promisify(execFile)('where.exe', ['git.exe'], {
    windowsHide: true,
    timeout: 5000,
  });
  for (const executable of stdout.split(/\r?\n/).filter(Boolean)) {
    const directory = dirname(executable);
    for (const root of [
      resolve(directory, '..'),
      resolve(directory, '..', '..'),
      resolve(directory, '..', '..', '..'),
    ])
      for (const architecture of ['ucrt64', 'mingw64']) {
        const candidate = join(root, architecture, 'bin', 'openssl.exe');
        if (existsSync(candidate)) return candidate;
      }
  }
  throw new Error('Git for Windows native OpenSSL is unavailable');
}

/** Local adversarial RDP negotiation/TLS endpoint. Does not implement an RDP desktop. */
export async function createRdpTlsFixture(
  host = '127.0.0.1',
  port = 0,
  options = {},
) {
  if (!['127.0.0.1', '::1'].includes(host))
    throw new Error('TLS fixture host must be loopback');
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error('TLS fixture port must be bounded');
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some(
      (key) => key !== 'expired' && key !== 'restrictedAdmin',
    ) ||
    (options.expired !== undefined && typeof options.expired !== 'boolean') ||
    (options.restrictedAdmin !== undefined &&
      typeof options.restrictedAdmin !== 'boolean')
  )
    throw new Error('TLS fixture options are invalid');
  const directory = await mkdtemp(join(tmpdir(), 'bridge-tls-fixture-'));
  const sockets = new Set();
  let server;
  let applicationBytes = 0;
  let connections = 0;
  try {
    const openssl =
      process.platform === 'win32' ? await gitNativeOpenSsl() : 'openssl';
    const runOpenSsl = (args) =>
      promisify(execFile)(openssl, args, {
        cwd: directory,
        windowsHide: true,
        timeout: 15000,
        // The system CLI must use its own matching libraries, not the worker's
        // private SDK LD_LIBRARY_PATH. This only generates a dummy certificate.
        env: Object.fromEntries(
          ['SystemRoot', 'WINDIR', 'PATH'].flatMap((key) =>
            process.env[key] === undefined ? [] : [[key, process.env[key]]],
          ),
        ),
      });
    if (options.expired) {
      await mkdir(join(directory, 'newcerts'));
      await writeFile(join(directory, 'index.txt'), '');
      await writeFile(join(directory, 'serial'), '01');
      await writeFile(
        join(directory, 'ca.cnf'),
        [
          '[ ca ]',
          'default_ca = CA_default',
          '[ CA_default ]',
          'dir = .',
          'database = ./index.txt',
          'new_certs_dir = ./newcerts',
          'serial = ./serial',
          'default_md = sha256',
          'policy = policy_any',
          'copy_extensions = copy',
          '[ policy_any ]',
          'commonName = supplied',
          '[ v3_req ]',
          'basicConstraints = critical,CA:TRUE',
          'subjectAltName = DNS:localhost',
          '',
        ].join('\n'),
      );
      await runOpenSsl([
        'req',
        '-new',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-subj',
        '/CN=localhost',
        '-keyout',
        'fixture-key.pem',
        '-out',
        'ca.csr',
      ]);
      await runOpenSsl([
        'ca',
        '-batch',
        '-config',
        'ca.cnf',
        '-selfsign',
        '-keyfile',
        'fixture-key.pem',
        '-in',
        'ca.csr',
        '-out',
        'fixture-cert.pem',
        '-startdate',
        '20200101000000Z',
        '-enddate',
        '20200201000000Z',
        '-extensions',
        'v3_req',
        '-notext',
      ]);
    } else
      await runOpenSsl([
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost',
        '-keyout',
        'fixture-key.pem',
        '-out',
        'fixture-cert.pem',
      ]);
    const certificate = await readFile(join(directory, 'fixture-cert.pem'));
    const fingerprint =
      'sha256:' +
      new X509Certificate(certificate).fingerprint256
        .replaceAll(':', '')
        .toLowerCase();
    const secureContext = tls.createSecureContext({
      key: await readFile(join(directory, 'fixture-key.pem')),
      cert: certificate,
      minVersion: 'TLSv1.2',
    });
    server = net.createServer((socket) => {
      ++connections;
      sockets.add(socket);
      socket.on('error', () => {});
      socket.once('close', () => sockets.delete(socket));
      let request = Buffer.alloc(0);
      const negotiate = (chunk) => {
        request = Buffer.concat([request, chunk]);
        if (request.length > 4096) {
          socket.destroy();
          return;
        }
        if (request.length < 4 || request.length < request.readUInt16BE(2))
          return;
        socket.off('data', negotiate);
        // X.224 Connection Confirm with RDP_NEG_RSP selecting PROTOCOL_SSL or,
        // when advertising restricted-admin support, PROTOCOL_HYBRID.
        socket.write(
          Buffer.from(
            options.restrictedAdmin
              ? '030000130ed000001234000208080002000000'
              : '030000130ed000001234000200080001000000',
            'hex',
          ),
          () => {
            if (socket.destroyed) return;
            const encrypted = new tls.TLSSocket(socket, {
              isServer: true,
              secureContext,
            });
            sockets.add(encrypted);
            encrypted.on('error', () => {});
            encrypted.once('close', () => sockets.delete(encrypted));
            encrypted.on('data', (data) => {
              applicationBytes += data.length;
            });
          },
        );
      };
      socket.on('data', negotiate);
    });
    await new Promise((done, reject) => {
      server.once('error', reject);
      server.listen({ port, host, ipv6Only: host === '::1' }, done);
    });
    return {
      fingerprint,
      certificatePath: join(directory, 'fixture-cert.pem'), // Public fixture CA, never its private key.
      port: server.address().port,
      get connections() {
        return connections;
      },
      get applicationBytes() {
        return applicationBytes;
      },
      async close() {
        for (const socket of sockets) socket.destroy();
        await new Promise((done) => server.close(done));
        await rm(directory, { recursive: true, force: true, maxRetries: 3 });
      },
    };
  } catch (cause) {
    for (const socket of sockets) socket.destroy();
    if (server?.listening) await new Promise((done) => server.close(done));
    await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    const error = new Error('TLS fixture initialization failed');
    if (cause?.code === 'EADDRINUSE') error.code = 'TLS_FIXTURE_PORT_BUSY';
    throw error;
  }
}

/** Own the endpoint across the entire caller setup, including rejected constructors. */
export async function withRdpTlsFixture(
  run,
  host = '127.0.0.1',
  port = 0,
  options = {},
) {
  const endpoint = await createRdpTlsFixture(host, port, options);
  try {
    return await run(endpoint);
  } finally {
    await endpoint.close();
  }
}
