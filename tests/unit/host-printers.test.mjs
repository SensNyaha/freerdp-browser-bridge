import test from 'node:test';
import assert from 'node:assert/strict';
import * as bridge from '../../packages/node-bridge/dist/index.js';
import {
  encodeHostPrinterSelection,
  decodeHostPrinterSelection,
} from '../../packages/protocol/dist/index.js';
import {
  ConfigError,
  validateSessionConfig,
} from '../../packages/config/dist/index.js';

const binding = (name = 'Office') => ({
  name,
  queue: 'Owned queue 日本語😀',
  driver: 'MS Publisher Imagesetter',
});
const policy = (extra = {}) =>
  bridge.resolveHostPrintersPolicy({ allow: [binding()], ...extra });
const config = (printers) => ({
  target: { host: 'rdp.example.internal' },
  auth: {},
  redirection: { printers },
});
const select = (printers, allowed) =>
  bridge.selectHostPrinters(config(printers), allowed);

test('host printer policy grants named queues only and takes an immutable snapshot', () => {
  const input = {
    allow: [binding()],
    maxActiveJobs: 2,
    maxJobBytes: 4096,
    maxTotalBytes: 8192,
  };
  const resolved = bridge.resolveHostPrintersPolicy(input);
  input.allow[0].queue = 'FOREIGN';
  input.allow.length = 0;
  assert.equal(resolved.allow[0].queue, 'Owned queue 日本語😀');
  assert.equal(resolved.maxActiveJobs, 2);
  assert.equal(resolved.maxJobBytes, 4096);
  assert.equal(resolved.maxTotalBytes, 8192);
  assert(
    Object.isFrozen(resolved) &&
      Object.isFrozen(resolved.allow) &&
      Object.isFrozen(resolved.allow[0]),
  );
  assert.throws(() => {
    resolved.allow[0].queue = 'FOREIGN';
  }, TypeError);
});

test('host printer policy is bounded before copying the allowlist', () => {
  assert.equal(
    policy({
      allow: Array.from({ length: 128 }, (_, n) => binding('Printer ' + n)),
    }).allow.length,
    128,
  );
  for (const allow of [
    [],
    new Array(129),
    [binding(), binding()],
    [binding('Office'), binding('office')],
  ])
    assert.throws(() => policy({ allow }), /Invalid host printer policy/);
  const huge = new Array(129);
  Object.defineProperty(huge, 0, {
    get() {
      throw new Error('MUST_NOT_READ');
    },
  });
  assert.throws(() => policy({ allow: huge }), /Invalid host printer policy/);
});

test('host printer policy validates quota limits and their relationships', () => {
  assert.equal(
    policy({
      maxActiveJobs: 16,
      maxJobBytes: 1073741824,
      maxTotalBytes: 4294967296,
    }).maxTotalBytes,
    4294967296,
  );
  for (const extra of [
    { maxActiveJobs: 0 },
    { maxActiveJobs: 17 },
    { maxActiveJobs: 1.5 },
    { maxJobBytes: 0 },
    { maxJobBytes: 1073741825 },
    { maxJobBytes: '1024' },
    { maxTotalBytes: 0 },
    { maxTotalBytes: 4294967297 },
    { maxTotalBytes: NaN },
    { maxJobBytes: 4096, maxTotalBytes: 4095 },
    { extra: true },
  ])
    assert.throws(() => policy(extra), /Invalid host printer policy/);
});

test('host printer bindings refuse invalid names, malformed Unicode and backend selectors', () => {
  for (const changes of [
    { name: '' },
    { name: ' ' },
    { name: ' Office' },
    { name: 'Office ' },
    { name: 'Office/Other' },
    { name: 'x'.repeat(65) },
    { queue: '' },
    { queue: ' ' },
    { queue: 'x'.repeat(256) },
    { queue: '😀'.repeat(64) },
    { queue: 'bad\ud800' },
    { queue: 'bad\u0000queue' },
    { queue: 'bad\u0085queue' },
    { driver: '' },
    { driver: ' ' },
    { driver: 'driver:other-backend' },
    { driver: 'driver\nother' },
    { driver: 'bad\udc00' },
    { origin: 'browser-virtual' },
    { path: '/arbitrary' },
  ])
    assert.throws(
      () => policy({ allow: [{ ...binding(), ...changes }] }),
      /Invalid host printer policy/,
    );
  assert.throws(
    () => policy({ allow: [{ ...binding(), queue: 'PRIVATE-' + '\u0000' }] }),
    (error) => error.message === 'Invalid host printer policy',
  );
});

test('host printer selection binds a public alias to the trusted queue and driver', () => {
  const allowed = policy();
  const request = [{ mode: 'host', name: 'Office', default: true }];
  const selected = select(request, allowed);
  assert.deepEqual(
    decodeHostPrinterSelection(encodeHostPrinterSelection(selected)),
    selected,
  );
  assert.deepEqual(selected.printers, [
    { ...binding(), origin: 'bridge-host', isDefault: true },
  ]);
  request[0].name = 'FOREIGN';
  assert.equal(selected.printers[0].name, 'Office');
  assert.equal(selected.maxJobBytes, allowed.maxJobBytes);
  assert.equal(selected.maxTotalBytes, allowed.maxTotalBytes);
  assert.equal(selected.maxActiveJobs, allowed.maxActiveJobs);
  assert(
    Object.isFrozen(selected) &&
      Object.isFrozen(selected.printers) &&
      Object.isFrozen(selected.printers[0]),
  );
  assert.deepEqual(
    select(
      [{ mode: 'host', name: 'Office', driver: binding().driver }],
      allowed,
    ).printers[0],
    { ...binding(), origin: 'bridge-host', isDefault: false },
  );
});

test('host printer selection never falls back to all queues or the host default', () => {
  assert.equal(
    bridge.selectHostPrinters({
      target: { host: 'rdp.example.internal' },
      auth: {},
    }),
    undefined,
  );
  assert.equal(select([], undefined), undefined);
  for (const printers of [
    [{ mode: 'host' }],
    [{ mode: 'host', name: '' }],
    [{ mode: 'host', name: 'Other' }],
    [{ mode: 'host', name: 'office' }],
    [{ mode: 'host', name: 'Office', driver: 'OTHER' }],
    [{ mode: 'host', name: 'Office', queue: 'FOREIGN' }],
    [{ mode: 'host', name: 'Office', default: 'true' }],
    [
      { mode: 'host', name: 'Office' },
      { mode: 'host', name: 'Office' },
    ],
    [{ mode: 'spool', name: 'Office' }],
  ])
    assert.throws(() => select(printers, policy()), ConfigError);
  assert.throws(() => select([{ mode: 'host', name: 'Office' }]), ConfigError);
});

test('host printer selection bounds the device set and has at most one default', () => {
  const allowed = policy({
    allow: Array.from({ length: 17 }, (_, n) => binding('Printer ' + n)),
  });
  const printers = Array.from({ length: 16 }, (_, n) => ({
    mode: 'host',
    name: 'Printer ' + n,
  }));
  assert.equal(select(printers, allowed).printers.length, 16);
  assert.throws(
    () => select([...printers, { mode: 'host', name: 'Printer 16' }], allowed),
    ConfigError,
  );
  assert.throws(
    () =>
      select(
        printers.map((item) => ({ ...item, default: true })),
        allowed,
      ),
    ConfigError,
  );
});

test('public config validation still refuses host printing without explicit server admission', () => {
  assert.throws(
    () => validateSessionConfig(config([{ mode: 'host', name: 'Office' }])),
    ConfigError,
  );
});

test('trusted config admission grants only explicit host printer aliases', () => {
  const request = config([{ mode: 'host', name: 'Office' }]);
  const admitted = validateSessionConfig(request, {
    hostPrinterNames: ['Office'],
  });
  assert.deepEqual(admitted, request);
  admitted.redirection.printers[0].name = 'Other';
  assert.equal(request.redirection.printers[0].name, 'Office');
  for (const printers of [
    [{ mode: 'host' }],
    [{ mode: 'host', name: 'Other' }],
    [{ mode: 'host', name: 'office' }],
  ])
    assert.throws(
      () =>
        validateSessionConfig(config(printers), {
          hostPrinterNames: ['Office'],
        }),
      ConfigError,
    );
  for (const redirection of [
    { serial: [{ name: 'COM1', path: '/dev/arbitrary' }] },
    { smartcards: [{}] },
    { usb: [{ match: { vid: '1234' } }] },
    {
      drives: [
        { name: 'Host', source: { kind: 'host-path', path: '/arbitrary' } },
      ],
    },
    { staticChannels: [{ name: 'unknown' }] },
  ])
    assert.throws(
      () =>
        validateSessionConfig(
          { ...request, redirection },
          { hostPrinterNames: ['Office'] },
        ),
      ConfigError,
    );
});

test('trusted printer alias policy rejects malformed and excessive permissions', () => {
  const request = config([{ mode: 'host', name: 'Office' }]);
  for (const policy of [
    null,
    true,
    [],
    { hostPrinterNames: 'Office' },
    { hostPrinterNames: [null] },
    { hostPrinterNames: ['Office', 'office'] },
    { hostPrinterNames: [' Office'] },
    { hostPrinterNames: new Array(129) },
    { hostPrinterNames: ['x'.repeat(65)] },
    { hostPrinterNames: ['Office'], allowOtherPrivilegedSettings: true },
  ]) {
    assert.throws(() => validateSessionConfig(request, policy), ConfigError);
    assert.throws(
      () =>
        validateSessionConfig(
          { target: { host: 'rdp.example.internal' }, auth: {} },
          policy,
        ),
      ConfigError,
    );
  }
  assert.throws(
    () => validateSessionConfig(request, { hostPrinterNames: [] }),
    ConfigError,
  );
  assert.equal(
    validateSessionConfig(
      { target: { host: 'rdp.example.internal' }, auth: {} },
      { hostPrinterNames: [] },
    ).target.host,
    'rdp.example.internal',
  );
});
