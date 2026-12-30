import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import {
  SessionError,
  SessionManager,
} from '../../packages/node-bridge/dist/index.js';
import { eventually } from '../fixtures/session-worker.mjs';

const owner = { id: 'reconnect-owner' };
const baseConfig = (reconnect, extra = {}) => ({
  target: { host: 'rdp.example.test', port: 3389 },
  auth: { username: 'user', password: 'synthetic-reconnect-secret' },
  security: { protocol: 'tls', certificatePolicy: 'strict' },
  ...(reconnect ? { reconnect } : {}),
  ...extra,
});

class ControlWorker extends EventEmitter {
  certificateValidity = true;
  started = 0;
  closed = 0;
  terminated = 0;
  inputs = [];
  decisions = [];
  constructor(id, behavior = {}, log = []) {
    super();
    this.id = id;
    this.behavior = behavior;
    this.log = log;
  }
  onState(listener) {
    this.on('state', listener);
    return () => this.off('state', listener);
  }
  onFailure(listener) {
    this.on('failure', listener);
    return () => this.off('failure', listener);
  }
  onCertificate(listener) {
    this.on('certificate', listener);
    return () => this.off('certificate', listener);
  }
  onCursor(listener) {
    this.on('cursor', listener);
    return () => this.off('cursor', listener);
  }
  onDisplay(listener) {
    this.on('display', listener);
    return () => this.off('display', listener);
  }
  onFreeRdpLog(listener) {
    this.on('free-rdp-log', listener);
    return () => this.off('free-rdp-log', listener);
  }
  onTouch(listener) {
    this.on('touch', listener);
    return () => this.off('touch', listener);
  }
  async start(config, signal, policy) {
    this.started++;
    this.startedAt = Date.now();
    this.log.push(`${this.id}:start`);
    this.config = config;
    this.startPolicy = policy;
    this.password = config.auth.password;
    this.passwordHash = config.auth.passwordHash;
    this.proxyPassword = config.proxy?.password;
    this.sawReconnect = Object.hasOwn(config, 'reconnect');
    if (signal.aborted) throw new Error('aborted');
    if (this.behavior.start) return this.behavior.start(this, config, signal);
    this.emit('state', 'connecting');
    queueMicrotask(() => {
      if (!this.closed && !this.terminated) this.emit('state', 'connected');
    });
  }
  async close() {
    this.closed++;
    this.log.push(`${this.id}:close`);
    if (this.behavior.close) return this.behavior.close(this);
  }
  terminate() {
    this.terminated++;
    this.log.push(`${this.id}:terminate`);
    if (this.behavior.terminate) return this.behavior.terminate(this);
  }
  async sendInput(event) {
    this.inputs.push(event);
    if (this.behavior.sendInput) return this.behavior.sendInput(this, event);
  }
  async decideCertificate(prompt, accept) {
    this.decisions.push({ prompt, accept });
    queueMicrotask(() => {
      if (accept) {
        this.emit('state', 'connecting');
        this.emit('state', 'connected');
      } else this.emit('failure', 'RDP_CERTIFICATE_REJECTED');
    });
  }
}

function managerWith(behaviors = [], options = {}) {
  const workers = [];
  const log = [];
  const factoryCalls = [];
  const manager = new SessionManager({
    ...options,
    workerFactory(limits) {
      const index = workers.length;
      const behavior =
        typeof behaviors === 'function'
          ? behaviors(index)
          : (behaviors[index] ?? {});
      const worker = new ControlWorker(`w${index + 1}`, behavior, log);
      workers.push(worker);
      factoryCalls.push(limits);
      return worker;
    },
  });
  return { manager, workers, log, factoryCalls };
}

const state = (manager, id) => manager.get(id, owner).state;

test('reconnect replaces worker, invalidates old authority and restores private credentials', async () => {
  const { manager, workers, log } = managerWith([{}, {}]);
  try {
    const config = baseConfig(
      { enabled: true, maxAttempts: 2, delayMs: 5 },
      {
        proxy: {
          type: 'http',
          host: 'proxy.example.test',
          port: 8080,
          username: 'proxy-user',
          password: 'synthetic-proxy-secret',
        },
      },
    );
    const created = manager.create(config, owner, '127.0.0.1');
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const w1 = workers[0];
    assert.equal(w1.password, 'synthetic-reconnect-secret');
    assert.equal(w1.proxyPassword, 'synthetic-proxy-secret');
    assert.equal(w1.config.auth.password, undefined);
    assert.equal(w1.config.proxy.password, undefined);
    assert.equal(w1.sawReconnect, false);
    const unusedControl = manager.mintToken(
      created.sessionId,
      owner,
      'control',
    ).token;
    const oldControl = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    const oldMedia = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'media').token,
      'media',
    );
    const observed = [];
    manager.on('event', (event) => {
      if (
        event.type === 'session.state' &&
        event.session.sessionId === created.sessionId
      )
        observed.push(event.session.state);
    });
    w1.emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () => state(manager, created.sessionId) === 'reconnecting',
    );
    assert.throws(
      () => manager.attach(created.sessionId, unusedControl, 'control'),
      { code: 'ATTACH_INVALID' },
    );
    await assert.rejects(oldControl.sendInput({ type: 'reset' }), {
      code: 'ATTACH_INVALID',
    });
    assert.throws(() => oldMedia.supportsCodec('jpeg'), {
      code: 'ATTACH_INVALID',
    });
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    const w2 = workers[1];
    assert.equal(w2.password, 'synthetic-reconnect-secret');
    assert.equal(w2.proxyPassword, 'synthetic-proxy-secret');
    assert.equal(w2.config.auth.password, undefined);
    assert.equal(w2.config.proxy.password, undefined);
    assert.equal(w2.sawReconnect, false);
    assert.equal(w1.closed, 1);
    assert.ok(log.indexOf('w1:close') < log.indexOf('w2:start'));
    assert.deepEqual(observed.slice(-3), [
      'reconnecting',
      'connecting',
      'connected',
    ]);
    const fresh = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    await fresh.sendInput({ type: 'reset' });
    assert.deepEqual(w2.inputs, [{ type: 'reset' }]);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect routes session-tagged FreeRDP logs only from the active worker epoch', async () => {
  const entries = [];
  const { manager, workers } = managerWith([{}, {}], {
    onFreeRdpLog(entry) {
      entries.push(entry);
      if (entry.text === 'sink failure') throw new Error('sink failed');
    },
  });
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 1, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const w1 = workers[0];
    w1.emit('free-rdp-log', { level: 'INFO', text: 'old worker' });
    w1.emit('free-rdp-log', { level: 'OFF', text: 'invalid level' });
    w1.emit('free-rdp-log', { level: 'ERROR', text: 'bad\ncontrol' });
    w1.emit('free-rdp-log', { level: 'INFO', text: 'x'.repeat(513) });
    assert.deepEqual(entries, [
      { sessionId: created.sessionId, level: 'INFO', text: 'old worker' },
    ]);
    assert.ok(Object.isFrozen(entries[0]));
    w1.emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    const w2 = workers[1];
    w2.emit('free-rdp-log', { level: 'WARN', text: 'sink failure' });
    w2.emit('free-rdp-log', { level: 'ERROR', text: 'after sink' });
    w1.emit('free-rdp-log', { level: 'WARN', text: 'stale old worker' });
    assert.deepEqual(
      entries.slice(1).map(({ sessionId, level, text }) => ({
        sessionId,
        level,
        text,
      })),
      [
        { sessionId: created.sessionId, level: 'WARN', text: 'sink failure' },
        { sessionId: created.sessionId, level: 'ERROR', text: 'after sink' },
      ],
    );
  } finally {
    await manager.shutdown();
  }
});

test('reconnect is bounded by attempts and delay; auth refusal and zero attempts fail closed', async () => {
  const { manager, workers } = managerWith([{}, {}, {}, {}]);
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 25 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const failedAt = Date.now();
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    assert.ok(workers[1].startedAt - failedAt >= 15);
    workers[1].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 3 &&
        state(manager, created.sessionId) === 'connected',
    );
    workers[2].emit('failure', 'RDP_DISCONNECTED');
    await eventually(() => state(manager, created.sessionId) === 'failed');
    assert.equal(
      manager.get(created.sessionId, owner).error.code,
      'RDP_DISCONNECTED',
    );
    assert.equal(workers.length, 3);
    assert.equal(workers[2].started, 1);
  } finally {
    await manager.shutdown();
  }

  const zero = managerWith([{}]);
  try {
    const created = zero.manager.create(
      baseConfig({ enabled: true, maxAttempts: 0, delayMs: 5 }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => state(zero.manager, created.sessionId) === 'connected',
    );
    zero.workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(() => state(zero.manager, created.sessionId) === 'failed');
    assert.equal(zero.workers.length, 1);
  } finally {
    await zero.manager.shutdown();
  }

  const auth = managerWith([{}]);
  try {
    const created = auth.manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 5 }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => state(auth.manager, created.sessionId) === 'connected',
    );
    const unused = auth.manager.mintToken(
      created.sessionId,
      owner,
      'control',
    ).token;
    auth.workers[0].emit('failure', 'RDP_AUTHENTICATION_FAILED');
    await eventually(() => state(auth.manager, created.sessionId) === 'failed');
    assert.equal(
      auth.manager.get(created.sessionId, owner).error.code,
      'RDP_AUTHENTICATION_FAILED',
    );
    assert.equal(auth.workers.length, 1);
    assert.throws(
      () => auth.manager.attach(created.sessionId, unused, 'control'),
      { code: 'ATTACH_INVALID' },
    );
  } finally {
    await auth.manager.shutdown();
  }
});

test('reconnect joins old worker before replacement and ignores late old-worker events', async () => {
  let releaseClose;
  const closeEntered = new Promise((resolve) => {
    releaseClose = resolve;
  });
  let finishClose;
  const closeDone = new Promise((resolve) => {
    finishClose = resolve;
  });
  const { manager, workers } = managerWith([
    {
      close: async () => {
        releaseClose();
        await closeDone;
      },
    },
    {},
  ]);
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await closeEntered;
    await delay(15);
    assert.equal(workers.length, 1);
    finishClose();
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    workers[0].emit('failure', 'RDP_AUTHENTICATION_FAILED');
    workers[0].emit('state', 'failed');
    await delay(10);
    assert.equal(state(manager, created.sessionId), 'connected');
    assert.equal(workers.length, 2);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect falls back to bounded termination when old close hangs', async () => {
  const { manager, workers } = managerWith(
    [
      {
        close: () => new Promise(() => {}),
        terminate: async () => {
          await delay(5);
        },
      },
      {},
    ],
    { shutdownTimeoutMs: 20, terminationTimeoutMs: 20 },
  );
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 1, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    assert.equal(workers[0].terminated, 1);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect rechecks certificate through the trusted-host store and rejects changed identity', async () => {
  const records = new Map();
  const store = {
    read: async (key) => records.get(key),
    remember: async (key, fingerprint) => {
      records.set(key, fingerprint);
    },
    forget: async (key) => records.delete(key),
  };
  const fpA = 'sha256:' + 'aa'.repeat(32);
  const fpB = 'sha256:' + 'bb'.repeat(32);
  const prompt = (fingerprint) => ({
    challenge: '9',
    fingerprint,
    untrusted: true,
    hostnameMismatch: false,
  });
  const promptStart = (fingerprint) => (worker) => {
    worker.emit('state', 'connecting');
    worker.emit('state', 'awaiting-user');
    worker.emit('certificate', prompt(fingerprint));
  };
  const { manager, workers } = managerWith(
    [{}, { start: promptStart(fpA) }, { start: promptStart(fpB) }],
    { certificateTrust: store },
  );
  try {
    const config = baseConfig(
      { enabled: true, maxAttempts: 2, delayMs: 0 },
      {
        target: {
          host: '127.0.0.1',
          port: 3389,
          serverName: 'rdp.example.test',
        },
        security: { protocol: 'tls', certificatePolicy: 'prompt' },
      },
    );
    const events = [];
    manager.on('event', (event) => events.push(event));
    const created = manager.create(config, owner, '127.0.0.1');
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const oldToken = manager.mintToken(
      created.sessionId,
      owner,
      'control',
    ).token;
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(() =>
      events.some(
        (event) =>
          event.type === 'certificate.prompt' &&
          event.session.sessionId === created.sessionId,
      ),
    );
    assert.throws(
      () => manager.attach(created.sessionId, oldToken, 'control'),
      { code: 'ATTACH_INVALID' },
    );
    const promptEvent = events.find(
      (event) => event.type === 'certificate.prompt',
    );
    const lease = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    await lease.respondCertificate({
      ...promptEvent.certificate,
      accept: true,
      remember: true,
    });
    await eventually(() => state(manager, created.sessionId) === 'connected');
    assert.equal(workers[1].decisions.length, 1);
    assert.equal(
      await manager.trustedFingerprint({
        host: '127.0.0.1',
        port: 3389,
        serverName: 'rdp.example.test',
      }),
      fpA,
    );
    workers[1].emit('failure', 'RDP_DISCONNECTED');
    await eventually(() => state(manager, created.sessionId) === 'failed');
    assert.equal(
      manager.get(created.sessionId, owner).error.code,
      'RDP_CERTIFICATE_CHANGED',
    );
    assert.equal(
      events.filter(
        (event) =>
          event.type === 'certificate.prompt' &&
          event.session.sessionId === created.sessionId,
      ).length,
      1,
    );
    assert.equal(workers[2].decisions.length, 0);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect keeps a sibling session alive and close cancels a pending retry', async () => {
  const { manager, workers } = managerWith([{}, {}, {}]);
  try {
    const config = baseConfig({ enabled: true, maxAttempts: 2, delayMs: 0 });
    const a = manager.create(config, owner, '127.0.0.1');
    const b = manager.create(config, owner, '127.0.0.1');
    await eventually(
      () =>
        state(manager, a.sessionId) === 'connected' &&
        state(manager, b.sessionId) === 'connected',
    );
    const bLease = manager.attach(
      b.sessionId,
      manager.mintToken(b.sessionId, owner, 'control').token,
      'control',
    );
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () => workers.length === 3 && state(manager, a.sessionId) === 'connected',
    );
    assert.equal(state(manager, b.sessionId), 'connected');
    assert.equal(workers[1].closed, 0);
    await bLease.sendInput({ type: 'reset' });
    assert.deepEqual(workers[1].inputs, [{ type: 'reset' }]);
    assert.equal(manager.statistics().active, 2);
  } finally {
    await manager.shutdown();
  }

  const pending = managerWith([{}]);
  try {
    const created = pending.manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 5000 }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => state(pending.manager, created.sessionId) === 'connected',
    );
    pending.workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () => state(pending.manager, created.sessionId) === 'reconnecting',
    );
    await eventually(() => pending.workers[0].closed === 1);
    const started = Date.now();
    const snapshot = await pending.manager.close(created.sessionId, owner);
    assert.ok(Date.now() - started < 1000);
    assert.equal(snapshot.state, 'closed');
    assert.equal(pending.workers[0].closed, 1);
    await delay(25);
    assert.equal(pending.workers.length, 1);
  } finally {
    await pending.manager.shutdown();
  }
});

test('disabled reconnect is stripped and does not retry a transport failure', async () => {
  const { manager, workers } = managerWith([{}]);
  try {
    const created = manager.create(
      baseConfig({ enabled: false, maxAttempts: 2, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    assert.equal(workers[0].sawReconnect, false);
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(() => state(manager, created.sessionId) === 'failed');
    assert.equal(
      manager.get(created.sessionId, owner).error.code,
      'RDP_DISCONNECTED',
    );
    assert.equal(workers.length, 1);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect permits a disabled gateway marker as a direct route', async () => {
  const { manager, workers } = managerWith([{}, {}]);
  try {
    const created = manager.create(
      baseConfig(
        { enabled: true, maxAttempts: 1, delayMs: 0 },
        { gateway: { enabled: false } },
      ),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    assert.equal(workers[1].config.gateway.enabled, false);
    assert.equal(workers[1].config.gateway.password, undefined);
  } finally {
    await manager.shutdown();
  }
});

test('manager accepts restricted-admin only with host policy and never reconnects it', async () => {
  const hash = '0123456789abcdef0123456789abcdef';
  const config = (auth) => ({
    ...baseConfig(),
    auth,
    security: { protocol: 'auto', certificatePolicy: 'strict' },
  });
  const denied = managerWith([{}]);
  try {
    assert.throws(
      () =>
        denied.manager.create(
          config({
            username: 'user',
            mode: 'restricted-admin',
            password: 'synthetic-secret',
          }),
          owner,
          '127.0.0.1',
        ),
      { code: 'INVALID_SESSION_CONFIG' },
    );
    assert.equal(denied.workers.length, 0);
  } finally {
    await denied.manager.shutdown();
  }
  const admitted = managerWith([{}], { restrictedAdmin: true });
  try {
    const created = admitted.manager.create(
      config({
        username: 'user',
        mode: 'restricted-admin',
        passwordHash: hash,
      }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => state(admitted.manager, created.sessionId) === 'connected',
    );
    assert.equal(admitted.workers[0].config.auth.mode, 'restricted-admin');
    assert.equal(admitted.workers[0].passwordHash, hash);
    assert.deepEqual(admitted.workers[0].startPolicy, {
      restrictedAdmin: true,
    });
  } finally {
    await admitted.manager.shutdown();
  }
  const reconnect = managerWith([{}], { restrictedAdmin: true });
  try {
    assert.throws(
      () =>
        reconnect.manager.create(
          baseConfig(
            { enabled: true },
            {
              auth: {
                username: 'user',
                mode: 'restricted-admin',
                password: 'synthetic-secret',
              },
              security: { protocol: 'auto', certificatePolicy: 'strict' },
            },
          ),
          owner,
          '127.0.0.1',
        ),
      { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
    );
    assert.equal(reconnect.workers.length, 0);
  } finally {
    await reconnect.manager.shutdown();
  }
});

test('reconnect refuses selected stateful channels before worker startup', async () => {
  const { manager, workers } = managerWith([{}]);
  try {
    assert.throws(
      () =>
        manager.create(
          baseConfig({ enabled: true }, { media: { audioOutput: 'pcm' } }),
          owner,
          '127.0.0.1',
        ),
      { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
    );
    assert.throws(
      () =>
        manager.create(
          baseConfig(
            { enabled: true },
            {
              redirection: {
                thinclientDrives: [{ name: 'share', subdir: 'docs' }],
              },
            },
          ),
          owner,
          '127.0.0.1',
        ),
      { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
    );
    assert.throws(
      () =>
        manager.create(
          baseConfig(
            { enabled: true },
            {
              gateway: {
                enabled: true,
                host: 'gateway.example.test',
                port: 443,
                username: 'gateway-user',
                password: 'synthetic-gateway-secret',
              },
            },
          ),
          owner,
          '127.0.0.1',
        ),
      { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
    );
    assert.equal(workers.length, 0);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect retries factory and start failures once and never turns a duplicate failure into terminal state', async () => {
  const workers = [];
  const log = [];
  let calls = 0;
  const manager = new SessionManager({
    workerFactory() {
      calls++;
      if (calls === 2) throw new Error('synthetic factory failure');
      const behavior =
        calls === 3
          ? {
              start(worker) {
                worker.emit('state', 'connecting');
                worker.emit('failure', 'RDP_CONNECT_FAILED');
                throw new Error('synthetic duplicate start failure');
              },
            }
          : {};
      const worker = new ControlWorker('w' + calls, behavior, log);
      workers.push(worker);
      return worker;
    },
  });
  try {
    const observed = [];
    manager.on('event', (event) => {
      if (event.type === 'session.state') observed.push(event.session.state);
    });
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 3, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 3 &&
        state(manager, created.sessionId) === 'connected',
    );
    assert.equal(workers[0].closed, 1);
    assert.equal(workers[1].closed, 1);
    assert.ok(log.indexOf('w1:close') < log.indexOf('w3:start'));
    assert.ok(log.indexOf('w3:close') < log.indexOf('w4:start'));
    assert.ok(!observed.includes('failed'));
    assert.deepEqual(observed.slice(-5), [
      'reconnecting',
      'connecting',
      'reconnecting',
      'connecting',
      'connected',
    ]);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect treats an in-flight input failure during transport loss as recovery, not session failure', async () => {
  const { manager, workers } = managerWith([
    {
      sendInput(worker) {
        worker.emit('failure', 'RDP_DISCONNECTED');
        throw new SessionError('INPUT_FAILED');
      },
    },
    {},
  ]);
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const lease = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    await assert.rejects(lease.sendInput({ type: 'reset' }), {
      code: 'INPUT_FAILED',
    });
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    assert.equal(workers[0].closed, 1);
    const fresh = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    await fresh.sendInput({ type: 'reset' });
    assert.deepEqual(workers[1].inputs, [{ type: 'reset' }]);
  } finally {
    await manager.shutdown();
  }
});

test('reconnect discards queued input from the retired lease before replacement delivery', async () => {
  let unblock;
  let entered;
  const first = new Promise((resolve) => {
    unblock = resolve;
  });
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  const { manager, workers } = managerWith([
    {
      sendInput: () => {
        entered();
        return first.then(() => {
          throw new SessionError('INPUT_FAILED');
        });
      },
    },
    {},
  ]);
  try {
    const created = manager.create(
      baseConfig({ enabled: true, maxAttempts: 2, delayMs: 0 }),
      owner,
      '127.0.0.1',
    );
    await eventually(() => state(manager, created.sessionId) === 'connected');
    const oldLease = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    const inFlight = oldLease.sendInput({ type: 'reset' });
    await waiting;
    const queued = oldLease.sendInput({ type: 'reset' });
    workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        workers.length === 2 &&
        state(manager, created.sessionId) === 'connected',
    );
    unblock();
    await assert.rejects(queued, { code: 'ATTACH_INVALID' });
    await assert.rejects(inFlight, { code: 'INPUT_FAILED' });
    const fresh = manager.attach(
      created.sessionId,
      manager.mintToken(created.sessionId, owner, 'control').token,
      'control',
    );
    await fresh.sendInput({ type: 'reset' });
    assert.deepEqual(workers[1].inputs, [{ type: 'reset' }]);
  } finally {
    unblock();
    await manager.shutdown();
  }
});
