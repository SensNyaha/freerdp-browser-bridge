import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ConfigError,
  validateSessionConfig,
  redactSecrets,
  resolveVideoQuality,
} from '../../packages/config/dist/index.js';
const base = () => ({
  target: { host: 'rdp.example.internal' },
  auth: { username: 'example', password: 'sentinel-PASSWORD' },
});
test('audio buffer selection accepts only the explicit 120 and 200 ms output profiles', () => {
  for (const audioOutputBufferMs of [120, 200])
    assert.equal(
      validateSessionConfig({
        ...base(),
        media: { audioOutput: 'opus', audioOutputBufferMs },
      }).media.audioOutputBufferMs,
      audioOutputBufferMs,
    );
  for (const audioOutputBufferMs of [0, 119, 121, 150, 199, 201, '200', true])
    assert.throws(
      () =>
        validateSessionConfig({
          ...base(),
          media: { audioOutput: 'pcm', audioOutputBufferMs },
        }),
      ConfigError,
    );
});

test('video quality profiles preserve defaults, clamp only FPS ceilings and resolve bitrate overrides', () => {
  assert.deepEqual(resolveVideoQuality(), {
    h264Fps: 30,
    jpegFps: 20,
    jpegQuality: 80,
    targetBitrate: 4000000,
    maxBitrate: 4000000,
  });
  assert.deepEqual(resolveVideoQuality({ profile: 'low-bandwidth' }), {
    h264Fps: 10,
    jpegFps: 10,
    jpegQuality: 60,
    targetBitrate: 1000000,
    maxBitrate: 1000000,
  });
  assert.deepEqual(resolveVideoQuality({ profile: 'lan', maxFps: 60 }), {
    h264Fps: 30,
    jpegFps: 20,
    jpegQuality: 90,
    targetBitrate: 8000000,
    maxBitrate: 8000000,
  });
  assert.deepEqual(
    resolveVideoQuality({
      profile: 'custom',
      maxFps: 5,
      targetBitrateKbps: 750,
      maxBitrateKbps: 1000,
    }),
    {
      h264Fps: 5,
      jpegFps: 5,
      jpegQuality: 80,
      targetBitrate: 750000,
      maxBitrate: 1000000,
    },
  );
  assert.equal(
    resolveVideoQuality({ maxBitrateKbps: 500 }).targetBitrate,
    500000,
  );
  assert.equal(
    resolveVideoQuality({ targetBitrateKbps: 9000 }).maxBitrate,
    9000000,
  );
  assert.throws(
    () =>
      validateSessionConfig({
        ...base(),
        quality: { targetBitrateKbps: 2000, maxBitrateKbps: 1000 },
      }),
    ConfigError,
  );
});

test('schema validates logical configuration, clones values and rejects unknown fields', () => {
  const config = base();
  config.display = { width: 1920, height: 1080, colorDepth: 32 };
  config.security = { certificatePolicy: 'strict', protocol: 'nla' };
  config.redirection = {
    thinclientDrives: [{ name: 'share', subdir: 'documents' }],
  };
  const normalized = validateSessionConfig(config);
  assert.deepEqual(normalized, config);
  assert.notEqual(normalized, config);
  for (const invalid of [
    { ...base(), argv: '/cert:ignore' },
    { ...base(), auth: { password: 'sentinel', extra: true } },
    { ...base(), target: { host: 'a'.repeat(254) } },
    { ...base(), display: { width: 7681 } },
    { ...base(), quality: { maxFps: 61 } },
    { ...base(), target: { host: 'x\npassword' } },
  ]) {
    assert.throws(() => validateSessionConfig(invalid), ConfigError);
  }
});

test('unprivileged host/device/channel/TLS and restricted-admin settings are denied', () => {
  for (const settings of [
    {
      redirection: {
        drives: [{ name: 'host', source: { kind: 'host-path', path: '/etc' } }],
      },
    },
    {
      redirection: { thinclientDrives: [{ name: 'escape', subdir: '../etc' }] },
    },
    { redirection: { serial: [{ name: 'COM1', path: '/dev/ttyS0' }] } },
    { redirection: { usb: [{ match: { vid: '1234' }, auto: true }] } },
    { redirection: { staticChannels: [{ name: 'exec' }] } },
    { security: { minimumTls: null } },
    { auth: { mode: 'restricted-admin', passwordHash: 'sentinel-HASH' } },
  ])
    assert.throws(
      () => validateSessionConfig({ ...base(), ...settings }),
      ConfigError,
    );
});

test('idle session timeout accepts bounded milliseconds or null and rejects malformed values', () => {
  for (const idleSessionMs of [1000, 86400000, null]) {
    const value = { ...base(), timeouts: { idleSessionMs } };
    assert.deepEqual(validateSessionConfig(value), value);
  }
  for (const idleSessionMs of [999, 86400001, 1000.5, '1000', true]) {
    assert.throws(
      () => validateSessionConfig({ ...base(), timeouts: { idleSessionMs } }),
      ConfigError,
    );
  }
});

test('explicit TLS security level and certificate server name are validated', () => {
  for (const tlsSecurityLevel of [0, 1, 2, 3, 4, 5]) {
    const config = {
      ...base(),
      target: { host: '127.0.0.1', serverName: 'rdp.example.test' },
      security: { tlsSecurityLevel },
    };
    assert.deepEqual(validateSessionConfig(config), config);
  }
  for (const security of [
    { tlsSecurityLevel: -1 },
    { tlsSecurityLevel: 6 },
    { tlsSecurityLevel: 1.5 },
    { tlsSecurityLevel: null },
  ])
    assert.throws(
      () => validateSessionConfig({ ...base(), security }),
      ConfigError,
    );
  for (const serverName of ['', 'rdp example', 'rdp\nexample'])
    assert.throws(
      () =>
        validateSessionConfig({
          ...base(),
          target: { host: '127.0.0.1', serverName },
        }),
      ConfigError,
    );
});

test('FreeRDP diagnostic settings validate canonical level/filter grammar and clone arrays', () => {
  const levels = ['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'];
  const filters = ['com.freerdp.core:TRACE', 'com.freerdp.*:DEBUG', '*:OFF'];
  for (const freeRdpLogLevel of levels) {
    const value = {
      ...base(),
      diagnostics: { freeRdpLogLevel, freeRdpLogFilters: filters },
    };
    const normalized = validateSessionConfig(value);
    assert.deepEqual(normalized, value);
    assert.notEqual(normalized.diagnostics, value.diagnostics);
    assert.notEqual(
      normalized.diagnostics.freeRdpLogFilters,
      value.diagnostics.freeRdpLogFilters,
    );
  }
  const empty = { ...base(), diagnostics: {} };
  assert.deepEqual(validateSessionConfig(empty), empty);
  const maximum = {
    ...base(),
    diagnostics: {
      freeRdpLogFilters: Array.from(
        { length: 16 },
        () => 'a'.repeat(250) + ':TRACE',
      ),
    },
  };
  assert.equal(
    validateSessionConfig(maximum).diagnostics.freeRdpLogFilters.length,
    16,
  );
  for (const diagnostics of [
    null,
    [],
    'INFO',
    1,
    { unknown: true },
    { freeRdpLogLevel: 'info' },
    { freeRdpLogLevel: 'SILENT' },
    { freeRdpLogLevel: 2 },
    { freeRdpLogLevel: null },
    { freeRdpLogFilters: 'com.freerdp.core:TRACE' },
    { freeRdpLogFilters: [1] },
    { freeRdpLogFilters: Array(17).fill('*:INFO') },
    ...[
      '',
      'a',
      ':INFO',
      'a:',
      'a:info',
      'a:BOGUS',
      'a..b:INFO',
      '.a:INFO',
      'a.:INFO',
      'a b:INFO',
      'a,b:INFO',
      'a/b:INFO',
      'a:INFO:DEBUG',
      'a:INFO:WARNING',
      'a'.repeat(251) + ':TRACE',
    ].map((filter) => ({ freeRdpLogFilters: [filter] })),
  ])
    assert.throws(
      () => validateSessionConfig({ ...base(), diagnostics }),
      ConfigError,
    );
});

test('recursive redaction removes passwords, gateway/proxy secrets, PINs and tokens', () => {
  const value = {
    ...base(),
    gateway: { password: 'sentinel-GW', accessToken: 'sentinel-AT' },
    proxy: { password: 'sentinel-PROXY' },
    replies: [{ pin: 'sentinel-PIN', passwordHash: 'sentinel-HASH' }],
    attachToken: 'sentinel-ATTACH',
    authorization: 'sentinel-AUTH',
  };
  const redacted = JSON.stringify(redactSecrets(value));
  assert.ok(!redacted.includes('sentinel'));
  assert.ok(redacted.includes('rdp.example.internal'));
  assert.equal(value.auth.password, 'sentinel-PASSWORD');
  value.self = value;
  assert.doesNotThrow(() => JSON.stringify(redactSecrets(value)));
  assert.throws(
    () => validateSessionConfig({ ...base(), bad: 'sentinel-INVALID' }),
    (error) => !error.message.includes('sentinel'),
  );
});
