import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ConfigError,
  validateSessionConfig,
  resolveGatewayRoute,
  resolveSshJumpRoute,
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

test('restricted-admin and pass-the-hash require explicit privileged policy', () => {
  const passwordConfig = {
    ...base(),
    auth: {
      username: 'example',
      mode: 'restricted-admin',
      password: 'sentinel-PASSWORD',
    },
  };
  const hash = '0123456789abcdef0123456789abcdef';
  const hashConfig = {
    ...base(),
    auth: {
      username: 'example',
      domain: 'EXAMPLE',
      mode: 'restricted-admin',
      passwordHash: hash,
    },
  };
  for (const config of [passwordConfig, hashConfig]) {
    assert.throws(() => validateSessionConfig(config), ConfigError);
    for (const policy of [
      { restrictedAdmin: false },
      { restrictedAdmin: 'true' },
      { restrictedAdmin: 1 },
      { restrictedAdmin: true, extra: true },
    ])
      assert.throws(() => validateSessionConfig(config, policy), ConfigError);
    const admitted = validateSessionConfig(config, { restrictedAdmin: true });
    assert.deepEqual(admitted, config);
    assert.notEqual(admitted.auth, config.auth);
    assert.equal(admitted.auth.password, config.auth.password);
    assert.equal(admitted.auth.passwordHash, config.auth.passwordHash);
  }
  const nlaConfig = {
    ...passwordConfig,
    security: { protocol: 'nla' },
  };
  assert.deepEqual(
    validateSessionConfig(nlaConfig, { restrictedAdmin: true }),
    nlaConfig,
  );
  for (const invalid of [
    {
      ...base(),
      auth: { ...base().auth, passwordHash: hash },
    },
    {
      ...base(),
      auth: { ...base().auth, mode: 'password', passwordHash: hash },
    },
    {
      ...base(),
      auth: {
        username: 'example',
        mode: 'restricted-admin',
        password: 'sentinel-PASSWORD',
        passwordHash: hash,
      },
    },
    {
      ...base(),
      auth: {
        mode: 'restricted-admin',
        passwordHash: hash,
      },
    },
    {
      ...base(),
      auth: { username: 'example', mode: 'restricted-admin' },
    },
    {
      ...base(),
      auth: { username: 'example', mode: 'restricted-admin', password: '' },
    },
    {
      ...base(),
      auth: {
        username: 'example',
        mode: 'restricted-admin',
        passwordHash: hash.slice(1),
      },
    },
    {
      ...base(),
      auth: {
        username: 'example',
        mode: 'restricted-admin',
        passwordHash: hash + '0',
      },
    },
    {
      ...base(),
      auth: {
        username: 'example',
        mode: 'restricted-admin',
        passwordHash: 'z'.repeat(32),
      },
    },
    {
      ...base(),
      auth: { username: 'example', mode: 'restricted-admin', password: 'x' },
      security: { protocol: 'tls' },
    },
    {
      ...base(),
      auth: { username: 'example', mode: 'restricted-admin', password: 'x' },
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    {
      ...base(),
      auth: { username: 'example', mode: 'restricted-admin', password: 'x' },
      proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
    },
  ])
    assert.throws(
      () => validateSessionConfig(invalid, { restrictedAdmin: true }),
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

test('gateway configuration validates route, credential modes and policy conflicts', () => {
  const same = {
    ...base(),
    gateway: {
      enabled: true,
      host: 'gateway.example.test',
      useSameCredentials: true,
    },
  };
  assert.deepEqual(validateSessionConfig(same), same);
  assert.deepEqual(resolveGatewayRoute(same), {
    host: 'gateway.example.test',
    port: 443,
    transport: 'auto',
    mode: 'same',
  });
  const separate = {
    ...base(),
    gateway: {
      enabled: true,
      host: 'gateway.example.test',
      port: 8443,
      transport: 'http',
      useSameCredentials: false,
      username: 'gateway-user',
      domain: 'EXAMPLE',
      password: 'gateway-secret-sentinel',
    },
  };
  assert.deepEqual(validateSessionConfig(separate), separate);
  assert.deepEqual(resolveGatewayRoute(separate), {
    host: 'gateway.example.test',
    port: 8443,
    transport: 'http',
    mode: 'separate',
    username: 'gateway-user',
    domain: 'EXAMPLE',
  });
  for (const host of ['127.0.0.1', '::1']) {
    const token = {
      ...base(),
      gateway: {
        enabled: true,
        host,
        transport: 'rpc',
        accessToken: 'gateway-token-sentinel',
      },
    };
    assert.deepEqual(validateSessionConfig(token), token);
    assert.deepEqual(resolveGatewayRoute(token), {
      host,
      port: 443,
      transport: 'rpc',
      mode: 'access-token',
    });
  }
  const disabled = { ...base(), gateway: { enabled: false } };
  assert.deepEqual(validateSessionConfig(disabled), disabled);
  assert.equal(resolveGatewayRoute(disabled), undefined);
  assert.throws(
    () =>
      resolveGatewayRoute({
        ...same,
        gateway: { ...same.gateway, extra: true },
      }),
    ConfigError,
  );
  const invalid = [
    { ...base(), gateway: { enabled: true, useSameCredentials: true } },
    {
      ...base(),
      gateway: { enabled: true, host: 'bad..host', useSameCredentials: true },
    },
    {
      ...base(),
      gateway: { enabled: true, host: '[::1]', useSameCredentials: true },
    },
    {
      ...base(),
      gateway: { enabled: true, host: 'gateway.example.test' },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
        username: 'gateway-user',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
        accessToken: 'gateway-token-sentinel',
      },
    },
    {
      ...base(),
      auth: { password: 'target-only' },
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    {
      ...base(),
      auth: { username: 'target-user' },
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    {
      ...base(),
      auth: { username: 'target-user', password: '' },
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    {
      ...base(),
      gateway: { enabled: false, host: 'gateway.example.test' },
    },
    {
      ...base(),
      gateway: { enabled: false, username: 'gateway-user' },
    },
    {
      ...base(),
      gateway: { enabled: true, host: 'gateway.example.test', username: 'gw' },
    },
    {
      ...base(),
      gateway: { enabled: true, host: 'gateway.example.test', password: 'pw' },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        username: 'gateway-user',
        password: 'gateway-secret-sentinel',
        accessToken: 'gateway-token-sentinel',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        accessToken: 'gateway-token-sentinel',
        domain: 'EXAMPLE',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        accessToken: '',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        username: 'gateway-user',
        password: 'gateway-secret-sentinel',
        domain: 'bad\0domain',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        username: 'g'.repeat(257),
        password: 'gateway-secret-sentinel',
      },
    },
    {
      ...base(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: false,
        accessToken: 'gateway-token-sentinel',
      },
      proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
    },
    {
      ...base(),
      proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
  ];
  for (const value of invalid)
    assert.throws(
      () => validateSessionConfig(value),
      (error) =>
        error instanceof ConfigError &&
        !/sentinel|gateway\.example|gateway-user/.test(error.message),
    );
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

test('SSH jump requires explicit host policy, route allowlist and strict host-key files', () => {
  const config = {
    ...base(),
    ssh: { host: 'jump.example.internal', username: 'jump-user' },
  };
  const policy = {
    sshJump: {
      allowedTargets: [
        { host: 'jump.example.internal', username: 'jump-user' },
        { host: 'jump2.example.internal', port: 2222, username: 'other' },
      ],
      identityFile: '/host/keys/id_ed25519',
      knownHostsFile: '/host/keys/known_hosts',
    },
  };
  assert.throws(() => validateSessionConfig(config), ConfigError);
  assert.throws(() => resolveSshJumpRoute(config), ConfigError);
  assert.deepEqual(validateSessionConfig(config, policy), config);
  assert.deepEqual(resolveSshJumpRoute(config, policy), {
    host: 'jump.example.internal',
    port: 22,
    username: 'jump-user',
    identityFile: '/host/keys/id_ed25519',
    knownHostsFile: '/host/keys/known_hosts',
  });
  assert.deepEqual(
    resolveSshJumpRoute(
      {
        ...base(),
        ssh: { host: 'JUMP2.example.internal', port: 2222, username: 'other' },
      },
      policy,
    )?.port,
    2222,
  );
  for (const bad of [
    {},
    { ...policy, extra: true },
    { sshJump: null },
    { sshJump: { ...policy.sshJump, allowedTargets: [] } },
    {
      sshJump: {
        ...policy.sshJump,
        allowedTargets: [
          { host: 'other.example.internal', username: 'jump-user' },
        ],
      },
    },
    {
      sshJump: {
        ...policy.sshJump,
        allowedTargets: [
          { host: 'jump.example.internal', port: 2222, username: 'jump-user' },
        ],
      },
    },
    { sshJump: { ...policy.sshJump, identityFile: '' } },
    { sshJump: { ...policy.sshJump, knownHostsFile: 'bad\npath' } },
    { sshJump: { ...policy.sshJump, sshExecutableArgs: ['ok', 1] } },
    {
      sshJump: {
        ...policy.sshJump,
        allowedTargets: [
          { host: '-jump.example.internal', username: 'jump-user' },
        ],
      },
    },
    {
      sshJump: {
        ...policy.sshJump,
        allowedTargets: [{ host: 'jump.example.internal', username: '-bad' }],
      },
    },
    {
      sshJump: {
        ...policy.sshJump,
        allowedTargets: [
          { host: 'jump.example.internal', username: 'jump-user' },
          { host: 'JUMP.example.internal', username: 'jump-user' },
        ],
      },
    },
  ])
    assert.throws(() => validateSessionConfig(config, bad), ConfigError);
  for (const route of [
    {
      ...config,
      proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
    },
    {
      ...config,
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    { ...config, target: { ...config.target, preferIPv6: true } },
    { ...config, target: { ...config.target, forceIpVersion: 4 } },
    {
      ...config,
      ssh: { host: 'jump.example.internal', username: 'jump-user', port: 2222 },
    },
    {
      ...config,
      auth: {
        username: 'example',
        mode: 'restricted-admin',
        password: 'sentinel-PASSWORD',
      },
    },
  ])
    assert.throws(
      () =>
        validateSessionConfig(
          route,
          route.auth?.mode === 'restricted-admin'
            ? { ...policy, restrictedAdmin: true }
            : policy,
        ),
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
