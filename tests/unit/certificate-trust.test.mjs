import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmod,
  lstat,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  CertificateTrustError,
  DirectoryCertificateTrustStore,
  SessionError,
  SessionManager,
  certificateTrustKey,
} from '../../packages/node-bridge/dist/index.js';
import { FakeSessionWorker, eventually } from '../fixtures/session-worker.mjs';

const fingerprint = 'sha256:' + '11'.repeat(32);
const otherFingerprint = 'sha256:' + '22'.repeat(32);
const target = { host: '127.0.0.1', port: 3389, serverName: 'localhost' };
const prompt = {
  challenge: '1',
  fingerprint,
  untrusted: true,
  hostnameMismatch: false,
};
const config = (overrides = {}) => ({
  target: { host: '127.0.0.1', port: 3389, serverName: 'localhost' },
  auth: { username: 'owner' },
  security: { protocol: 'tls', certificatePolicy: 'prompt' },
  ...overrides,
});

class CertificateWorker extends FakeSessionWorker {
  certificateValidity = true;
  decisions = [];
  prompts = [];
  constructor(options = {}) {
    super('starting');
    if (options.old) this.certificateValidity = undefined;
  }
  onCertificate(listener) {
    this.on('certificate', listener);
    return () => this.off('certificate', listener);
  }
  async decideCertificate(value, accept) {
    this.decisions.push({ fingerprint: value.fingerprint, value, accept });
    if (accept) {
      queueMicrotask(() => {
        this.emit('state', 'connecting');
        this.emit('state', 'connected');
      });
    }
  }
  emitPrompt(value = prompt) {
    this.prompts.push(value);
    this.emit('state', 'awaiting-user');
    this.emit('certificate', structuredClone(value));
  }
}

async function withManager(store, body, workerOptions = {}) {
  const worker = new CertificateWorker(workerOptions);
  const manager = new SessionManager({
    ...(store ? { certificateTrust: store } : {}),
    workerFactory: () => worker,
  });
  try {
    await body(manager, worker);
  } finally {
    await manager.shutdown();
  }
}

async function control(manager, id) {
  return manager.attach(
    id,
    manager.mintToken(id, { id: 'principal-a' }, 'control').token,
    'control',
  );
}

test('certificate trust key canonicalizes endpoint and expected server identity', () => {
  const baseline = certificateTrustKey(target);
  assert.match(baseline, /^[0-9a-f]{64}$/);
  assert.equal(
    certificateTrustKey({
      host: '127.0.0.1',
      port: 3389,
      serverName: 'LOCALHOST.',
    }),
    baseline,
  );
  assert.equal(
    certificateTrustKey({
      host: 'rdp.example.test',
      port: 3389,
    }),
    certificateTrustKey({
      host: 'RDP.Example.Test.',
      port: 3389,
      serverName: 'rdp.example.test',
    }),
  );
  assert.notEqual(
    certificateTrustKey({ host: '127.0.0.1', port: 3389 }),
    certificateTrustKey(target),
  );
  assert.notEqual(
    certificateTrustKey({ host: '127.0.0.1', port: 3390 }),
    certificateTrustKey(target),
  );
  assert.notEqual(
    certificateTrustKey({ host: '127.0.0.1', port: 3389, serverName: 'other' }),
    baseline,
  );
  for (const invalid of [
    null,
    {},
    { host: '' },
    { host: 'bad host' },
    { host: '127.0.0.1', port: 0 },
    { host: '127.0.0.1', port: 65536 },
    { host: '127.0.0.1', serverName: '' },
    { host: '127.0.0.1', serverName: 'bad name' },
  ])
    assert.throws(() => certificateTrustKey(invalid), CertificateTrustError);
});

test('directory certificate trust store persists bounded private fingerprints and removal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-trust-store-'));
  const directory = join(root, 'private', 'trust');
  try {
    const store = new DirectoryCertificateTrustStore({
      directory,
      maxEntries: 1,
    });
    const key = certificateTrustKey(target);
    assert.equal(await store.read(key), undefined);
    await store.remember(key, fingerprint);
    assert.equal(await store.read(key), fingerprint);
    const info = await lstat(directory);
    assert.equal(info.isDirectory(), true);
    assert.equal(info.isSymbolicLink(), false);
    if (process.platform !== 'win32') assert.equal(info.mode & 0o077, 0);
    const names = await readdir(directory);
    assert.deepEqual(names, [key + '.json']);
    assert.equal(
      await readFile(join(directory, names[0]), 'ascii'),
      fingerprint,
    );
    if (process.platform !== 'win32')
      assert.equal((await lstat(join(directory, names[0]))).mode & 0o077, 0);
    await store.remember(key, otherFingerprint);
    assert.equal(await store.read(key), otherFingerprint);
    await assert.rejects(
      store.remember(
        certificateTrustKey({ host: '127.0.0.1', port: 3390 }),
        fingerprint,
      ),
      CertificateTrustError,
    );
    assert.equal(await store.forget(key), true);
    assert.equal(await store.forget(key), false);
    assert.equal(await store.read(key), undefined);
    await assert.rejects(store.read('../escape'), CertificateTrustError);
    await assert.rejects(
      store.remember(key, 'sha256:bad'),
      CertificateTrustError,
    );
    await store.remember(key, fingerprint);
    await writeFile(join(directory, key + '.json'), 'sha256:bad');
    await assert.rejects(store.read(key), CertificateTrustError);
    await writeFile(join(directory, key + '.json'), fingerprint + 'x');
    await assert.rejects(store.read(key), CertificateTrustError);
    if (process.platform !== 'win32') {
      await store.forget(key);
      await symlink(join(root, 'missing'), join(directory, key + '.json'));
      await assert.rejects(store.read(key), CertificateTrustError);
      await chmod(directory, 0o755);
      await assert.rejects(
        store.remember(key, fingerprint),
        CertificateTrustError,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
  for (const invalid of [
    undefined,
    null,
    [],
    {},
    { directory: '' },
    { directory: 'x'.repeat(1025) },
    { directory: 'ok', maxEntries: 0 },
    { directory: 'ok', maxEntries: 4097 },
    { directory: 'ok', extra: true },
  ])
    assert.throws(
      () => new DirectoryCertificateTrustStore(invalid),
      CertificateTrustError,
    );
});

test('manager remembers, reconnects, rejects changed/wrong-name and forgets restored prompt path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-trust-manager-'));
  const store = new DirectoryCertificateTrustStore({ directory: root });
  try {
    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt();
      await eventually(() =>
        events.some((event) => event.type === 'certificate.prompt'),
      );
      assert.equal(
        manager.get(created.sessionId, { id: 'principal-a' }).state,
        'awaiting-user',
      );
      const lease = await control(manager, created.sessionId);
      await lease.respondCertificate({
        ...prompt,
        accept: true,
        remember: true,
      });
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connected',
      );
      assert.deepEqual(
        worker.decisions.map((item) => item.accept),
        [true],
      );
      assert.equal(await manager.trustedFingerprint(target), fingerprint);
      const promptEvents = events.filter(
        (event) => event.type === 'certificate.prompt',
      );
      assert.equal(promptEvents.length, 1);
    });

    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt();
      await eventually(() => worker.decisions.length === 1);
      assert.deepEqual(worker.decisions[0], {
        fingerprint,
        value: prompt,
        accept: true,
      });
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connected',
      );
      assert.equal(
        events.filter((event) => event.type === 'certificate.prompt').length,
        0,
      );
    });

    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt({ ...prompt, fingerprint: otherFingerprint });
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'failed',
      );
      assert.equal(
        manager.get(created.sessionId, { id: 'principal-a' }).error.code,
        'RDP_CERTIFICATE_CHANGED',
      );
      assert.equal(worker.decisions.length, 0);
      assert.equal(
        events.filter((event) => event.type === 'certificate.prompt').length,
        0,
      );
    });

    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt({ ...prompt, hostnameMismatch: true });
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'failed',
      );
      assert.equal(
        manager.get(created.sessionId, { id: 'principal-a' }).error.code,
        'RDP_CERTIFICATE_REJECTED',
      );
      assert.equal(worker.decisions.length, 0);
      assert.equal(
        events.filter((event) => event.type === 'certificate.prompt').length,
        0,
      );
    });

    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      assert.equal(await manager.forgetTrustedFingerprint(target), true);
      assert.equal(await manager.trustedFingerprint(target), undefined);
      assert.equal(await manager.forgetTrustedFingerprint(target), false);
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt();
      await eventually(() =>
        events.some((event) => event.type === 'certificate.prompt'),
      );
      const lease = await control(manager, created.sessionId);
      await assert.rejects(
        lease.respondCertificate({ ...prompt, accept: false, remember: true }),
        { code: 'CERTIFICATE_TRUST_REFUSED' },
      );
      await assert.rejects(
        lease.respondCertificate({
          ...prompt,
          fingerprint: otherFingerprint,
          accept: true,
          remember: true,
        }),
        { code: 'CERTIFICATE_PROMPT_STALE' },
      );
      await lease.respondCertificate({
        ...prompt,
        accept: true,
        remember: false,
      });
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connected',
      );
      assert.equal(await manager.trustedFingerprint(target), undefined);
    });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('manager refuses persistence for old workers, wrong names and store failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-trust-refuse-'));
  try {
    const store = new DirectoryCertificateTrustStore({ directory: root });
    await withManager(
      store,
      async (manager, worker) => {
        const events = [];
        manager.on('event', (event) => events.push(event));
        const created = manager.create(
          config(),
          { id: 'principal-a' },
          '127.0.0.1',
        );
        await eventually(
          () =>
            manager.get(created.sessionId, { id: 'principal-a' }).state ===
            'connecting',
        );
        worker.emitPrompt();
        await eventually(() =>
          events.some((event) => event.type === 'certificate.prompt'),
        );
        const lease = await control(manager, created.sessionId);
        await assert.rejects(
          lease.respondCertificate({ ...prompt, accept: true, remember: true }),
          { code: 'CERTIFICATE_TRUST_REFUSED' },
        );
        await lease.respondCertificate({ ...prompt, accept: true });
        await eventually(
          () =>
            manager.get(created.sessionId, { id: 'principal-a' }).state ===
            'connected',
        );
        assert.equal(await manager.trustedFingerprint(target), undefined);
      },
      { old: true },
    );

    await withManager(store, async (manager, worker) => {
      const events = [];
      manager.on('event', (event) => events.push(event));
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt({ ...prompt, hostnameMismatch: true });
      await eventually(() =>
        events.some((event) => event.type === 'certificate.prompt'),
      );
      const lease = await control(manager, created.sessionId);
      await assert.rejects(
        lease.respondCertificate({
          ...prompt,
          hostnameMismatch: true,
          accept: true,
          remember: true,
        }),
        { code: 'CERTIFICATE_TRUST_REFUSED' },
      );
      await lease.respondCertificate({
        ...prompt,
        hostnameMismatch: true,
        accept: false,
      });
    });

    const failing = {
      read: async () => {
        throw new Error('private-store-path');
      },
      remember: async () => {
        throw new Error('private-store-path');
      },
      forget: async () => {
        throw new Error('private-store-path');
      },
    };
    await withManager(failing, async (manager, worker) => {
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt();
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'failed',
      );
      assert.equal(
        manager.get(created.sessionId, { id: 'principal-a' }).error.code,
        'CERTIFICATE_TRUST_FAILED',
      );
      await assert.rejects(manager.trustedFingerprint(target), {
        code: 'CERTIFICATE_TRUST_FAILED',
      });
      await assert.rejects(manager.forgetTrustedFingerprint(target), {
        code: 'CERTIFICATE_TRUST_FAILED',
      });
      await assert.rejects(manager.trustedFingerprint({ host: 'bad host' }), {
        code: 'INVALID_SESSION_CONFIG',
      });
    });

    await withManager(undefined, async (manager, worker) => {
      assert.equal(await manager.trustedFingerprint(target), undefined);
      assert.equal(await manager.forgetTrustedFingerprint(target), false);
      const created = manager.create(
        config(),
        { id: 'principal-a' },
        '127.0.0.1',
      );
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'connecting',
      );
      worker.emitPrompt();
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'principal-a' }).state ===
          'awaiting-user',
      );
      const lease = await control(manager, created.sessionId);
      await assert.rejects(
        lease.respondCertificate({ ...prompt, accept: true, remember: true }),
        { code: 'CERTIFICATE_TRUST_REFUSED' },
      );
    });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
  assert.throws(
    () =>
      new SessionManager({ certificateTrust: { read() {}, remember() {} } }),
    TypeError,
  );
  const error = new SessionError('CERTIFICATE_TRUST_FAILED');
  assert.equal(error.statusCode, 500);
});
