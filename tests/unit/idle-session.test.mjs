import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { SessionManager } from '../../packages/node-bridge/dist/index.js';
import { eventually, fakeFactory } from '../fixtures/session-worker.mjs';

const owner = { id: 'idle-owner' };
const config = (idleSessionMs, extra = {}) => ({
  target: { host: 'rdp.example.test' },
  auth: { username: 'user', password: 'synthetic-idle-secret' },
  timeouts: { connectMs: 5000, idleSessionMs },
  ...extra,
});

test('idle timeout closes a connected session with no attachment and strips the manager field', async () => {
  const factory = fakeFactory();
  const manager = new SessionManager(factory);
  try {
    const events = [];
    manager.on('event', (event) => events.push(event));
    const session = manager.create(config(1000), owner, '127.0.0.1');
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'connected',
    );
    assert.deepEqual(factory.workers[0].received.timeouts, { connectMs: 5000 });
    const started = performance.now();
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'closed',
      3000,
    );
    assert.ok(performance.now() - started >= 800);
    assert.equal(factory.workers[0].closed, 1);
    assert.equal(manager.statistics().active, 0);
    assert.ok(
      events.some(
        (event) =>
          event.type === 'session.state' && event.session.state === 'closing',
      ),
    );
    assert.ok(!events.some((event) => event.type === 'session.error'));
  } finally {
    await manager.shutdown();
  }
});

test('an active attachment cancels idle close and the last detach starts a fresh timeout', async () => {
  const factory = fakeFactory();
  const manager = new SessionManager(factory);
  try {
    const session = manager.create(config(1000), owner, '127.0.0.1');
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'connected',
    );
    const lease = manager.attach(
      session.sessionId,
      manager.mintToken(session.sessionId, owner, 'control').token,
      'control',
    );
    await delay(1200);
    assert.equal(manager.get(session.sessionId, owner).state, 'connected');
    assert.equal(factory.workers[0].closed, 0);
    lease.release();
    const detached = performance.now();
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'closed',
      3000,
    );
    assert.ok(performance.now() - detached >= 800);
    assert.equal(factory.workers[0].closed, 1);
    assert.equal(manager.statistics().active, 0);
  } finally {
    await manager.shutdown();
  }
});

test('idle timeout is disabled by null and reconnect starts a fresh timeout after replacement connect', async () => {
  const disabledFactory = fakeFactory();
  const disabled = new SessionManager(disabledFactory);
  try {
    const session = disabled.create(
      config(null, { timeouts: { idleSessionMs: null } }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => disabled.get(session.sessionId, owner).state === 'connected',
    );
    assert.equal(disabledFactory.workers[0].received.timeouts, undefined);
    await delay(1100);
    assert.equal(disabled.get(session.sessionId, owner).state, 'connected');
  } finally {
    await disabled.shutdown();
  }

  const factory = fakeFactory();
  const manager = new SessionManager(factory);
  try {
    const session = manager.create(
      config(1000, {
        reconnect: { enabled: true, maxAttempts: 2, delayMs: 0 },
      }),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'connected',
    );
    factory.workers[0].emit('failure', 'RDP_DISCONNECTED');
    await eventually(
      () =>
        factory.workers.length === 2 &&
        manager.get(session.sessionId, owner).state === 'connected',
    );
    assert.equal(factory.workers[0].closed, 1);
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'closed',
      3000,
    );
    assert.equal(factory.workers[1].closed, 1);
    assert.equal(manager.get(session.sessionId, owner).error, undefined);
  } finally {
    await manager.shutdown();
  }
});

test('explicit close cancels a pending idle timer without a second worker close', async () => {
  const factory = fakeFactory();
  const manager = new SessionManager(factory);
  try {
    const session = manager.create(config(1000), owner, '127.0.0.1');
    await eventually(
      () => manager.get(session.sessionId, owner).state === 'connected',
    );
    await manager.close(session.sessionId, owner);
    assert.equal(factory.workers[0].closed, 1);
    await delay(1200);
    assert.equal(factory.workers[0].closed, 1);
    assert.equal(manager.get(session.sessionId, owner).state, 'closed');
  } finally {
    await manager.shutdown();
  }
});
