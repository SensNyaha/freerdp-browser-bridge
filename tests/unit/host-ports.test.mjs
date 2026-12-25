import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { FakeSessionWorker, eventually } from '../fixtures/session-worker.mjs';
import * as bridge from '../../packages/node-bridge/dist/index.js';
import {
  ProtocolError,
  encodeConnectionSettings,
  decodeBuild,
  decodeHostPortActivity,
  encodePacket,
  Kind,
} from '../../packages/protocol/dist/index.js';
import {
  ConfigError,
  validateSessionConfig,
} from '../../packages/config/dist/index.js';

const serialBinding = (name = 'COM1') => ({
  name,
  path: '/dev/ttyS0',
  driver: 'Serial',
  permissive: false,
});
const parallelBinding = (name = 'LPT1') => ({
  name,
  path: '/dev/parport0',
});
const config = (redirection) => ({
  target: { host: 'rdp.example.internal' },
  auth: {},
  redirection,
});

test('trusted host receives only fixed policy outcomes before port binding', async () => {
  const events = [];
  const worker = new FakeSessionWorker();
  let factories = 0;
  let report;
  worker.bindHostPorts = (binding) => {
    report = binding.activity;
  };
  const manager = new bridge.SessionManager({
    hostSerial: { allow: [serialBinding('COM1')] },
    hostParallel: { allow: [parallelBinding('LPT1')] },
    hostPortAudit(event) {
      events.push(event);
      if (event.device === 'serial') throw new Error('private sink error');
      return Promise.reject(new Error('private async sink error'));
    },
    workerFactory: () => {
      factories++;
      return worker;
    },
  });
  const create = (redirection) =>
    manager.create(config(redirection), { id: 'principal' }, '127.0.0.1');
  try {
    for (const request of [
      { serial: [{ name: 'COM1' }, { name: 'COM1' }] },
      { serial: [{ name: 'COM1' }], parallel: [{ name: 'LPT2' }] },
      { serial: [{ name: 'COM1', path: '/dev/untrusted' }] },
    ]) {
      assert.throws(() => create(request), { code: 'INVALID_SESSION_CONFIG' });
    }
    assert.equal(factories, 0);
    const session = create({
      serial: [{ name: 'COM1' }],
      parallel: [{ name: 'LPT1' }],
    });
    assert.equal(factories, 1);
    const bytes = Buffer.alloc(40);
    for (const offset of [0, 4, 8, 12, 16]) bytes.writeUInt32BE(1, offset);
    const summary = decodeHostPortActivity(bytes, 2);
    report(summary);
    report(summary);
    assert(events.every(Object.isFrozen));
    assert.deepEqual(events, [
      { type: 'host-port.policy', device: 'serial', outcome: 'deny' },
      { type: 'host-port.policy', device: 'parallel', outcome: 'deny' },
      { type: 'host-port.policy', device: 'serial', outcome: 'allow' },
      { type: 'host-port.policy', device: 'parallel', outcome: 'allow' },
      {
        type: 'host-port.activity',
        device: 'serial',
        opened: 1,
        used: 1,
        retiredOnIoError: 1,
        cancelledIo: 1,
        closed: 1,
      },
      {
        type: 'host-port.activity',
        device: 'parallel',
        opened: 0,
        used: 0,
        retiredOnIoError: 0,
        cancelledIo: 0,
        closed: 0,
      },
    ]);
    assert.equal(Object.hasOwn(session, 'hostPortAudit'), false);
  } finally {
    await manager.shutdown();
  }
});

test('port audit distinguishes a graceful zero summary from missing activity', async () => {
  for (const mode of ['graceful', 'crash', 'timeout']) {
    const events = [];
    const principal = { id: 'audit-owner' };
    const worker = new FakeSessionWorker(
      mode === 'timeout' ? 'close-hang' : 'connected',
    );
    let report;
    worker.bindHostPorts = (binding) => {
      report = binding.activity;
    };
    const summary = decodeHostPortActivity(Buffer.alloc(40), 2);
    if (mode === 'timeout') worker.terminate = async () => {};
    if (mode === 'graceful') {
      const close = worker.close.bind(worker);
      worker.close = async () => {
        report(summary);
        await close();
      };
    }
    const manager = new bridge.SessionManager({
      hostSerial: { allow: [serialBinding()] },
      hostPortAudit: (event) => {
        events.push(event);
      },
      workerFactory: () => worker,
      shutdownTimeoutMs: mode === 'timeout' ? 20 : 2000,
    });
    try {
      const { sessionId } = manager.create(
        config({ serial: [{ name: 'COM1' }] }),
        principal,
        '127.0.0.1',
      );
      await eventually(
        () => manager.get(sessionId, principal).state === 'connected',
      );
      if (mode === 'timeout')
        report({
          serial: { ...summary.serial, closed: 1 },
          parallel: summary.parallel,
        });
      if (mode === 'crash') worker.crash();
      await manager.close(sessionId, principal);
      report(summary); // A late report cannot revise the completed audit.
      assert.deepEqual(
        events,
        [
          { type: 'host-port.policy', device: 'serial', outcome: 'allow' },
          mode === 'graceful'
            ? {
                type: 'host-port.activity',
                device: 'serial',
                ...summary.serial,
              }
            : { type: 'host-port.activity-unavailable', device: 'serial' },
        ],
        mode,
      );
    } finally {
      await manager.shutdown();
    }
  }
});

test('port activity codec requires a fixed envelope and consistent retired counters', () => {
  const v2 = Buffer.alloc(40);
  v2.writeUInt32BE(1, 16);
  assert.throws(() => decodeHostPortActivity(v2, 2), ProtocolError);
  assert.throws(() => decodeHostPortActivity(v2), ProtocolError);
  const payload = Buffer.alloc(32);
  assert.throws(
    () => encodePacket({ kind: Kind.HostPortActivity, requestId: 1n, payload }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodePacket({
        kind: Kind.ConnectWithPortAudit,
        requestId: 0n,
        payload: Buffer.alloc(0),
      }),
    ProtocolError,
  );
  assert.throws(
    () => decodeHostPortActivity(payload.subarray(0, 31)),
    ProtocolError,
  );
  for (const offset of [0, 4, 8, 12, 16, 20, 24, 28]) {
    payload.writeUInt32BE(1, offset);
    assert.throws(() => decodeHostPortActivity(payload), ProtocolError);
    payload.fill(0);
  }
});

test('host port policy takes an immutable bounded snapshot of trusted bindings', () => {
  const input = {
    allow: [serialBinding(), serialBinding('COM2')],
  };
  const resolved = bridge.resolveHostSerialPolicy(input);
  input.allow[0].path = '/etc/shadow';
  input.allow.length = 0;
  assert.equal(resolved[0].path, '/dev/ttyS0');
  assert.equal(resolved.length, 2);
  assert(Object.isFrozen(resolved) && Object.isFrozen(resolved[0]));
  const parallel = bridge.resolveHostParallelPolicy({
    allow: [parallelBinding()],
  });
  assert.equal(parallel[0].name, 'LPT1');
  assert.equal(parallel[0].path, '/dev/parport0');
});

test('host port policy refuses invalid bindings and excessive allowlists', () => {
  for (const allow of [
    [],
    Array.from({ length: 17 }, (_, n) => serialBinding('COM' + n)),
    [serialBinding('')],
    [serialBinding('bad/name')],
    [{ ...serialBinding(), path: '' }],
    [{ ...serialBinding(), path: 'a\0b' }],
    [{ ...serialBinding(), driver: 'Other' }],
    [{ ...serialBinding(), permissive: 'yes' }],
    [serialBinding(), serialBinding('com1')],
  ])
    assert.throws(() => bridge.resolveHostSerialPolicy({ allow }), ConfigError);
  for (const allow of [
    [],
    [parallelBinding('')],
    [parallelBinding('LPT 1!')],
    [{ ...parallelBinding(), path: '' }],
    [parallelBinding(), parallelBinding('lpt1')],
  ])
    assert.throws(
      () => bridge.resolveHostParallelPolicy({ allow }),
      ConfigError,
    );
  assert.throws(
    () => bridge.resolveHostSerialPolicy({ extra: 1 }),
    ConfigError,
  );
});

test('host policy reads only own data fields and bounded array slots', () => {
  let calls = 0;
  const getter = {
    enumerable: true,
    get() {
      calls++;
      return '/dev/untrusted';
    },
  };
  const array = Object.defineProperty([], 0, getter);
  for (const options of [
    Object.defineProperty({}, 'allow', getter),
    { allow: array },
    { allow: Array(1) },
    { allow: [Object.create(serialBinding())] },
    { allow: [Object.defineProperty(serialBinding(), 'path', getter)] },
    {
      allow: [Object.defineProperty(serialBinding(), 'extra', { value: true })],
    },
    { allow: [{ ...serialBinding(), [Symbol('extra')]: true }] },
  ])
    assert.throws(() => bridge.resolveHostSerialPolicy(options), ConfigError);
  const policy = bridge.resolveHostSerialPolicy({ allow: [serialBinding()] });
  for (const serial of [
    array,
    { length: 0 },
    [Object.defineProperty({}, 'name', getter)],
  ])
    assert.throws(
      () => bridge.selectHostSerial(config({ serial }), policy),
      ConfigError,
    );
  assert.equal(calls, 0);
});

test('manager retires missing or throwing port bindings before startup (fake worker)', async () => {
  for (const throws of [false, true]) {
    const worker = new FakeSessionWorker();
    if (throws)
      worker.bindHostPorts = () => {
        throw new Error('private data');
      };
    const manager = new bridge.SessionManager({
      hostSerial: { allow: [serialBinding()] },
      workerFactory: () => worker,
    });
    try {
      assert.throws(
        () =>
          manager.create(
            config({ serial: [{ name: 'COM1' }] }),
            { id: 'a' },
            '127.0.0.1',
          ),
        { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
      );
      assert.equal(worker.started, 0);
      assert.equal(worker.terminated, 1);
    } finally {
      await manager.shutdown();
    }
  }
});

test('native adapter separates trusted descriptors from session JSON and checks HELLO first (fake process)', async () => {
  for (const support of ['none', 'serial', 'parallel']) {
    const supported = support === 'parallel';
    const peer = new EventEmitter();
    const calls = [];
    peer.start = async () => ({
      capabilities: {
        ...(support === 'none' ? {} : { hostPorts: true }),
        ...(supported ? { hostParallel: true } : {}),
      },
    });
    peer.connect = async (...args) => {
      calls.push(args);
      peer.emit('rdp-state', { state: 'connected', error: 'NONE' });
    };
    peer.close = async () => {};
    peer.terminate = () => {};
    class Adapter extends bridge.NativeSessionWorker {
      createWorkerProcess() {
        return peer;
      }
    }
    const manager = new bridge.SessionManager({
      hostParallel: { allow: [parallelBinding()] },
      workerFactory: (limits) => new Adapter({}, limits),
    });
    const owner = { id: 'a' };
    try {
      const { sessionId } = manager.create(
        config({ parallel: [{ name: 'LPT1' }] }),
        owner,
        '127.0.0.1',
      );
      const current = () => manager.get(sessionId, owner);
      await eventually(() => ['failed', 'connected'].includes(current().state));
      assert.equal(current().state, supported ? 'connected' : 'failed');
      assert.equal(calls.length, supported ? 1 : 0);
      if (supported) {
        assert.equal(calls[0][0].redirection, undefined);
        assert.deepEqual(calls[0][1], {
          serial: [],
          parallel: [parallelBinding()],
        });
      } else assert.equal(current().error?.code, 'RDP_SETTING_NOT_IMPLEMENTED');
      assert(!JSON.stringify(current()).includes('/dev/'));
    } finally {
      await manager.shutdown();
    }
  }
});

test('session config admits alias-only port selection through trusted policy', () => {
  const policy = {
    hostSerialNames: ['COM1'],
    hostParallelNames: ['LPT1'],
  };
  const valid = config({
    serial: [{ name: 'COM1' }],
    parallel: [{ name: 'LPT1' }],
  });
  assert.deepEqual(validateSessionConfig(valid, policy), valid);
  for (const redirection of [
    { serial: [{ name: 'COM2' }] },
    { serial: [{ name: 'COM1' }, { name: 'com1' }] },
    { serial: [{ name: 'COM1', path: '/dev/ttyS0' }] },
    { parallel: [{ name: 'LPT2' }] },
    { parallel: [{ name: 'LPT1' }, { name: 'lpt1' }] },
  ])
    assert.throws(
      () => validateSessionConfig(config(redirection), policy),
      ConfigError,
    );
  assert.throws(
    () => validateSessionConfig(config({ serial: [{ name: 'COM1' }] })),
    ConfigError,
  );
});

test('host port selection resolves trusted bindings and validates overrides', () => {
  const serial = bridge.resolveHostSerialPolicy({
    allow: [serialBinding()],
  });
  const parallel = bridge.resolveHostParallelPolicy({
    allow: [parallelBinding()],
  });
  const selected = bridge.selectHostSerial(
    config({ serial: [{ name: 'COM1' }] }),
    serial,
  );
  assert.deepEqual(selected, [
    { name: 'COM1', path: '/dev/ttyS0', driver: 'Serial', permissive: false },
  ]);
  assert.deepEqual(
    bridge.selectHostParallel(
      config({ parallel: [{ name: 'LPT1' }] }),
      parallel,
    ),
    [{ name: 'LPT1', path: '/dev/parport0' }],
  );
  for (const serialRequest of [
    [{ name: 'COM2' }],
    [{ name: 'COM1' }, { name: 'com1' }],
    [{ name: 'COM1', driver: 'SerCx' }],
    [{ name: 'COM1', permissive: true }],
  ])
    assert.throws(
      () => bridge.selectHostSerial(config({ serial: serialRequest }), serial),
      ConfigError,
    );
  assert.throws(
    () =>
      bridge.selectHostParallel(
        config({ parallel: [{ name: 'X' }] }),
        parallel,
      ),
    ConfigError,
  );
  assert.equal(bridge.selectHostSerial(config({}), serial), undefined);
});

test('connection settings schema 16 encodes bounded port descriptors', () => {
  const base = {
    host: 'rdp.example.internal',
    port: 3389,
    username: 'u',
    domain: '',
    width: 1024,
    height: 768,
    colorDepth: 32,
    security: 0,
    certificatePolicy: 0,
    minimumTls: 2,
    connectMs: 10000,
    tcpAckMs: 10000,
  };
  const encoded = encodeConnectionSettings({
    ...base,
    serial: [{ name: 'COM1', path: '/dev/ttyS0' }],
    parallel: [{ name: 'LPT1', path: '/dev/parport0' }],
  });
  assert.equal(encoded[1], 16);
  const serial = [serialBinding()];
  const parallel = [parallelBinding()];
  for (const selection of [{ serial }, { parallel }]) {
    const single = encodeConnectionSettings({ ...base, ...selection });
    assert.equal(single.readUInt16BE(), 16);
    assert.deepEqual(
      single,
      encodeConnectionSettings({
        ...base,
        serial: [],
        parallel: [],
        ...selection,
      }),
    );
    assert(
      single.includes(
        Buffer.from((selection.serial ?? selection.parallel)[0].path),
      ),
    );
    if (selection.serial)
      assert.equal(single.readUInt16BE(single.length - 2), 0);
    else assert.equal(single.readUInt16BE(single.indexOf('LPT1') - 6), 0);
  }
  assert.ok(encoded.length <= 16384);
  const drivesOnly = encodeConnectionSettings({
    ...base,
    drives: [{ name: 'Files', subdir: 'users/inbox', readOnly: false }],
  });
  assert.equal(drivesOnly[1], 15);
  for (const invalid of [
    { serial: [] },
    { parallel: [] },
    { serial: [{ name: '', path: '/dev/ttyS0' }] },
    { serial: [{ name: 'COM1', path: '' }] },
    { serial: [{ name: 'COM1', path: '/dev/ttyS0', driver: 'Other' }] },
    {
      serial: [
        { name: 'COM1', path: '/dev/ttyS0' },
        { name: 'com1', path: '/x' },
      ],
    },
    {
      serial: Array.from({ length: 17 }, (_, n) => ({
        name: 'C' + n,
        path: '/x',
      })),
    },
    { parallel: [{ name: 'LPT1', path: '/dev/parport0', driver: 'Serial' }] },
    { parallel: [{ name: 'LPT1', path: '/dev/parport0', permissive: true }] },
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...base, ...invalid }),
      ProtocolError,
    );
});

test('host ports capability requires managed channel and private service bits', () => {
  const report = (flags) => {
    const extensions = Buffer.alloc(8);
    extensions.writeUInt16BE(1);
    extensions.writeUInt32BE(flags, 4);
    return decodeBuild(
      Buffer.concat([
        Buffer.of(0, 1, 0, 5),
        ...[
          '0.7.0',
          'fixture',
          '3.32.1',
          '3.32.1',
          'windows',
          'x64',
          'framed-pipes',
        ].map((s) => Buffer.concat([Buffer.of(0, s.length), Buffer.from(s)])),
        extensions,
      ]),
    );
  };
  const mask = 131072 | 2048 | 1024 | 8192;
  assert.equal(report(mask).capabilities.hostPorts, true);
  assert.equal(report(mask).capabilities.hostParallel, undefined);
  assert.equal(report(mask | 262144).capabilities.hostParallel, true);
  assert.equal(report(mask ^ 131072).capabilities.hostPorts, undefined);
  assert.throws(() => report((mask ^ 131072) | 262144), ProtocolError);
  for (const bit of [2048, 8192])
    assert.throws(() => report(mask ^ bit), ProtocolError);
  assert.throws(() => report(mask | 1048576), ProtocolError);
});
