import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createConnection, createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { SshJumpTunnel } from '../../packages/node-bridge/dist/ssh-jump.js';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const nativeCapabilities = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], {
    encoding: 'utf8',
    windowsHide: true,
  }),
).capabilities;

async function eventually(predicate, label, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() >= deadline) throw new Error(label);
    await delay(25);
  }
}

const fakeSsh = `import net from 'node:net';
import { appendFileSync } from 'node:fs';
const log = process.argv[2];
const args = process.argv.slice(3);
appendFileSync(log, JSON.stringify({ phase: 'start', args }) + '\\n');
process.on('exit', () => appendFileSync(log, JSON.stringify({ phase: 'stop', args }) + '\\n'));
const index = args.indexOf('-W');
const spec = index >= 0 ? args[index + 1] : '';
const match = /^(?:\\[([^\\]]+)\\]|([^:]+)):(\\d+)$/.exec(spec || '');
if (!match) process.exit(2);
const socket = net.connect({ host: match[1] || match[2], port: Number(match[3]) });
process.stdin.pipe(socket);
socket.pipe(process.stdout);
socket.on('error', () => process.exit(3));
process.stdin.on('error', () => {});
`;

test(
  'ssh tunnel isolation: foreign, unauthenticated and malformed clients never spawn SSH or reach the target',
  { timeout: 20000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'bridge-ssh-isolation-'));
    const scriptPath = join(root, 'fake-ssh.mjs');
    const logPath = join(root, 'ssh-args.jsonl');
    const keyPath = join(root, 'id_ed25519');
    const knownHosts = join(root, 'known_hosts');
    await writeFile(scriptPath, fakeSsh);
    await writeFile(keyPath, 'synthetic test key file, never read by fake ssh');
    await writeFile(knownHosts, '[127.0.0.1]:22 ssh-ed25519 synthetic');
    const targetSockets = new Set();
    let targetConnections = 0;
    const target = createNetServer((socket) => {
      targetConnections++;
      targetSockets.add(socket);
      socket.on('close', () => targetSockets.delete(socket));
      socket.on('error', () => {});
      socket.on('data', (chunk) => socket.write(chunk));
    });
    await new Promise((resolve) => target.listen(0, '127.0.0.1', resolve));
    const targetPort = target.address().port;
    const authority = `127.0.0.1:${targetPort}`;
    const auth = { username: 'bridge-ssh', password: '7'.repeat(64) };
    const basic = Buffer.from(`${auth.username}:${auth.password}`).toString(
      'base64',
    );
    let failures = 0;
    const tunnel = new SshJumpTunnel({
      route: {
        host: 'jump.invalid',
        port: 22,
        username: 'jump-user',
        identityFile: keyPath,
        knownHostsFile: knownHosts,
        sshExecutable: process.execPath,
        sshExecutableArgs: [scriptPath, logPath],
      },
      targetHost: '127.0.0.1',
      targetPort,
      proxyAuth: auth,
      connectMs: 2000,
      onFailure: () => {
        failures++;
      },
    });
    let client;
    try {
      const tunnelPort = await tunnel.start();
      const reject = async (request, status) => {
        const socket = createConnection({
          host: '127.0.0.1',
          port: tunnelPort,
        });
        socket.on('error', () => {});
        let response = '';
        let settled = false;
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve();
          }, 3000);
          timer.unref();
          socket.once('connect', () => socket.write(request));
          socket.on('data', (chunk) => {
            response += chunk.toString('latin1');
            if (response.includes('\r\n\r\n') && !settled) {
              settled = true;
              clearTimeout(timer);
              socket.destroy();
              resolve();
            }
          });
          socket.once('close', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
          });
        });
        assert.ok(
          response.startsWith(`HTTP/1.1 ${status} `),
          `expected ${status}, got ${JSON.stringify(response)}`,
        );
        assert.equal(targetConnections, 0);
        assert.equal(failures, 0);
        assert.equal(await readFile(logPath, 'utf8').catch(() => ''), '');
      };
      await reject(
        `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`,
        407,
      );
      await reject(
        `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Authorization: Basic ${Buffer.from(
          `${auth.username}:${'8'.repeat(64)}`,
        ).toString('base64')}\r\n\r\n`,
        407,
      );
      await reject(
        `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Authorization: Basic ${basic}\r\nX-Foreign: 1\r\n\r\n`,
        400,
      );
      await reject(
        `CONNECT ${authority} HTTP/1.1\r\nHost: other.example:3389\r\nProxy-Authorization: Basic ${basic}\r\n\r\n`,
        400,
      );
      await reject(
        `CONNECT 127.0.0.1:${targetPort + 1} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort + 1}\r\nProxy-Authorization: Basic ${basic}\r\n\r\n`,
        403,
      );
      await reject(
        `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Authorization: Basic ${basic}\r\n\r\npadding`,
        400,
      );
      await reject('X'.repeat(4200), 400);

      const request = `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Authorization: Basic ${basic}\r\n\r\n`;
      client = createConnection({ host: '127.0.0.1', port: tunnelPort });
      client.on('error', () => {});
      let received = '';
      let payloadSent = false;
      await new Promise((resolve, rejectPromise) => {
        const timer = setTimeout(
          () =>
            rejectPromise(
              new Error(`valid tunnel timeout: ${JSON.stringify(received)}`),
            ),
          5000,
        );
        client.once('connect', () => client.write(request));
        client.on('data', (chunk) => {
          received += chunk.toString('latin1');
          if (
            !payloadSent &&
            received.includes('HTTP/1.1 200 Connection Established\r\n\r\n')
          ) {
            payloadSent = true;
            client.write('hello-from-worker');
          }
          if (received.includes('hello-from-worker')) {
            clearTimeout(timer);
            resolve();
          }
        });
        client.once('close', () => {
          if (!received.includes('hello-from-worker')) {
            clearTimeout(timer);
            rejectPromise(new Error(`valid tunnel closed: ${received}`));
          }
        });
      });
      client.destroy();
      assert.match(
        received,
        /^HTTP\/1\.1 200 Connection Established\r\n\r\nhello-from-worker$/,
      );
      assert.equal(targetConnections, 1);
      assert.equal(failures, 0);
      const log = (await readFile(logPath, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      assert.equal(log[0].phase, 'start');
      assert(log[0].args.includes('-W'));
      assert.equal(log[0].args[log[0].args.indexOf('-W') + 1], `${authority}`);
      assert(!log[0].args.join('\n').includes(auth.password));
      await assert.rejects(
        new Promise((resolveConnect, rejectConnect) => {
          const second = createConnection({
            host: '127.0.0.1',
            port: tunnelPort,
          });
          second.once('connect', () => {
            second.destroy();
            resolveConnect();
          });
          second.once('error', rejectConnect);
        }),
        (error) => error.code === 'ECONNREFUSED',
      );
    } finally {
      client?.destroy();
      for (const socket of targetSockets) socket.destroy();
      await tunnel.close().catch(() => {});
      await new Promise((resolve) => target.close(resolve));
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test(
  'linked worker: SSH jump policy tunnels TLS peer with strict host-key options and no secret disclosure',
  {
    skip:
      !nativeCapabilities.connectCore ||
      !nativeCapabilities.rdpServerName ||
      !nativeCapabilities.rdpProxy ||
      !nativeCapabilities.rdpProxyAuth,
    timeout: 30000,
  },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'bridge-ssh-jump-'));
    const runtimeRoot = join(root, 'runtime');
    const scriptPath = join(root, 'fake-ssh.mjs');
    const logPath = join(root, 'ssh-args.jsonl');
    const keyPath = join(root, 'id_ed25519');
    const knownHosts = join(root, 'known_hosts');
    await writeFile(scriptPath, fakeSsh);
    await writeFile(keyPath, 'synthetic test key file, never read by fake ssh');
    await writeFile(knownHosts, '[127.0.0.1]:22 ssh-ed25519 synthetic');
    const secret = 'sentinel-target-password';
    try {
      await withRdpTlsFixture(async (endpoint) => {
        const runtime = join(runtimeRoot);
        await mkdirSafe(runtime);
        const worker = new WorkerProcess({
          workerPath,
          runtimeRoot: runtime,
        });
        const prompts = [];
        const states = [];
        let terminal;
        const settled = new Promise((done) => {
          worker.on('rdp-state', (value) => {
            states.push(
              `${value.state}:${value.error ?? ''}:${value.nativeError ?? ''}`,
            );
            if (value.state === 'connected') done(value);
            if (['failed', 'closed'].includes(value.state)) {
              terminal = value;
              done(value);
            }
          });
        });
        worker.on('certificate', (prompt) => {
          prompts.push(prompt.fingerprint);
          void worker.decideCertificate(prompt, false).catch(() => {});
        });
        try {
          await worker.start();
          await worker.connect(
            {
              target: {
                host: '127.0.0.1',
                port: endpoint.port,
                serverName: 'localhost',
              },
              auth: { username: 'rdp-user', password: secret },
              ssh: { host: '127.0.0.1', username: 'jump-user' },
              security: { protocol: 'tls', certificatePolicy: 'prompt' },
              timeouts: { connectMs: 4000, tcpAckMs: 1000 },
            },
            undefined,
            {
              sshJump: {
                allowedTargets: [
                  { host: '127.0.0.1', port: 22, username: 'jump-user' },
                ],
                identityFile: keyPath,
                knownHostsFile: knownHosts,
                sshExecutable: process.execPath,
                sshExecutableArgs: [scriptPath, logPath],
              },
            },
          );
          await Promise.race([
            settled,
            delay(5000).then(() => {
              throw new Error('ssh jump timeout');
            }),
          ]);
          assert.equal(terminal?.state, 'failed');
          assert.equal(terminal?.error, 'RDP_CERTIFICATE_REJECTED');
          assert.equal(prompts.length, 1);
          assert.equal(prompts[0], endpoint.fingerprint);
          assert.equal(endpoint.connections, 1);
          assert.equal(endpoint.applicationBytes, 0);
          const log = (await readFile(logPath, 'utf8'))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line));
          assert.equal(log[0].phase, 'start');
          const args = log[0].args;
          const at = (flag) => args[args.indexOf(flag) + 1];
          assert.equal(at('-i'), keyPath);
          assert.equal(at('-l'), 'jump-user');
          assert.equal(args[args.indexOf('-o') + 1], 'IdentitiesOnly=yes');
          assert(args.includes('BatchMode=yes'));
          assert(args.includes('StrictHostKeyChecking=yes'));
          assert(args.includes(`UserKnownHostsFile="${knownHosts}"`));
          assert.equal(at('-W'), `127.0.0.1:${endpoint.port}`);
          assert(!JSON.stringify(log).includes(secret));
        } finally {
          await worker.close().catch(() => {});
        }
        assert.deepEqual(await readdir(runtime), []);
      });
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test(
  'linked worker: SSH jump process failure fails closed without opening a direct target connection',
  {
    skip:
      !nativeCapabilities.connectCore ||
      !nativeCapabilities.rdpServerName ||
      !nativeCapabilities.rdpProxy ||
      !nativeCapabilities.rdpProxyAuth,
    timeout: 30000,
  },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'bridge-ssh-jump-fail-'));
    const runtimeRoot = join(root, 'runtime');
    const scriptPath = join(root, 'fake-ssh-fail.mjs');
    const logPath = join(root, 'ssh-args.jsonl');
    const keyPath = join(root, 'id_ed25519');
    const knownHosts = join(root, 'known_hosts');
    await writeFile(
      scriptPath,
      `import { appendFileSync } from 'node:fs';\nappendFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)) + '\\n');\nprocess.exit(3);\n`,
    );
    await writeFile(keyPath, 'synthetic key');
    await writeFile(knownHosts, 'synthetic known_hosts');
    try {
      await withRdpTlsFixture(async (endpoint) => {
        await mkdirSafe(runtimeRoot);
        const worker = new WorkerProcess({
          workerPath,
          runtimeRoot: runtimeRoot,
        });
        const states = [];
        let terminal;
        let failure;
        worker.on('rdp-state', (value) => {
          states.push(
            `${value.state}:${value.error ?? ''}:${value.nativeError ?? ''}`,
          );
          if (['failed', 'closed'].includes(value.state)) terminal = value;
        });
        worker.on('failure', (error) => {
          failure = error;
        });
        try {
          await worker.start();
          const policy = {
            sshJump: {
              allowedTargets: [{ host: '127.0.0.1', username: 'jump-user' }],
              identityFile: keyPath,
              knownHostsFile: knownHosts,
              sshExecutable: process.execPath,
              sshExecutableArgs: [scriptPath, logPath],
            },
          };
          await worker
            .connect(
              {
                target: {
                  host: '127.0.0.1',
                  port: endpoint.port,
                  serverName: 'localhost',
                },
                auth: {
                  username: 'rdp-user',
                  password: 'sentinel-failure-secret',
                },
                ssh: { host: '127.0.0.1', username: 'jump-user' },
                security: { protocol: 'tls', certificatePolicy: 'strict' },
                timeouts: { connectMs: 1200, tcpAckMs: 1000 },
              },
              undefined,
              policy,
            )
            .catch(() => {});
          await eventually(() => Boolean(terminal || failure), 'ssh failure');
          assert.equal(endpoint.connections, 0);
          const log = JSON.parse(
            (await readFile(logPath, 'utf8')).trim().split('\n')[0],
          );
          assert(log.includes('-W'));
          assert(!JSON.stringify(log).includes('sentinel-failure-secret'));
        } finally {
          await worker.close().catch(() => {});
        }
        assert.deepEqual(await readdir(runtimeRoot), []);
      });
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

async function mkdirSafe(path) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(path, { recursive: true });
}
