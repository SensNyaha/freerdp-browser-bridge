import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { resolve as resolvePath } from 'node:path';
import {
  validateSessionConfig,
  ConfigError,
} from '../../packages/config/dist/index.js';
import {
  ProtocolError,
  decodeBuild,
  encodeConnectionSettings,
  hostDriveDescriptors,
} from '../../packages/protocol/dist/index.js';
import {
  NativeSessionWorker,
  SessionManager,
  resolveHostDrivesPolicy,
  selectHostDrives,
} from '../../packages/node-bridge/dist/index.js';
import { FakeSessionWorker, eventually } from '../fixtures/session-worker.mjs';

const settings = {
  host: 'localhost',
  username: 'u',
  domain: '',
  port: 3389,
  width: 1024,
  height: 768,
  colorDepth: 32,
  security: 2,
  certificatePolicy: 1,
  minimumTls: 2,
  connectMs: 5000,
  tcpAckMs: 1000,
};

test('host drive policy validates absolute paths, bounds, aliases and own data fields', () => {
  const root = resolvePath('flash-root');
  const policy = resolveHostDrivesPolicy({
    allow: [{ name: 'Flash', path: root, readOnly: true }],
  });
  assert.deepEqual(policy, [{ name: 'Flash', path: root, readOnly: true }]);
  assert(Object.isFrozen(policy) && policy.every(Object.isFrozen));
  let getterCalls = 0;
  const getter = {
    enumerable: true,
    get() {
      getterCalls++;
      return root;
    },
  };
  assert.throws(
    () => resolveHostDrivesPolicy({ allow: [{ name: 'Flash', path: getter }] }),
    ConfigError,
  );
  assert.equal(getterCalls, 0);
  for (const options of [
    {},
    { allow: [] },
    {
      allow: Array.from({ length: 9 }, (_, i) => ({
        name: `D${i}`,
        path: resolvePath(`d${i}`),
      })),
    },
    { allow: [{ name: 'Flash', path: 'relative/path' }] },
    { allow: [{ name: 'Flash', path: '' }] },
    { allow: [{ name: 'Flash', path: `${root}/../escape` }] },
    { allow: [{ name: 'Flash', path: `${root}/./self` }] },
    { allow: [{ name: 'Flash', path: '\\\\server\\share' }] },
    { allow: [{ name: 'Flash', path: '\\flash' }] },
    ...(process.platform === 'win32'
      ? [
          { allow: [{ name: 'Flash', path: 'C:/forward/slash' }] },
          { allow: [{ name: 'Flash', path: 'C:' }] },
        ]
      : []),
    { allow: [{ name: 'Flash', path: root, readOnly: 'yes' }] },
    { allow: [{ name: 'Flash', path: root, extra: true }] },
    { allow: [{ name: 'bad/name', path: root }] },
    {
      allow: [
        { name: 'Flash', path: root },
        { name: 'flash', path: resolvePath('other') },
      ],
    },
    {
      allow: [
        { name: 'Flash', path: root },
        { name: 'Other', path: root.toUpperCase() },
      ],
    },
  ])
    assert.throws(() => resolveHostDrivesPolicy(options), ConfigError);
});

test('session config admits host drives only through trusted aliases and monotonic read-only', () => {
  const root = resolvePath('flash-root');
  const policy = resolveHostDrivesPolicy({
    allow: [{ name: 'Flash', path: root }],
  });
  const config = {
    target: { host: 'rdp.example.test' },
    auth: {},
    redirection: {
      drives: [{ name: 'Flash', source: { kind: 'host-drive' } }],
    },
  };
  assert.doesNotThrow(() =>
    validateSessionConfig(config, { hostDriveNames: ['Flash'] }),
  );
  for (const bad of [
    // No trusted policy or alias allowlist.
    () => validateSessionConfig(config),
    () => validateSessionConfig(config, { hostDriveNames: [] }),
    // Session JSON cannot carry a host path.
    () =>
      validateSessionConfig(
        {
          ...config,
          redirection: {
            drives: [
              { name: 'Flash', source: { kind: 'host-path', path: root } },
            ],
          },
        },
        { hostDriveNames: ['Flash'] },
      ),
    // Duplicate aliases.
    () =>
      validateSessionConfig(
        {
          ...config,
          redirection: {
            drives: [
              config.redirection.drives[0],
              config.redirection.drives[0],
            ],
          },
        },
        { hostDriveNames: ['Flash'] },
      ),
  ])
    assert.throws(bad, ConfigError);
  const readonlyPolicy = resolveHostDrivesPolicy({
    allow: [{ name: 'Flash', path: root, readOnly: true }],
  });
  const selected = selectHostDrives(
    {
      ...config,
      redirection: {
        drives: [
          { name: 'Flash', source: { kind: 'host-drive' }, readOnly: false },
        ],
      },
    },
    readonlyPolicy,
  );
  assert.deepEqual(selected, [{ name: 'Flash', path: root, readOnly: true }]);
  const writable = selectHostDrives(
    {
      ...config,
      redirection: {
        drives: [
          { name: 'Flash', source: { kind: 'host-drive' }, readOnly: true },
        ],
      },
    },
    policy,
  );
  assert.deepEqual(writable, [{ name: 'Flash', path: root, readOnly: true }]);
  assert.equal(
    selectHostDrives({ target: { host: 'x' }, auth: {} }, policy),
    undefined,
  );
  assert.throws(
    () =>
      selectHostDrives(
        {
          ...config,
          redirection: {
            drives: [{ name: 'Other', source: { kind: 'host-drive' } }],
          },
        },
        policy,
      ),
    ConfigError,
  );
});

test('CONFIGURE schema 24 encodes trusted host-drive descriptors with bounded tails', () => {
  const root = resolvePath('flash-root');
  const hostDrives = hostDriveDescriptors([
    { name: 'Flash', path: root, readOnly: false },
  ]);
  const encoded = encodeConnectionSettings({
    ...settings,
    hostDrives,
  });
  assert.equal(encoded[1], 24);
  assert(encoded.includes(Buffer.from('Flash')));
  assert(encoded.includes(Buffer.from(root, 'utf8')));
  assert(encoded.length <= 16384);
  const withGateway = encodeConnectionSettings({
    ...settings,
    gateway: {
      host: 'gateway.example.test',
      port: 443,
      transport: 'auto',
      mode: 'same',
    },
    hostDrives,
  });
  assert.equal(withGateway[1], 24);
  for (const invalid of [
    [],
    [{ name: 'Flash', path: root, readOnly: 'no' }],
    [{ name: 'Flash', path: root, readOnly: false, extra: true }],
    [
      { name: 'Flash', path: root, readOnly: false },
      { name: 'flash', path: resolvePath('other'), readOnly: false },
    ],
    [
      { name: 'Flash', path: root, readOnly: false },
      { name: 'Other', path: root.toUpperCase(), readOnly: true },
    ],
    [{ name: 'Flash', path: root + '\u0001', readOnly: false }],
    [{ name: 'Flash', path: root + '\u007f', readOnly: false }],
    [{ name: 'Flash', path: 'relative/path', readOnly: false }],
    [{ name: 'Flash', path: '/a/../b', readOnly: false }],
    [{ name: 'Flash', path: '/a/./b', readOnly: false }],
    [{ name: 'Flash', path: 'C:/forward/slash', readOnly: false }],
    [{ name: 'Flash', path: 'C:', readOnly: false }],
    [{ name: 'Flash', path: 'C:relative', readOnly: false }],
    [{ name: 'Flash', path: '\\\\server\\share', readOnly: false }],
    [{ name: 'Flash', path: '\\flash', readOnly: false }],
    [{ name: 'Flash', path: 'C:\\a\\..\\b', readOnly: false }],
    [{ name: 'Flash', path: root, readOnly: false }].concat(
      Array.from({ length: 8 }, (_, i) => ({
        name: `Extra${i}`,
        path: resolvePath(`extra${i}`),
        readOnly: false,
      })),
    ),
  ])
    assert.throws(() => hostDriveDescriptors(invalid), ProtocolError);
  const huge = encodeConnectionSettings({
    ...settings,
    hostDrives,
  });
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        hostDrives: Array.from({ length: 8 }, (_, i) => ({
          name: `D${i}`,
          path: root + '/' + 'x'.repeat(1000),
          readOnly: false,
        })),
      }),
    ProtocolError,
  );
  assert.ok(huge.length < 2048);
  assert.deepEqual(
    hostDriveDescriptors([
      { name: 'Win', path: 'C:\\', readOnly: false },
      { name: 'Nix', path: '/media/root', readOnly: true },
    ]),
    [
      { name: 'Win', path: 'C:\\', readOnly: false },
      { name: 'Nix', path: '/media/root', readOnly: true },
    ],
  );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        drives: [
          ...Array.from({ length: 32 }, (_, i) => ({
            name: `D${i}`,
            subdir: 'inbox',
            readOnly: false,
          })),
        ],
        hostDrives,
      }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        drives: [{ name: 'Flash', subdir: 'inbox', readOnly: false }],
        hostDrives,
      }),
    ProtocolError,
  );
});

const session = (redirection, extra = {}) => ({
  target: { host: 'rdp.example.test' },
  auth: {},
  ...(redirection ? { redirection } : {}),
  ...extra,
});
const hostDriveRequest = (name = 'Flash', readOnly) => ({
  drives: [
    {
      name,
      source: { kind: 'host-drive' },
      ...(readOnly === undefined ? {} : { readOnly }),
    },
  ],
});

test('host drive selection skips sandbox entries, refuses host paths and snapshots bindings', () => {
  const root = resolvePath('flash-root');
  const policy = resolveHostDrivesPolicy({
    allow: [{ name: 'Flash', path: root, readOnly: true }],
  });
  const selected = selectHostDrives(
    session({
      drives: [
        {
          name: 'Sandbox',
          source: { kind: 'session-sandbox', subdir: 'inbox' },
        },
        {
          name: 'Flash',
          source: { kind: 'host-drive' },
          readOnly: false,
        },
      ],
    }),
    policy,
  );
  assert.deepEqual(selected, [{ name: 'Flash', path: root, readOnly: true }]);
  assert(Object.isFrozen(selected));
  assert.equal(
    selectHostDrives(
      session({
        drives: [
          {
            name: 'Sandbox',
            source: { kind: 'session-sandbox', subdir: 'inbox' },
          },
        ],
      }),
      policy,
    ),
    undefined,
  );
  assert.throws(
    () =>
      selectHostDrives(
        session({
          drives: [
            {
              name: 'Raw',
              source: { kind: 'host-path', path: root },
            },
          ],
        }),
        policy,
      ),
    ConfigError,
  );
  assert.throws(
    () =>
      selectHostDrives(
        session({
          drives: [
            {
              name: 'Flash',
              source: { kind: 'host-drive' },
              path: root,
            },
          ],
        }),
        policy,
      ),
    ConfigError,
  );
  assert.throws(
    () => selectHostDrives(session(hostDriveRequest()), undefined),
    ConfigError,
  );
});

test('manager binds trusted host drives before start and never exposes paths', async () => {
  const root = resolvePath('flash-root');
  const bindings = [];
  const workers = [];
  const manager = new SessionManager({
    hostDrives: { allow: [{ name: 'Flash', path: root, readOnly: true }] },
    workerFactory() {
      const worker = new FakeSessionWorker();
      worker.bindHostDrives = (binding) => {
        bindings.push(binding);
      };
      workers.push(worker);
      return worker;
    },
  });
  const owner = { id: 'owner' };
  try {
    assert.throws(
      () =>
        manager.create(
          session({
            drives: [{ name: 'Other', source: { kind: 'host-drive' } }],
          }),
          owner,
          '127.0.0.1',
        ),
      { code: 'INVALID_SESSION_CONFIG' },
    );
    assert.equal(workers.length, 0);
    const created = manager.create(
      session(hostDriveRequest('Flash', false)),
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => manager.get(created.sessionId, owner).state === 'connected',
    );
    assert.deepEqual(bindings, [
      { drives: [{ name: 'Flash', path: root, readOnly: true }] },
    ]);
    assert(Object.isFrozen(bindings[0]));
    assert(Object.isFrozen(bindings[0].drives));
    assert(
      !JSON.stringify(manager.get(created.sessionId, owner)).includes(root),
    );
  } finally {
    await manager.shutdown();
  }
  const unconfigured = new SessionManager({
    workerFactory() {
      const worker = new FakeSessionWorker();
      workers.push(worker);
      return worker;
    },
  });
  try {
    assert.throws(
      () =>
        unconfigured.create(session(hostDriveRequest()), owner, '127.0.0.1'),
      { code: 'INVALID_SESSION_CONFIG' },
    );
    assert.equal(workers.length, 1);
  } finally {
    await unconfigured.shutdown();
  }
});

test('manager refuses unavailable or throwing host-drive bindings and stateful reconnect', async () => {
  const root = resolvePath('flash-root');
  for (const throws of [false, true]) {
    const workers = [];
    const manager = new SessionManager({
      hostDrives: { allow: [{ name: 'Flash', path: root }] },
      workerFactory() {
        const worker = new FakeSessionWorker();
        if (throws)
          worker.bindHostDrives = () => {
            throw new Error('private host details');
          };
        workers.push(worker);
        return worker;
      },
    });
    try {
      assert.throws(
        () =>
          manager.create(session(hostDriveRequest()), { id: 'a' }, '127.0.0.1'),
        { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
      );
      assert.equal(workers.length, 1);
      assert.equal(workers[0].started, 0);
      assert.equal(workers[0].terminated, 1);
    } finally {
      await manager.shutdown();
    }
  }
  const workers = [];
  const reconnect = new SessionManager({
    hostDrives: { allow: [{ name: 'Flash', path: root }] },
    workerFactory() {
      const worker = new FakeSessionWorker();
      worker.bindHostDrives = () => {};
      workers.push(worker);
      return worker;
    },
  });
  try {
    assert.throws(
      () =>
        reconnect.create(
          session(hostDriveRequest(), {
            reconnect: { enabled: true, maxAttempts: 1, delayMs: 10 },
          }),
          { id: 'a' },
          '127.0.0.1',
        ),
      { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
    );
    assert.equal(workers.length, 0);
  } finally {
    await reconnect.shutdown();
  }
});

test('native adapter gates host-drive descriptors on HELLO and keeps them out of session JSON', async () => {
  const root = resolvePath('flash-root');
  for (const capability of [
    {},
    { managedDrives: true },
    { managedDrives: true, hostDrives: true },
  ]) {
    const supported = capability.hostDrives === true;
    const peer = new EventEmitter();
    const calls = [];
    peer.start = async () => ({ capabilities: capability });
    peer.connect = async (...args) => {
      calls.push(args);
      peer.emit('rdp-state', { state: 'connected', error: 'NONE' });
    };
    peer.close = async () => {};
    peer.terminate = () => {};
    class Adapter extends NativeSessionWorker {
      createWorkerProcess() {
        return peer;
      }
    }
    const manager = new SessionManager({
      hostDrives: { allow: [{ name: 'Flash', path: root, readOnly: true }] },
      workerFactory: (limits) => new Adapter({}, limits),
    });
    const owner = { id: 'a' };
    try {
      const { sessionId } = manager.create(
        session(hostDriveRequest('Flash', false)),
        owner,
        '127.0.0.1',
      );
      const current = () => manager.get(sessionId, owner);
      await eventually(() => ['failed', 'connected'].includes(current().state));
      assert.equal(current().state, supported ? 'connected' : 'failed');
      assert.equal(calls.length, supported ? 1 : 0);
      if (supported) {
        assert.equal(
          calls[0][0].redirection.drives[0].source.kind,
          'host-drive',
        );
        assert.deepEqual(calls[0][1], {
          drives: [{ name: 'Flash', path: root, readOnly: true }],
        });
      } else {
        assert.equal(current().error?.code, 'RDP_SETTING_NOT_IMPLEMENTED');
      }
      assert(!JSON.stringify(current()).includes(root));
    } finally {
      await manager.shutdown();
    }
  }
});

test('worker HELLO schema 2 advertises hostDrives only with managed drives and connect core', () => {
  const build = (extensions, extensions2, capabilities = 5) => {
    const strings = [
      '0.8.0',
      'synthetic',
      '3.32.1',
      '3.32.1',
      'windows',
      'x64',
      'framed-pipes',
    ].flatMap((text) => {
      const bytes = Buffer.from(text);
      const size = Buffer.alloc(2);
      size.writeUInt16BE(bytes.length);
      return [size, bytes];
    });
    const schema1 = Buffer.alloc(8);
    schema1.writeUInt16BE(1);
    schema1.writeUInt32BE(extensions, 4);
    const schema2 = Buffer.alloc(8);
    schema2.writeUInt16BE(2);
    schema2.writeUInt32BE(extensions2, 4);
    return decodeBuild(
      Buffer.concat([
        Buffer.of(0, 1, 0, capabilities),
        ...strings,
        ...(extensions === undefined ? [] : [schema1]),
        ...(extensions2 === undefined ? [] : [schema2]),
      ]),
    );
  };
  const base = (1024 | 8192 | 2048) >>> 0;
  assert.equal(build(base).capabilities.hostDrives, undefined);
  assert.equal(build(base, 1).capabilities.hostDrives, true);
  for (const invalid of [
    () => build(base, 2),
    () => build(base, 0x80000000),
    () => build(1024 | 8192, 1),
    () => build(undefined, 1),
  ])
    assert.throws(invalid, ProtocolError);
  assert.throws(() => build(base, 1, 1), ProtocolError);
});
