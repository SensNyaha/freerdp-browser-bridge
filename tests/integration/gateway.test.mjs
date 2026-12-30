import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { gitNativeOpenSsl } from '../fixtures/rdp-tls.mjs';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';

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
const linked = Boolean(nativeCapabilities.connectCore);

async function createGatewayTlsFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'bridge-gateway-tls-'));
  const sockets = new Set();
  let server;
  let connections = 0;
  let bytesAfterTls = 0;
  try {
    const openssl =
      process.platform === 'win32' ? await gitNativeOpenSsl() : 'openssl';
    const env = Object.fromEntries(
      ['SystemRoot', 'WINDIR', 'PATH'].flatMap((key) =>
        process.env[key] === undefined ? [] : [[key, process.env[key]]],
      ),
    );
    await promisify(execFile)(
      openssl,
      [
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
        join(directory, 'key.pem'),
        '-out',
        join(directory, 'cert.pem'),
      ],
      { cwd: directory, windowsHide: true, timeout: 15000, env },
    );
    server = tls.createServer(
      {
        key: await readFile(join(directory, 'key.pem')),
        cert: await readFile(join(directory, 'cert.pem')),
        minVersion: 'TLSv1.2',
      },
      (socket) => {
        connections++;
        sockets.add(socket);
        socket.on('error', () => {});
        socket.once('close', () => sockets.delete(socket));
        socket.on('data', (data) => {
          bytesAfterTls += data.length;
        });
      },
    );
    await new Promise((done, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', done);
    });
    return {
      port: server.address().port,
      get connections() {
        return connections;
      },
      get bytesAfterTls() {
        return bytesAfterTls;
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
    const error = new Error('Gateway TLS fixture initialization failed');
    if (cause?.code === 'EADDRINUSE') error.code = 'TLS_FIXTURE_PORT_BUSY';
    throw error;
  }
}

async function withNetFixture(run) {
  let connections = 0;
  const sockets = new Set();
  const server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  try {
    return await run({
      port: server.address().port,
      get connections() {
        return connections;
      },
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((done) => server.close(done));
  }
}

async function withGatewayWorker(run) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-gateway-worker-'));
  const logs = [];
  const environments = [];
  const spawnargs = [];
  class CapturingWorker extends WorkerProcess {
    spawnWorker(directory, env) {
      environments.push(env);
      const child = super.spawnWorker(directory, env);
      spawnargs.push(child.spawnargs);
      return child;
    }
  }
  const worker = new CapturingWorker({
    workerPath,
    runtimeRoot,
    onFreeRdpLog(entry) {
      logs.push(entry);
    },
  });
  try {
    await worker.start();
    await run(worker, logs, environments, spawnargs);
  } finally {
    await worker.close();
    assert.deepEqual(await readdir(runtimeRoot), []);
    await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
  }
}

function terminal(worker) {
  return new Promise((done) => {
    const receive = (value) => {
      if (['failed', 'closed'].includes(value.state)) {
        worker.off('rdp-state', receive);
        done(value);
      }
    };
    worker.on('rdp-state', receive);
  });
}

test(
  'linked worker: gateway routes reach the gateway, strictly reject an untrusted gateway certificate and keep secrets off argv/env/logs',
  {
    skip: !linked || !nativeCapabilities.rdpGateway,
    timeout: 30000,
  },
  async () => {
    const gateway = await createGatewayTlsFixture();
    try {
      await withNetFixture(async (target) => {
        const scenarios = [
          {
            useSameCredentials: true,
            secrets: ['target-password-sentinel'],
            target: { host: '127.0.0.1', port: target.port },
            auth: {
              username: 'synthetic-target',
              password: 'target-password-sentinel',
            },
            gateway: {
              enabled: true,
              host: '127.0.0.1',
              port: gateway.port,
              transport: 'auto',
              useSameCredentials: true,
            },
          },
          {
            secrets: ['target-password-sentinel', 'gateway-password-sentinel'],
            target: { host: '127.0.0.1', port: target.port },
            auth: {
              username: 'synthetic-target',
              password: 'target-password-sentinel',
            },
            gateway: {
              enabled: true,
              host: '127.0.0.1',
              port: gateway.port,
              transport: 'http',
              useSameCredentials: false,
              username: 'gateway-user',
              domain: 'EXAMPLE',
              password: 'gateway-password-sentinel',
            },
          },
          {
            secrets: ['target-password-sentinel', 'gateway-token-sentinel'],
            target: { host: '127.0.0.1', port: target.port },
            auth: {
              username: 'synthetic-target',
              password: 'target-password-sentinel',
            },
            gateway: {
              enabled: true,
              host: '127.0.0.1',
              port: gateway.port,
              transport: 'rpc',
              accessToken: 'gateway-token-sentinel',
            },
          },
        ];
        for (const scenario of scenarios) {
          const before = gateway.connections;
          await withGatewayWorker(
            async (worker, logs, environments, spawnargs) => {
              const prompts = [];
              const peers = [];
              worker.on('certificate', (prompt) => prompts.push(prompt));
              worker.on('verified-peer', (peer) => peers.push(peer));
              const result = terminal(worker);
              await worker.connect({
                target: scenario.target,
                auth: scenario.auth,
                gateway: scenario.gateway,
                security: { protocol: 'tls', certificatePolicy: 'prompt' },
                timeouts: { connectMs: 3000 },
                diagnostics: { freeRdpLogLevel: 'TRACE' },
              });
              const outcome = await result;
              assert.equal(outcome.error, 'RDP_CERTIFICATE_REJECTED');
              assert.equal(prompts.length, 0);
              assert.deepEqual(peers, []);
              assert.equal(worker.verifiedPeer, undefined);
              assert.ok(gateway.connections > before);
              assert.equal(gateway.bytesAfterTls, 0);
              assert.equal(target.connections, 0);
              assert.equal(spawnargs.length, 1);
              assert.ok(
                spawnargs[0].every(
                  (arg) =>
                    arg === workerPath ||
                    /^--ipc-seqpacket-fd=[0-9]+$/.test(arg),
                ),
              );
              const serialized = JSON.stringify({
                logs,
                environments,
                spawnargs,
                outcome,
              });
              for (const secret of scenario.secrets)
                assert.equal(serialized.includes(secret), false);
              await worker.ping();
            },
          );
        }
      });
    } finally {
      await gateway.close();
    }
  },
);

test(
  'linked worker: gateway connect timeout and close cancellation join cleanup without contacting the target',
  {
    skip: !linked || !nativeCapabilities.rdpGateway,
    timeout: 20000,
  },
  async () => {
    await withNetFixture(async (gateway) => {
      await withNetFixture(async (target) => {
        const config = {
          target: { host: '127.0.0.1', port: target.port },
          auth: {
            username: 'synthetic-target',
            password: 'target-password-sentinel',
          },
          gateway: {
            enabled: true,
            host: '127.0.0.1',
            port: gateway.port,
            transport: 'http',
            useSameCredentials: false,
            username: 'gateway-user',
            password: 'gateway-password-sentinel',
          },
          security: { protocol: 'tls', certificatePolicy: 'strict' },
          timeouts: { connectMs: 500 },
        };
        await withGatewayWorker(async (worker) => {
          const result = terminal(worker);
          await worker.connect(config);
          const outcome = await result;
          assert.equal(outcome.error, 'RDP_CONNECT_TIMEOUT');
          assert.ok(gateway.connections >= 1);
          assert.equal(target.connections, 0);
          await worker.ping();
        });
        const before = gateway.connections;
        await withGatewayWorker(async (worker) => {
          await worker.connect({
            ...config,
            timeouts: { connectMs: 5000 },
          });
          while (gateway.connections <= before)
            await new Promise((done) => setTimeout(done, 10));
          const started = Date.now();
          await worker.close();
          assert.equal(worker.state, 'closed');
          assert.ok(Date.now() - started < 2000);
          assert.equal(target.connections, 0);
        });
      });
    });
  },
);
