import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import {
  DirectoryCertificateTrustStore,
  NativeSessionWorker,
  SessionManager,
  certificateTrustKey,
} from '../../packages/node-bridge/dist/index.js';
import { eventually } from '../fixtures/session-worker.mjs';
import {
  createRdpTlsFixture,
  withRdpTlsFixture,
} from '../fixtures/rdp-tls.mjs';
import { createSessionServer } from '../../apps/bridge-api/dist/session-server.js';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
const { WebSocket } = createRequire(
  new URL('../../apps/bridge-api/package.json', import.meta.url),
)('ws');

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

test(
  'native HTTP/WS: attached controller receives certificate prompt and sends a scoped decision',
  {
    skip: !linked,
    timeout: 15000,
  },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-native-api-'));
      const workerOptions = { workerPath, runtimeRoot };
      const logs = [];
      let server, ws;
      try {
        server = await createSessionServer({
          worker: workerOptions,
          authenticate: (request) =>
            request.headers.authorization === 'Bearer synthetic-owner'
              ? { id: 'synthetic-owner' }
              : undefined,
          allowedOrigins: ['https://ui.example.test'],
          sessions: {
            workerFactory: () => new NativeSessionWorker(workerOptions),
          },
          logDestination: new Writable({
            write(chunk, _encoding, done) {
              logs.push(chunk.toString());
              done();
            },
          }),
        });
        await server.listen({ host: '127.0.0.1', port: 0 });
        const create = await server.inject({
          method: 'POST',
          url: '/v1/sessions',
          headers: { authorization: 'Bearer synthetic-owner' },
          payload: configuration(endpoint.port, 'prompt'),
        });
        assert.equal(create.statusCode, 202);
        const created = create.json();
        const events = [];
        ws = new WebSocket(
          'ws://127.0.0.1:' +
            server.server.address().port +
            '/v1/sessions/' +
            created.sessionId +
            '/control?token=' +
            created.attach.control.token,
          ['freerdp-bridge-v1'],
          { origin: 'https://ui.example.test' },
        );
        ws.on('error', () => {});
        ws.on('message', (bytes) => events.push(JSON.parse(bytes.toString())));
        await once(ws, 'open');
        await eventually(() =>
          events.some((e) => e.type === 'certificate.prompt'),
        );
        const prompt = events.find((e) => e.type === 'certificate.prompt').data;
        const send = (seq, data) =>
          ws.send(
            JSON.stringify({
              v: 1,
              type: 'certificate.response',
              seq,
              ts: Date.now(),
              data,
            }),
          );
        send(1, {
          challenge: prompt.challenge,
          fingerprint: prompt.fingerprint,
          accept: false,
          unexpected: 'not-allowed',
        });
        await eventually(() =>
          events.some(
            (e) =>
              e.type === 'session.error' &&
              e.data.code === 'CONTROL_PROTOCOL_ERROR',
          ),
        );
        send(2, {
          challenge: '2',
          fingerprint: prompt.fingerprint,
          accept: true,
        });
        await eventually(() =>
          events.some(
            (e) =>
              e.type === 'session.error' &&
              e.data.code === 'CERTIFICATE_PROMPT_STALE',
          ),
        );
        send(3, {
          challenge: prompt.challenge,
          fingerprint: prompt.fingerprint,
          accept: false,
          remember: true,
        });
        await eventually(() =>
          events.some(
            (e) =>
              e.type === 'session.error' &&
              e.data.code === 'CERTIFICATE_TRUST_REFUSED',
          ),
        );
        const closed = once(ws, 'close');
        send(4, {
          challenge: prompt.challenge,
          fingerprint: prompt.fingerprint,
          accept: false,
        });
        await closed;
        assert.ok(
          events.some(
            (e) =>
              e.type === 'session.error' &&
              e.data.code === 'RDP_CERTIFICATE_REJECTED',
          ),
        );
        const snapshot = await server.inject({
          url: '/v1/sessions/' + created.sessionId,
          headers: { authorization: 'Bearer synthetic-owner' },
        });
        assert.equal(snapshot.json().state, 'failed');
        assert.equal(snapshot.json().error.code, 'RDP_CERTIFICATE_REJECTED');
        for (const secret of [
          'synthetic-IPC-sentinel',
          created.attach.control.token,
          created.attach.media.token,
        ])
          assert.equal(logs.join('').includes(secret), false);
      } finally {
        ws?.terminate();
        await server?.close();
        assert.deepEqual(await readdir(runtimeRoot), []);
        await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
      }
    }),
);
async function withWorker(run, Worker = WorkerProcess) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-connect-test-'));
  const worker = new Worker({
    workerPath,
    runtimeRoot,
    heartbeatIntervalMs: 100,
  });
  const terminalStates = [];
  worker.on('rdp-state', (value) => {
    if (['closed', 'failed'].includes(value.state)) terminalStates.push(value);
  });
  try {
    await worker.start();
    await run(worker);
    if (worker.state === 'ready') await worker.ping();
    assert.ok(
      terminalStates.length <= 1,
      'Connection publishes at most one terminal outcome',
    );
    for (const value of terminalStates)
      assert.equal(value.error === 'NONE', value.state === 'closed');
  } finally {
    await worker.close();
    assert.deepEqual(await readdir(runtimeRoot), []);
    await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
  }
}
const configuration = (port, policy = 'strict', connectMs = 5000) => ({
  target: { host: '127.0.0.1', port },
  auth: { username: 'synthetic', password: 'synthetic-IPC-sentinel' },
  security: { protocol: 'tls', certificatePolicy: policy },
  timeouts: { connectMs },
});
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
  'native direct route ignores an inherited HTTPS proxy',
  { skip: !linked, timeout: 15000 },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      let proxyConnections = 0;
      const proxy = createServer((socket) => {
        proxyConnections++;
        socket.destroy();
      });
      proxy.listen(0, '127.0.0.1');
      await once(proxy, 'listening');
      const url = 'http://127.0.0.1:' + proxy.address().port;
      class AmbientProxyWorker extends WorkerProcess {
        spawnWorker(directory, env) {
          return spawn(workerPath, [], {
            cwd: directory,
            env: { ...env, https_proxy: url },
            windowsHide: true,
            detached: process.platform === 'win32',
            stdio: ['pipe', 'pipe', 'pipe'],
          });
        }
      }
      try {
        await withWorker(async (worker) => {
          const result = terminal(worker);
          await worker.connect(configuration(endpoint.port));
          assert.equal((await result).error, 'RDP_CERTIFICATE_REJECTED');
          assert.equal(endpoint.connections, 1);
          assert.equal(endpoint.applicationBytes, 0);
          assert.equal(proxyConnections, 0);
        }, AmbientProxyWorker);
      } finally {
        await new Promise((done) => proxy.close(done));
      }
    }),
);

test(
  'native connection: strict rejects untrusted/mismatched TLS without a prompt',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      await withWorker(async (worker) => {
        const peers = [];
        worker.on('verified-peer', (peer) => peers.push(peer));
        let prompted = false;
        worker.on('certificate', () => {
          prompted = true;
        });
        const result = terminal(worker);
        await worker.connect({
          ...configuration(endpoint.port),
          quality: {
            profile: 'custom',
            maxFps: 5,
            targetBitrateKbps: 750,
            maxBitrateKbps: 1000,
          },
        });
        assert.equal((await result).error, 'RDP_CERTIFICATE_REJECTED');
        assert.equal(prompted, false);
        assert.equal(worker.verifiedPeer, undefined);
        assert.deepEqual(peers, []);
        assert.equal(endpoint.applicationBytes, 0);
        await worker.ping();
      });
    } finally {
      await endpoint.close();
    }
  },
);

test(
  'native session registry: certificate replay after detach and remote failure are scoped',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    const runtimeRoot = await mkdtemp(
      join(tmpdir(), 'bridge-native-registry-'),
    );
    const manager = new SessionManager({
      workerFactory: () => new NativeSessionWorker({ workerPath, runtimeRoot }),
    });
    let promptedSession;
    const observePrompt = (event) => {
      if (event.type === 'certificate.prompt')
        promptedSession = event.session.sessionId;
    };
    manager.on('event', observePrompt);
    try {
      const owner = { id: 'synthetic-owner' };
      const created = manager.create(
        configuration(endpoint.port, 'prompt'),
        owner,
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, owner).state === 'awaiting-user' &&
          promptedSession === created.sessionId,
      );
      const token = manager.mintToken(
        created.sessionId,
        owner,
        'control',
      ).token;
      const lease = manager.attach(created.sessionId, token, 'control');
      assert.ok(lease.certificate);
      const response = { ...lease.certificate, accept: false };
      await assert.rejects(
        lease.respondCertificate({ ...response, challenge: '2' }),
        { code: 'CERTIFICATE_PROMPT_STALE' },
      );
      lease.release();
      await assert.rejects(lease.respondCertificate(response), {
        code: 'CERTIFICATE_PROMPT_STALE',
      });
      const next = manager.attach(
        created.sessionId,
        manager.mintToken(created.sessionId, owner, 'control').token,
        'control',
      );
      await next.respondCertificate(response);
      await eventually(
        () => manager.get(created.sessionId, owner).state === 'failed',
      );
      assert.equal(
        manager.get(created.sessionId, owner).error.code,
        'RDP_CERTIFICATE_REJECTED',
      );
      await assert.rejects(next.respondCertificate(response), {
        code: 'CERTIFICATE_PROMPT_STALE',
      });
      await eventually(() => manager.statistics().active === 0);
    } finally {
      manager.off('event', observePrompt);
      await manager.shutdown();
      assert.deepEqual(await readdir(runtimeRoot), []);
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
      await endpoint.close();
    }
  },
);

test(
  'native session registry: unsupported configuration has an explicit failure and bounded cleanup',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-native-config-'));
    const manager = new SessionManager({
      workerFactory: () => new NativeSessionWorker({ workerPath, runtimeRoot }),
    });
    try {
      const owner = { id: 'synthetic-owner' };
      const created = manager.create(
        { ...configuration(3389), security: { protocol: 'rdp' } },
        owner,
        '127.0.0.1',
      );
      await eventually(
        () => manager.get(created.sessionId, owner).state === 'failed',
      );
      assert.equal(
        manager.get(created.sessionId, owner).error.code,
        'RDP_SETTING_NOT_IMPLEMENTED',
      );
      await eventually(() => manager.statistics().active === 0);
    } finally {
      await manager.shutdown();
      assert.deepEqual(await readdir(runtimeRoot), []);
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test(
  'native connection: prompt decisions bind fingerprint/challenge and deny replay',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      await withWorker(async (worker) => {
        const prompted = once(worker, 'certificate');
        const result = terminal(worker);
        await worker.connect(configuration(endpoint.port, 'prompt'));
        const [prompt] = await prompted;
        assert.match(prompt.fingerprint, /^sha256:[0-9a-f]{64}$/);
        assert.equal(prompt.untrusted, true);
        assert.equal(prompt.hostnameMismatch, true);
        await worker.ping(); // TLS callback wait cannot block lifecycle IPC.
        await assert.rejects(
          worker.decideCertificate({ ...prompt, challenge: '2' }, true),
          { code: 'CERTIFICATE_PROMPT_STALE' },
        );
        await assert.rejects(
          worker.decideCertificate(
            { ...prompt, fingerprint: 'sha256:' + '00'.repeat(32) },
            true,
          ),
          { code: 'CERTIFICATE_PROMPT_STALE' },
        );
        await worker.decideCertificate(prompt, false);
        assert.equal((await result).error, 'RDP_CERTIFICATE_REJECTED');
        await assert.rejects(worker.decideCertificate(prompt, true), {
          code: 'CERTIFICATE_PROMPT_STALE',
        });
        assert.equal(endpoint.applicationBytes, 0);
      });
    } finally {
      await endpoint.close();
    }
  },
);

test(
  'native connection: explicit session trust reaches RDP bytes, deadline remains bounded',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      await withWorker(async (worker) => {
        assert.equal(worker.build.capabilities.verifiedPeer, true);
        const peers = [];
        const snapshots = [];
        worker.on('verified-peer', (peer) => {
          peers.push(peer);
          snapshots.push(worker.verifiedPeer);
        });
        const prompted = once(worker, 'certificate');
        const verified = once(worker, 'verified-peer');
        const result = terminal(worker);
        await worker.connect(configuration(endpoint.port, 'prompt', 1500));
        const [prompt] = await prompted;
        assert.equal(prompt.fingerprint, endpoint.fingerprint);
        assert.equal(worker.verifiedPeer, undefined);
        await worker.decideCertificate(prompt, true);
        const [peer] = await verified;
        assert.deepEqual(peer, {
          port: endpoint.port,
          fingerprint: endpoint.fingerprint,
          untrusted: true,
          hostnameMismatch: true,
        });
        assert.deepEqual(snapshots, [peer]);
        assert.ok(Object.isFrozen(peer));
        assert.equal((await result).error, 'RDP_CONNECT_TIMEOUT');
        assert.equal(worker.verifiedPeer, undefined);
        assert.deepEqual(peers, [peer]);
        assert.ok(endpoint.applicationBytes > 0);
        await worker.ping();
      });
    } finally {
      await endpoint.close();
    }
  },
);

test(
  'native certificate trust: persist, reconnect, reject changed/wrong-name and remove',
  {
    skip: !linked || !nativeCapabilities.certificateValidity,
    timeout: 30000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-trust-native-'));
    const trustRoot = await mkdtemp(join(tmpdir(), 'bridge-trust-store-'));
    const owner = { id: 'synthetic-owner' };
    const target = {
      host: '127.0.0.1',
      port: endpoint.port,
      serverName: 'localhost',
    };
    const store = new DirectoryCertificateTrustStore({ directory: trustRoot });
    const configuration = {
      target,
      auth: { username: 'synthetic', password: 'synthetic-IPC-sentinel' },
      security: { protocol: 'tls', certificatePolicy: 'prompt' },
      timeouts: { connectMs: 3000 },
    };
    const createManager = () =>
      new SessionManager({
        certificateTrust: store,
        workerFactory: () =>
          new NativeSessionWorker({ workerPath, runtimeRoot }),
      });
    try {
      const manager = createManager();
      try {
        const events = [];
        manager.on('event', (event) => events.push(event));
        const created = manager.create(configuration, owner, '127.0.0.1');
        await eventually(() =>
          events.some((event) => event.type === 'certificate.prompt'),
        );
        const lease = manager.attach(
          created.sessionId,
          manager.mintToken(created.sessionId, owner, 'control').token,
          'control',
        );
        const [promptEvent] = events.filter(
          (event) => event.type === 'certificate.prompt',
        );
        await lease.respondCertificate({
          ...promptEvent.certificate,
          accept: true,
          remember: true,
        });
        assert.equal(
          await manager.trustedFingerprint(target),
          endpoint.fingerprint,
        );
        await eventually(() => endpoint.applicationBytes > 0);
      } finally {
        await manager.shutdown();
      }

      const strictBytes = endpoint.applicationBytes;
      const strictManager = createManager();
      try {
        const events = [];
        strictManager.on('event', (event) => events.push(event));
        const created = strictManager.create(
          {
            ...configuration,
            security: { protocol: 'tls', certificatePolicy: 'strict' },
          },
          owner,
          '127.0.0.1',
        );
        await eventually(
          () => strictManager.get(created.sessionId, owner).state === 'failed',
        );
        assert.equal(
          strictManager.get(created.sessionId, owner).error.code,
          'RDP_CERTIFICATE_REJECTED',
        );
        assert.equal(
          events.filter((event) => event.type === 'certificate.prompt').length,
          0,
        );
        assert.equal(endpoint.applicationBytes, strictBytes);
        assert.equal(
          await strictManager.trustedFingerprint(target),
          endpoint.fingerprint,
        );
      } finally {
        await strictManager.shutdown();
      }

      const baseline = endpoint.applicationBytes;
      const manager2 = createManager();
      try {
        const events = [];
        manager2.on('event', (event) => events.push(event));
        manager2.create(configuration, owner, '127.0.0.1');
        await eventually(() => endpoint.applicationBytes > baseline);
        assert.equal(
          events.filter((event) => event.type === 'certificate.prompt').length,
          0,
        );
      } finally {
        await manager2.shutdown();
      }

      await store.remember(
        certificateTrustKey(target),
        'sha256:' + 'aa'.repeat(32),
      );
      const manager3 = createManager();
      try {
        const events = [];
        manager3.on('event', (event) => events.push(event));
        const created = manager3.create(configuration, owner, '127.0.0.1');
        await eventually(
          () => manager3.get(created.sessionId, owner).state === 'failed',
        );
        assert.equal(
          manager3.get(created.sessionId, owner).error.code,
          'RDP_CERTIFICATE_CHANGED',
        );
        assert.equal(
          events.filter((event) => event.type === 'certificate.prompt').length,
          0,
        );
      } finally {
        await manager3.shutdown();
      }

      const unnamed = { host: '127.0.0.1', port: endpoint.port };
      await store.remember(certificateTrustKey(unnamed), endpoint.fingerprint);
      const manager4 = createManager();
      try {
        const events = [];
        manager4.on('event', (event) => events.push(event));
        const created = manager4.create(
          { ...configuration, target: unnamed },
          owner,
          '127.0.0.1',
        );
        await eventually(
          () => manager4.get(created.sessionId, owner).state === 'failed',
        );
        assert.equal(
          manager4.get(created.sessionId, owner).error.code,
          'RDP_CERTIFICATE_REJECTED',
        );
        assert.equal(
          events.filter((event) => event.type === 'certificate.prompt').length,
          0,
        );
      } finally {
        await manager4.shutdown();
      }

      await store.remember(certificateTrustKey(target), endpoint.fingerprint);
      const manager5 = createManager();
      try {
        const events = [];
        manager5.on('event', (event) => events.push(event));
        assert.equal(await manager5.forgetTrustedFingerprint(target), true);
        const created = manager5.create(configuration, owner, '127.0.0.1');
        await eventually(() =>
          events.some((event) => event.type === 'certificate.prompt'),
        );
        const lease = manager5.attach(
          created.sessionId,
          manager5.mintToken(created.sessionId, owner, 'control').token,
          'control',
        );
        const [promptEvent] = events.filter(
          (event) => event.type === 'certificate.prompt',
        );
        await lease.respondCertificate({
          ...promptEvent.certificate,
          accept: false,
        });
        await eventually(
          () => manager5.get(created.sessionId, owner).state === 'failed',
        );
        assert.equal(
          manager5.get(created.sessionId, owner).error.code,
          'RDP_CERTIFICATE_REJECTED',
        );
      } finally {
        await manager5.shutdown();
      }
      assert.deepEqual(await readdir(runtimeRoot), []);
    } finally {
      await endpoint.close();
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
      await rm(trustRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test(
  'native certificate trust: expired certificate is rejected before any prompt or stored auto-accept',
  {
    skip: !linked || !nativeCapabilities.certificateValidity,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture('127.0.0.1', 0, {
      expired: true,
    });
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-trust-expired-'));
    const trustRoot = await mkdtemp(
      join(tmpdir(), 'bridge-trust-expired-store-'),
    );
    const owner = { id: 'synthetic-owner' };
    const target = {
      host: '127.0.0.1',
      port: endpoint.port,
      serverName: 'localhost',
    };
    const store = new DirectoryCertificateTrustStore({ directory: trustRoot });
    const manager = new SessionManager({
      certificateTrust: store,
      workerFactory: () => new NativeSessionWorker({ workerPath, runtimeRoot }),
    });
    try {
      await store.remember(certificateTrustKey(target), endpoint.fingerprint);
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        {
          target,
          auth: { username: 'synthetic', password: 'synthetic-IPC-sentinel' },
          security: { protocol: 'tls', certificatePolicy: 'prompt' },
          timeouts: { connectMs: 2000 },
        },
        owner,
        '127.0.0.1',
      );
      await eventually(
        () => manager.get(created.sessionId, owner).state === 'failed',
      );
      assert.equal(
        manager.get(created.sessionId, owner).error.code,
        'RDP_CERTIFICATE_REJECTED',
      );
      assert.equal(
        events.filter((event) => event.type === 'certificate.prompt').length,
        0,
      );
      assert.equal(
        await manager.trustedFingerprint(target),
        endpoint.fingerprint,
      );
      assert.equal(endpoint.applicationBytes, 0);
      await eventually(() => manager.statistics().active === 0);
      assert.deepEqual(await readdir(runtimeRoot), []);
    } finally {
      await manager.shutdown();
      await endpoint.close();
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
      await rm(trustRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

test(
  'native connection: explicit certificate server name and TLS security level map to OpenSSL',
  {
    skip:
      !linked ||
      !nativeCapabilities.rdpServerName ||
      !nativeCapabilities.rdpTlsSecurityLevel,
    timeout: 20000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      await withWorker(async (worker) => {
        const prompted = once(worker, 'certificate');
        const result = terminal(worker);
        await worker.connect({
          ...configuration(endpoint.port, 'prompt'),
          target: {
            host: '127.0.0.1',
            port: endpoint.port,
            serverName: 'localhost',
          },
        });
        const [prompt] = await prompted;
        assert.equal(prompt.fingerprint, endpoint.fingerprint);
        assert.equal(prompt.untrusted, true);
        assert.equal(prompt.hostnameMismatch, false);
        await worker.decideCertificate(prompt, false);
        assert.equal((await result).error, 'RDP_CERTIFICATE_REJECTED');
        assert.equal(endpoint.applicationBytes, 0);
      });
      await withWorker(async (worker) => {
        let prompts = 0;
        worker.on('certificate', () => prompts++);
        await assert.rejects(
          worker.connect({
            ...configuration(endpoint.port),
            target: {
              host: '127.0.0.1',
              port: endpoint.port,
              serverName: 'a..b',
            },
          }),
          { code: 'INVALID_SESSION_CONFIG' },
        );
        const result = terminal(worker);
        await worker.connect({
          ...configuration(endpoint.port, 'prompt', 1500),
          security: {
            protocol: 'tls',
            certificatePolicy: 'prompt',
            tlsSecurityLevel: 5,
          },
        });
        assert.ok(
          ['RDP_CONNECT_FAILED', 'RDP_CONNECT_TIMEOUT'].includes(
            (await result).error,
          ),
        );
        assert.equal(prompts, 0);
        assert.equal(endpoint.applicationBytes, 0);
      });
    } finally {
      await endpoint.close();
    }
  },
);

test(
  'native connection: close interrupts a certificate wait and reclaims worker',
  {
    skip: !linked,
    timeout: 15000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      await withWorker(async (worker) => {
        const prompted = once(worker, 'certificate');
        await worker.connect(configuration(endpoint.port, 'prompt'));
        await prompted;
        const started = Date.now();
        await worker.close();
        assert.equal(worker.state, 'closed');
        assert.ok(Date.now() - started < 2000);
      });
    } finally {
      await endpoint.close();
    }
  },
);

test(
  'worker connection API: unsupported settings and absent backend fail explicitly',
  {
    timeout: 15000,
  },
  async () => {
    await withWorker(async (worker) => {
      if (!linked) {
        await assert.rejects(worker.connect(configuration(3389)), {
          code: 'RDP_NOT_IMPLEMENTED',
        });
      } else {
        for (const extra of [
          { security: { protocol: 'rdp' } },
          { security: { certificatePolicy: 'tofu' } },
          { reconnect: { enabled: true } },
          { timeouts: { idleSessionMs: 1000 } },
          ...(!nativeCapabilities.ipSettings
            ? [{ target: { host: '127.0.0.1', preferIPv6: true } }]
            : []),
          ...(!nativeCapabilities.performanceSettings
            ? [{ quality: { wallpaper: false } }]
            : []),
          { quality: { targetBitrateKbps: 99 } },
          { quality: { maxBitrateKbps: 20001 } },
        ]) {
          await assert.rejects(
            worker.connect({ ...configuration(3389), ...extra }),
            { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
          );
        }
      }
      await worker.ping();
    });
  },
);

test(
  'worker connection API: proxy credentials travel through private IPC and a refusal stays on the proxy route',
  { skip: !nativeCapabilities.rdpProxyAuth, timeout: 15000 },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      let authorized = false;
      const username = 'proxy-probe-user';
      const password = 'proxy-probe-password';
      const expected = Buffer.from(username + ':' + password).toString(
        'base64',
      );
      const sockets = new Set();
      const proxy = createServer((socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        socket.on('error', () => socket.destroy());
        let head = '';
        socket.on('data', (chunk) => {
          head += chunk.toString('ascii');
          if (head.length > 2048) return socket.destroy();
          if (!head.endsWith('\r\n\r\n')) return;
          authorized = head
            .split('\r\n')
            .includes('Proxy-Authorization: Basic ' + expected);
          socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
        });
      });
      proxy.listen(0, '127.0.0.1');
      await once(proxy, 'listening');
      try {
        await withWorker(async (worker) => {
          const route = {
            type: 'http',
            host: '127.0.0.1',
            port: proxy.address().port,
          };
          await assert.rejects(
            worker.connect({
              ...configuration(endpoint.port),
              proxy: { ...route, password },
            }),
            { code: 'INVALID_SESSION_CONFIG' },
          );
          await worker.ping();
          const result = terminal(worker);
          await worker.connect({
            ...configuration(endpoint.port),
            proxy: { ...route, username, password },
          });
          assert.equal((await result).error, 'RDP_CONNECT_FAILED');
          assert.equal(authorized, true);
          assert.equal(endpoint.connections, 0);
        });
      } finally {
        for (const socket of sockets) socket.destroy();
        await new Promise((done) => proxy.close(done));
      }
    }),
);
