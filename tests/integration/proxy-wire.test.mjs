import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';
import {
  Kind,
  PacketDecoder,
  decodeBuild,
  decodeConnectionState,
  encodeConnectionSettings,
  encodePacket,
  helloPayload,
} from '../../packages/protocol/dist/index.js';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const { capabilities: nativeCapabilities } = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], { encoding: 'utf8' }),
);

async function runProxy(
  proxy,
  port,
  { host = '127.0.0.1', connectMs = 3000, credentials } = {},
) {
  const cwd = await mkdtemp(join(tmpdir(), 'bridge-proxy-wire-'));
  const config = encodeConnectionSettings({
    proxy: credentials ? { ...proxy, auth: true } : proxy,
    host,
    port,
    username: 'synthetic',
    domain: '',
    width: 1024,
    height: 768,
    colorDepth: 32,
    security: 2,
    certificatePolicy: 0,
    minimumTls: 2,
    connectMs,
    tcpAckMs: 1000,
  });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(no|https?)_proxy$/i.test(key),
    ),
  );
  // Explicit and direct routes must both be independent of the environment.
  env.NO_PROXY = '*';
  env.HTTPS_PROXY = 'http://127.0.0.1:1';
  const child = spawn(workerPath, [], {
    cwd,
    env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const ended = once(child, 'close');
  const decoder = new PacketDecoder();
  let result;
  let hello;
  let configured = false;
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.stdout.on('data', (chunk) =>
    decoder.push(chunk, ({ kind, payload }) => {
      if (kind === Kind.HelloAck) hello = decodeBuild(payload);
      if (kind === Kind.ConfigureAck) configured = true;
      if (kind === Kind.State) {
        const state = decodeConnectionState(payload);
        if (state.state === 'closed' || state.state === 'failed') {
          result = state;
          child.stdin.end(
            encodePacket({
              kind: Kind.Shutdown,
              requestId: 5n,
              payload: Buffer.alloc(0),
            }),
          );
        }
      }
    }),
  );
  const timer = setTimeout(() => child.kill(), 8000);
  try {
    const password = Buffer.from('synthetic-IPC-sentinel');
    const secret = credentials
      ? Buffer.concat([
          Buffer.from([
            0,
            password.length,
            credentials.username.length,
            credentials.password.length,
          ]),
          password,
          Buffer.from(credentials.username),
          Buffer.from(credentials.password),
        ])
      : password;
    const packets = [
      [Kind.Hello, helloPayload()],
      [Kind.Configure, config],
      [Kind.Secret, secret],
      [Kind.Connect, Buffer.alloc(0)],
    ];
    for (const [i, [kind, payload]] of packets.entries())
      child.stdin.write(
        encodePacket({ kind, requestId: BigInt(i + 1), payload }),
      );
    assert.equal((await ended)[0], 0);
    decoder.finish();
    assert.equal(hello?.capabilities.rdpProxy, true);
    assert.equal(configured, true);
    assert(result);
    return result;
  } finally {
    clearTimeout(timer);
    await rm(cwd, { recursive: true, force: true });
  }
}

for (const type of ['http', 'socks5']) {
  for (const accepted of [true, false]) {
    test(
      `native ${type} proxy authentication ${accepted ? 'permits the tunnel' : 'fails closed'}`,
      { skip: !nativeCapabilities.rdpProxyAuth, timeout: 15000 },
      () =>
        withRdpTlsFixture(async (endpoint) => {
          const credentials = {
            username: 'proxy-only-user',
            password: 'proxy-only-secret',
          };
          const sockets = new Set();
          let verifiedCredentials = false;
          const proxy = createServer((socket) => {
            sockets.add(socket);
            socket.on('error', () => socket.destroy());
            let bytes = Buffer.alloc(0);
            let phase = 0;
            function tunnel() {
              socket.off('data', read);
              const target = connect(endpoint.port, '127.0.0.1');
              sockets.add(target);
              target.on('error', () => socket.destroy());
              socket.once('close', () => target.destroy());
              target.once('connect', () => {
                socket.write(
                  type === 'http'
                    ? 'HTTP/1.1 200 OK\r\n\r\n'
                    : Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]),
                );
                socket.pipe(target).pipe(socket);
              });
            }
            function read(chunk) {
              if (bytes.length + chunk.length > 2048) return socket.destroy();
              bytes = Buffer.concat([bytes, chunk]);
              if (type === 'http') {
                const header = bytes.toString('ascii');
                if (!header.endsWith('\r\n\r\n')) return;
                const basic = Buffer.from(
                  credentials.username + ':' + credentials.password,
                ).toString('base64');
                verifiedCredentials =
                  header.startsWith(
                    `CONNECT 127.0.0.1:${endpoint.port} HTTP/1.1\r\n`,
                  ) &&
                  header
                    .split('\r\n')
                    .includes('Proxy-Authorization: Basic ' + basic);
                if (!verifiedCredentials || !accepted)
                  return socket.end(
                    'HTTP/1.1 407 Proxy Authentication Required\r\n\r\n',
                  );
                return tunnel();
              }
              if (phase === 0) {
                if (bytes.length < 3) return;
                if (!bytes.equals(Buffer.from([5, 1, 2])))
                  return socket.destroy();
                bytes = Buffer.alloc(0);
                phase = 1;
                socket.write(Buffer.from([5, 2]));
                return;
              }
              if (phase === 1) {
                const auth = Buffer.concat([
                  Buffer.from([1, credentials.username.length]),
                  Buffer.from(credentials.username),
                  Buffer.from([credentials.password.length]),
                  Buffer.from(credentials.password),
                ]);
                if (bytes.length < auth.length) return;
                verifiedCredentials = bytes.equals(auth);
                if (!verifiedCredentials || !accepted)
                  return socket.end(Buffer.from([1, 1]));
                bytes = Buffer.alloc(0);
                phase = 2;
                socket.write(Buffer.from([1, 0]));
                return;
              }
              if (bytes.length < 10) return;
              if (
                bytes.length !== 10 ||
                !bytes
                  .subarray(0, 8)
                  .equals(Buffer.from([5, 1, 0, 1, 127, 0, 0, 1])) ||
                bytes.readUInt16BE(8) !== endpoint.port
              )
                return socket.destroy();
              tunnel();
            }
            socket.on('data', read);
          });
          proxy.listen(0, '127.0.0.1');
          await once(proxy, 'listening');
          try {
            const result = await runProxy(
              { type, host: '127.0.0.1', port: proxy.address().port },
              endpoint.port,
              { credentials },
            );
            assert.equal(verifiedCredentials, true);
            assert.equal(
              result.error,
              accepted ? 'RDP_CERTIFICATE_REJECTED' : 'RDP_CONNECT_FAILED',
            );
            assert.equal(endpoint.connections, accepted ? 1 : 0);
            assert.equal(endpoint.applicationBytes, 0);
          } finally {
            for (const socket of sockets) socket.destroy();
            await new Promise((done) => proxy.close(done));
          }
        }),
    );
  }
  for (const host of ['127.0.0.1', 'rdp.example.test', '::1']) {
    const ipv6 = host === '::1';
    test(
      `native ${type} proxy carries RDP negotiation for ${host} to the TLS peer`,
      {
        skip:
          !nativeCapabilities.rdpProxy ||
          (ipv6 && !nativeCapabilities.rdpProxyIpv6),
        timeout: 15000,
      },
      () =>
        withRdpTlsFixture(
          async (endpoint) => {
            const sockets = new Set();
            let tunnels = 0;
            let admissions = 0;
            const proxy = createServer((socket) => {
              admissions++;
              sockets.add(socket);
              socket.on('error', () => socket.destroy());
              socket.on('close', () => sockets.delete(socket));
              let bytes = Buffer.alloc(0);
              let greeting = type === 'socks5';
              const read = (chunk) => {
                if (bytes.length + chunk.length > 2048) return socket.destroy();
                bytes = Buffer.concat([bytes, chunk]);
                if (greeting) {
                  if (bytes.length < 2 || bytes.length < 2 + bytes[1]) return;
                  if (
                    bytes[0] !== 5 ||
                    !bytes.subarray(2, 2 + bytes[1]).includes(0)
                  )
                    return socket.destroy();
                  bytes = bytes.subarray(2 + bytes[1]);
                  greeting = false;
                  socket.write(Buffer.from([5, 0]));
                }
                const header = bytes.indexOf('\r\n\r\n');
                const length =
                  type === 'http'
                    ? header + 4
                    : bytes[3] === 1
                      ? 10
                      : bytes[3] === 4
                        ? 22
                        : bytes[3] === 3
                          ? 7 + bytes[4]
                          : 0;
                if (
                  type === 'http'
                    ? header < 0
                    : !length || bytes.length < length
                )
                  return;
                const expected =
                  type === 'http'
                    ? bytes
                        .toString('ascii', 0, length)
                        .startsWith(
                          `CONNECT ${ipv6 ? '[' + host + ']' : host}:${endpoint.port} HTTP/1.`,
                        )
                    : bytes[0] === 5 &&
                      bytes[1] === 1 &&
                      bytes.readUInt16BE(length - 2) === endpoint.port &&
                      (host === '127.0.0.1'
                        ? bytes[3] === 1 && bytes.readUInt32BE(4) === 0x7f000001
                        : ipv6
                          ? bytes[3] === 4 &&
                            bytes
                              .subarray(4, 20)
                              .equals(
                                Buffer.from(
                                  '00000000000000000000000000000001',
                                  'hex',
                                ),
                              )
                          : bytes[3] === 3 &&
                            bytes.toString('ascii', 5, length - 2) === host);
                if (!expected) return socket.destroy();
                socket.off('data', read);
                const target = connect(
                  endpoint.port,
                  ipv6 ? host : '127.0.0.1',
                );
                sockets.add(target);
                target.on('close', () => sockets.delete(target));
                target.on('error', () => socket.destroy());
                socket.once('close', () => target.destroy());
                target.once('connect', () => {
                  tunnels++;
                  socket.write(
                    type === 'http'
                      ? 'HTTP/1.1 200 Connection Established\r\n\r\n'
                      : Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]),
                  );
                  if (bytes.length > length)
                    target.write(bytes.subarray(length));
                  socket.pipe(target).pipe(socket);
                });
              };
              socket.on('data', read);
            });
            const proxyHost = ipv6 ? '::1' : '127.0.0.1';
            proxy.listen(0, proxyHost);
            await once(proxy, 'listening');
            try {
              {
                const result = await runProxy(
                  { type, host: proxyHost, port: proxy.address().port },
                  endpoint.port,
                  { host },
                );
                assert.equal(
                  result.error,
                  'RDP_CERTIFICATE_REJECTED',
                  JSON.stringify({
                    result,
                    admissions,
                    tunnels,
                    peer: endpoint.connections,
                  }),
                );
                assert.equal(tunnels, 1);
                assert.equal(endpoint.connections, 1);
                assert.equal(endpoint.applicationBytes, 0);
              }
            } finally {
              for (const socket of sockets) socket.destroy();
              await new Promise((done) => proxy.close(done));
            }
          },
          ipv6 ? host : '127.0.0.1',
        ),
    );
  }
  test(
    `native ${type} proxy refusal never retries directly`,
    { skip: !nativeCapabilities.rdpProxy, timeout: 15000 },
    () =>
      withRdpTlsFixture(async (endpoint) => {
        const seen = [];
        const proxy = createServer((socket) => {
          socket.once('data', (bytes) => {
            seen.push(bytes);
            if (type === 'http')
              socket.end(
                'HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n',
              );
            else socket.end(Buffer.from([5, 255]));
          });
        });
        proxy.listen(0, '127.0.0.1');
        await once(proxy, 'listening');
        try {
          {
            const result = await runProxy(
              { type, host: '127.0.0.1', port: proxy.address().port },
              endpoint.port,
            );
            assert.equal(result.state, 'failed');
            assert.equal(endpoint.connections, 0);
            assert.equal(seen.length, 1);
            if (type === 'http')
              assert(
                seen[0]
                  .toString()
                  .startsWith(`CONNECT 127.0.0.1:${endpoint.port} HTTP/1.`),
              );
            else assert.equal(seen[0][0], 5);
          }
        } finally {
          await new Promise((done) => proxy.close(done));
        }
      }),
  );
  test(
    `native ${type} stalled proxy expires without a direct connection`,
    { skip: !nativeCapabilities.rdpProxy, timeout: 15000 },
    () =>
      withRdpTlsFixture(async (endpoint) => {
        let started = false;
        const sockets = new Set();
        const proxy = createServer((socket) => {
          sockets.add(socket);
          socket.on('error', () => socket.destroy());
          socket.on('close', () => sockets.delete(socket));
          socket.once('data', () => {
            started = true;
          });
        });
        proxy.listen(0, '127.0.0.1');
        await once(proxy, 'listening');
        try {
          const result = await runProxy(
            { type, host: '127.0.0.1', port: proxy.address().port },
            endpoint.port,
            { connectMs: 800 },
          );
          assert.equal(result.error, 'RDP_CONNECT_TIMEOUT');
          assert.equal(started, true);
          assert.equal(endpoint.connections, 0);
        } finally {
          for (const socket of sockets) socket.destroy();
          await new Promise((done) => proxy.close(done));
        }
      }),
  );
}
