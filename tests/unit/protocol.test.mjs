import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  PacketDecoder,
  ProtocolError,
  decodeHeader,
  encodePacket,
  helloPayload,
  decodeBuild,
  encodeConnectionSettings,
  decodeConnectionState,
  decodeMediaDirty,
  decodeCertificatePrompt,
  encodeCertificateDecision,
  decodeCapturedFrame,
  encodeJpegRecords,
  MAX_JPEG_BYTES,
  decodeAvcFrame,
  encodeAvcRecords,
} from '../../packages/protocol/dist/index.js';
test('audio buffer: schema-9 golden selection, output dependency and legacy HELLO default', () => {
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
  const encoded = encodeConnectionSettings({
    ...settings,
    pcmOutput: true,
    audioBuffer200: true,
  });
  assert.equal(
    encoded.toString('hex'),
    '000900096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e81e145000003d0900003d090000000044',
  );
  assert.equal(
    encodeConnectionSettings({
      ...settings,
      opusOutput: true,
      audioBuffer200: true,
    }).at(-1),
    72,
  );
  assert.equal(
    encodeConnectionSettings({
      ...settings,
      pcmOutput: true,
      audioBuffer200: false,
    }).readUInt16BE(0),
    5,
  );
  assert.throws(
    () => encodeConnectionSettings({ ...settings, audioBuffer200: true }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        pcmOutput: true,
        audioBuffer200: 200,
      }),
    ProtocolError,
  );
  const strings = [
    '0.1.0',
    'fixture',
    '3.32.1',
    '3.32.1',
    'windows',
    'x64',
    'framed-pipes',
  ].flatMap((text) => {
    const value = Buffer.from(text),
      length = Buffer.alloc(2);
    length.writeUInt16BE(value.length);
    return [length, value];
  });
  const report = Buffer.concat([Buffer.from('00011005', 'hex'), ...strings]);
  assert.equal(decodeBuild(report).capabilities.audioBuffer200, false);
  assert.equal(
    decodeBuild(Buffer.concat([report, Buffer.from('0001000000000004', 'hex')]))
      .capabilities.audioBuffer200,
    true,
  );
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([report, Buffer.from('0001000000000010', 'hex')]),
      ),
    ProtocolError,
  );
  const absent = Buffer.from(report);
  absent.writeUInt16BE(5, 2);
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([absent, Buffer.from('0001000000000004', 'hex')]),
      ),
    ProtocolError,
  );
});

test('TLS CONFIGURE schema 19 carries security level and server name with optional proxy', () => {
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
  const direct = encodeConnectionSettings({
    ...settings,
    serverName: 'rdp.example.test',
    tlsSecurityLevel: 4,
  });
  assert.equal(direct.readUInt16BE(0), 19);
  const suffix = Buffer.concat([
    Buffer.alloc(6),
    Buffer.from([4]),
    Buffer.from('0010', 'hex'),
    Buffer.from('rdp.example.test'),
  ]);
  assert.deepEqual(direct.subarray(direct.length - suffix.length), suffix);
  assert.equal(
    encodeConnectionSettings({ ...settings, tlsSecurityLevel: 2 }).readUInt16BE(
      0,
    ),
    19,
  );
  const proxied = encodeConnectionSettings({
    ...settings,
    host: '127.0.0.1',
    proxy: {
      type: 'socks5',
      host: 'proxy.example.test',
      port: 1080,
      auth: true,
    },
    serverName: 'rdp.example.test',
    tlsSecurityLevel: 5,
  });
  assert.equal(proxied.readUInt16BE(0), 19);
  const proxySuffix = Buffer.concat([
    Buffer.from('020104380012', 'hex'),
    Buffer.from('proxy.example.test'),
    Buffer.from([5]),
    Buffer.from('0010', 'hex'),
    Buffer.from('rdp.example.test'),
  ]);
  assert.deepEqual(
    proxied.subarray(proxied.length - proxySuffix.length),
    proxySuffix,
  );
  for (const patch of [
    { tlsSecurityLevel: -1 },
    { tlsSecurityLevel: 6 },
    { tlsSecurityLevel: 1.5 },
    { serverName: '' },
    { serverName: 'a..b' },
    { serverName: '[::1]' },
    { serverName: 'a\r\nb' },
    { serverName: 'a'.repeat(254) },
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...settings, ...patch }),
      ProtocolError,
    );
  const strings = [
    '0.1.0',
    'fixture',
    '3.32.1',
    '3.32.1',
    'windows',
    'x64',
    'framed-pipes',
  ].flatMap((text) => {
    const value = Buffer.from(text),
      length = Buffer.alloc(2);
    length.writeUInt16BE(value.length);
    return [length, value];
  });
  const report = Buffer.concat([Buffer.from('00011005', 'hex'), ...strings]);
  const tls = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000001000000', 'hex')]),
  ).capabilities;
  assert.equal(tls.rdpTlsSecurityLevel, true);
  assert.equal(tls.rdpServerName, undefined);
  const serverName = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000002000000', 'hex')]),
  ).capabilities;
  assert.equal(serverName.rdpServerName, true);
  assert.equal(serverName.rdpTlsSecurityLevel, undefined);
  const validity = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000004000000', 'hex')]),
  ).capabilities;
  assert.equal(validity.certificateValidity, true);
  assert.equal(validity.rdpServerName, undefined);
  const withoutCore = Buffer.from(report);
  withoutCore.writeUInt16BE(0x1001, 2);
  const logs = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000008000000', 'hex')]),
  ).capabilities;
  assert.equal(logs.freeRdpLogging, true);
  assert.equal(logs.certificateValidity, undefined);
  const legacyLogs = decodeBuild(report).capabilities;
  assert.equal(legacyLogs.freeRdpLogging, undefined);
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([withoutCore, Buffer.from('0001000008000000', 'hex')]),
      ),
    ProtocolError,
  );
  const gateway = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000010000000', 'hex')]),
  ).capabilities;
  assert.equal(gateway.rdpGateway, true);
  assert.equal(gateway.rdpProxy, undefined);
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([withoutCore, Buffer.from('0001000010000000', 'hex')]),
      ),
    ProtocolError,
  );
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([report, Buffer.from('0001000080000000', 'hex')]),
      ),
    ProtocolError,
  );
  const restricted = decodeBuild(
    Buffer.concat([report, Buffer.from('0001000020000000', 'hex')]),
  ).capabilities;
  assert.equal(restricted.rdpRestrictedAdmin, true);
  assert.equal(restricted.rdpGateway, undefined);
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([withoutCore, Buffer.from('0001000020000000', 'hex')]),
      ),
    ProtocolError,
  );
  assert.throws(
    () =>
      decodeBuild(
        Buffer.concat([withoutCore, Buffer.from('0001000001000000', 'hex')]),
      ),
    ProtocolError,
  );
});

test('FreeRDP diagnostic CONFIGURE schema 20 inherits schema 19 and bounds logs', () => {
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
  const diagnostics = {
    freeRdpLogLevel: 'DEBUG',
    freeRdpLogFilters: ['com.freerdp.core:TRACE', '*:OFF'],
  };
  const encoded = encodeConnectionSettings({
    ...settings,
    serverName: 'rdp.example.test',
    tlsSecurityLevel: 4,
    diagnostics,
  });
  assert.equal(encoded.readUInt16BE(0), 20);
  const base19 = encodeConnectionSettings({
    ...settings,
    serverName: 'rdp.example.test',
    tlsSecurityLevel: 4,
  });
  assert.equal(base19.readUInt16BE(0), 19);
  const filters = diagnostics.freeRdpLogFilters;
  const count = Buffer.alloc(2);
  count.writeUInt16BE(filters.length);
  const suffix = Buffer.concat([
    Buffer.from([1]), // DEBUG
    count,
    ...filters.flatMap((filter) => {
      const bytes = Buffer.from(filter, 'ascii');
      const length = Buffer.alloc(2);
      length.writeUInt16BE(bytes.length);
      return [length, bytes];
    }),
  ]);
  assert.deepEqual(
    encoded,
    Buffer.concat([Buffer.from([0, 20]), base19.subarray(2), suffix]),
  );
  const legacy = { ...settings, tlsSecurityLevel: 2 };
  for (const omitted of [{}, { freeRdpLogFilters: [] }])
    assert.equal(
      encodeConnectionSettings({
        ...legacy,
        diagnostics: omitted,
      }).readUInt16BE(0),
      19,
    );
  assert.equal(
    encodeConnectionSettings({
      ...legacy,
      diagnostics: { freeRdpLogLevel: 'OFF' },
    }).readUInt16BE(0),
    20,
  );
  const filterOnly = encodeConnectionSettings({
    ...legacy,
    diagnostics: { freeRdpLogFilters: ['*:ERROR'] },
  });
  assert.equal(filterOnly.readUInt16BE(0), 20);
  const filterOnlyTail = Buffer.concat([
    Buffer.from([6]), // OFF root level; filter can enable a named logger
    Buffer.from('000100072a3a4552524f52', 'hex'),
  ]);
  assert.deepEqual(
    filterOnly.subarray(filterOnly.length - filterOnlyTail.length),
    filterOnlyTail,
  );
  const invalidFilters = [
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
    'a'.repeat(251) + ':TRACE',
  ];
  for (const invalid of [
    null,
    [],
    'INFO',
    1,
    { unknown: true },
    { freeRdpLogLevel: 'info' },
    { freeRdpLogLevel: 2 },
    { freeRdpLogFilters: 'com.freerdp.core:TRACE' },
    { freeRdpLogFilters: [1] },
    { freeRdpLogFilters: Array(17).fill('*:INFO') },
    ...invalidFilters.map((filter) => ({ freeRdpLogFilters: [filter] })),
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...legacy, diagnostics: invalid }),
      ProtocolError,
    );
  assert.doesNotThrow(() =>
    encodeConnectionSettings({
      ...legacy,
      diagnostics: { freeRdpLogFilters: ['a'.repeat(250) + ':TRACE'] },
    }),
  );
});

test('RDP Gateway CONFIGURE schema 21 carries route and credential mode without secrets', () => {
  const settings = {
    host: 'localhost',
    username: 'u',
    domain: '',
    port: 3389,
    width: 1024,
    height: 768,
    colorDepth: 32,
    security: 2,
    certificatePolicy: 0,
    minimumTls: 2,
    connectMs: 5000,
    tcpAckMs: 1000,
  };
  const base19 = encodeConnectionSettings({
    ...settings,
    tlsSecurityLevel: 2,
  });
  assert.equal(base19.readUInt16BE(0), 19);
  const text = (value) => {
    const bytes = Buffer.from(value, 'utf8');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const cases = [
    {
      gateway: {
        host: 'gateway.example.test',
        port: 443,
        transport: 'auto',
        mode: 'same',
      },
      mode: 0,
      transport: 0,
      username: '',
      domain: '',
    },
    {
      gateway: {
        host: 'gateway.example.test',
        port: 8443,
        transport: 'http',
        mode: 'separate',
        username: 'gateway-user',
        domain: 'EXAMPLE',
      },
      mode: 1,
      transport: 1,
      username: 'gateway-user',
      domain: 'EXAMPLE',
    },
    {
      gateway: {
        host: '::1',
        port: 443,
        transport: 'rpc',
        mode: 'access-token',
      },
      mode: 2,
      transport: 2,
      username: '',
      domain: '',
    },
  ];
  for (const item of cases) {
    const encoded = encodeConnectionSettings({
      ...settings,
      tlsSecurityLevel: 2,
      gateway: item.gateway,
    });
    assert.equal(encoded.readUInt16BE(0), 21);
    const prefix = Buffer.concat([Buffer.from([0, 21]), base19.subarray(2)]);
    const tail = Buffer.concat([
      Buffer.from([6, 0, 0]),
      Buffer.from([item.mode, item.transport]),
      Buffer.from([item.gateway.port >> 8, item.gateway.port & 255]),
      text(item.gateway.host),
      text(item.username),
      text(item.domain),
    ]);
    assert.deepEqual(encoded, Buffer.concat([prefix, tail]));
  }
  const diagnostics = {
    freeRdpLogLevel: 'DEBUG',
    freeRdpLogFilters: ['com.freerdp.core:TRACE'],
  };
  const withDiagnostics = encodeConnectionSettings({
    ...settings,
    tlsSecurityLevel: 4,
    serverName: 'rdp.example.test',
    gateway: cases[1].gateway,
    diagnostics,
  });
  assert.equal(withDiagnostics.readUInt16BE(0), 21);
  const baseTls = encodeConnectionSettings({
    ...settings,
    tlsSecurityLevel: 4,
    serverName: 'rdp.example.test',
  });
  const expectedPrefix = Buffer.concat([
    Buffer.from([0, 21]),
    baseTls.subarray(2),
  ]);
  assert.deepEqual(
    withDiagnostics.subarray(0, expectedPrefix.length),
    expectedPrefix,
  );
  assert.ok(
    withDiagnostics.includes(Buffer.from('com.freerdp.core:TRACE', 'ascii')),
  );
  const valid = cases[1].gateway;
  for (const gateway of [
    null,
    1,
    'gateway',
    [],
    {},
    { ...valid, host: 'bad..host' },
    { ...valid, host: '[::1]' },
    { ...valid, host: 'gateway.example.test', port: 0 },
    { ...valid, host: 'gateway.example.test', port: 65536 },
    { ...valid, host: 'gateway.example.test', port: 1.5 },
    { ...valid, host: 'gateway.example.test', transport: 'arm' },
    { ...valid, host: 'gateway.example.test', mode: 'other' },
    { ...cases[0].gateway, username: 'gateway-user' },
    { ...cases[0].gateway, domain: 'EXAMPLE' },
    { ...cases[2].gateway, username: 'gateway-user' },
    { ...valid, username: undefined },
    { ...valid, username: '' },
    { ...valid, username: 'u'.repeat(257) },
    { ...valid, username: 'bad\0user' },
    { ...valid, domain: 'd'.repeat(257) },
    { ...valid, domain: 'bad\0domain' },
    { ...valid, extra: true },
    { ...valid, password: 'gateway-secret-sentinel' },
    { ...valid, accessToken: 'gateway-token-sentinel' },
    { ...valid, mode: 'same', username: 'gateway-user' },
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...settings, gateway }),
      ProtocolError,
    );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        username: '',
        gateway: cases[1].gateway,
      }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        gateway: cases[0].gateway,
        proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
      }),
    ProtocolError,
  );
});

test('Restricted-admin CONFIGURE schema 22 carries credential mode without secrets', () => {
  const settings = {
    host: '127.0.0.1',
    username: 'restricted-user',
    domain: 'EXAMPLE',
    port: 3389,
    width: 1024,
    height: 768,
    colorDepth: 32,
    security: 0,
    certificatePolicy: 1,
    minimumTls: 2,
    connectMs: 5000,
    tcpAckMs: 1000,
  };
  const base20 = encodeConnectionSettings({
    ...settings,
    diagnostics: { freeRdpLogLevel: 'OFF' },
  });
  assert.equal(base20.readUInt16BE(0), 20);
  for (const [mode, byte] of [
    ['password', 1],
    ['nt-hash', 2],
  ]) {
    const encoded = encodeConnectionSettings({
      ...settings,
      restrictedAdmin: mode,
    });
    assert.equal(encoded.readUInt16BE(0), 22);
    assert.deepEqual(
      encoded,
      Buffer.concat([
        Buffer.from([0, 22]),
        base20.subarray(2),
        Buffer.from([byte]),
      ]),
    );
  }
  const diagnostics = {
    freeRdpLogLevel: 'DEBUG',
    freeRdpLogFilters: ['com.freerdp.core:TRACE'],
  };
  const withDiagnostics = encodeConnectionSettings({
    ...settings,
    security: 1,
    restrictedAdmin: 'nt-hash',
    tlsSecurityLevel: 4,
    serverName: 'rdp.example.test',
    diagnostics,
  });
  assert.equal(withDiagnostics.readUInt16BE(0), 22);
  assert.ok(withDiagnostics.includes(Buffer.from('com.freerdp.core:TRACE')));
  assert.equal(withDiagnostics.at(-1), 2);
  const valid = { ...settings, restrictedAdmin: 'password' };
  for (const patch of [
    { restrictedAdmin: null },
    { restrictedAdmin: 'other' },
    { restrictedAdmin: 1 },
    { restrictedAdmin: 'password', username: '' },
    { restrictedAdmin: 'password', security: 2 },
    {
      restrictedAdmin: 'password',
      proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
    },
    {
      restrictedAdmin: 'nt-hash',
      gateway: {
        host: 'gateway.example.test',
        port: 443,
        transport: 'auto',
        mode: 'same',
      },
    },
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...valid, ...patch }),
      ProtocolError,
    );
  assert.equal(
    encodeConnectionSettings({ ...valid, security: 1 }).readUInt16BE(0),
    22,
  );
});

test('AVC IPC/RWB1 independent vectors, parameter sets, keyframe classification and allocation bounds', () => {
  const config = '0142c01effe100046742c01e01000468ce3c80';
  const payload = Buffer.from(
    '00000000000000010000000000000002008000400200001300000006' +
      config +
      '000000026588',
    'hex',
  );
  const frame = decodeAvcFrame(payload);
  assert.equal(frame.avc.keyframe, true);
  assert.equal(frame.width, 128);
  const records = encodeAvcRecords(frame, 10, true);
  assert.equal(
    records[0].toString('hex'),
    '5257423101010002000000010000000a00000000000000020000001b0101008000400000' +
      config,
  );
  assert.equal(
    records[1].toString('hex'),
    '5257423101020003000000010000000b000000000000000200000006000000026588',
  );
  const delta = Buffer.from(payload);
  delta[20] = 1;
  delta[delta.length - 2] = 0x41;
  assert.equal(decodeAvcFrame(delta).avc.keyframe, false);
  assert.throws(
    () => encodeAvcRecords(decodeAvcFrame(delta), 0, true),
    ProtocolError,
  );
  const unchanged = Buffer.from(payload.subarray(0, 28));
  unchanged.fill(0, 20);
  assert.equal(decodeAvcFrame(unchanged).avc, undefined);
  for (const offset of [
    16,
    18,
    20,
    21,
    22,
    24,
    28,
    32,
    33,
    34,
    36,
    40,
    43,
    payload.length - 2,
  ]) {
    const bad = Buffer.from(payload);
    bad[offset] ^= 255;
    assert.throws(() => decodeAvcFrame(bad), ProtocolError, 'offset ' + offset);
  }
  assert.throws(() => decodeAvcFrame(payload.subarray(0, -1)), ProtocolError);
  assert.throws(
    () => decodeAvcFrame(Buffer.concat([unchanged, Buffer.alloc(1)])),
    ProtocolError,
  );
  const mixed = {
    ...frame,
    avc: { ...frame.avc, bytes: Buffer.from('000000076588000001419a', 'hex') },
  };
  assert.throws(() => encodeAvcRecords(mixed, 0, false), ProtocolError);
  const many = {
    ...frame,
    avc: {
      ...frame.avc,
      keyframe: false,
      bytes: Buffer.concat(
        Array.from({ length: 1025 }, () => Buffer.from('00000002419a', 'hex')),
      ),
    },
  };
  assert.throws(() => encodeAvcRecords(many, 0, false), ProtocolError);
  for (const [kind, length] of [
    [Kind.CaptureAvc, 11],
    [Kind.FrameAvc, 27],
    [Kind.FrameAvc, MAX_JPEG_BYTES + 2059 + 29],
  ])
    assert.throws(
      () =>
        encodePacket({ kind, requestId: 1n, payload: Buffer.alloc(length) }),
      ProtocolError,
    );
  const header = encodePacket({
    kind: Kind.FrameAvc,
    requestId: 1n,
    payload,
  }).subarray(0, 24);
  header.writeUInt32BE(MAX_JPEG_BYTES + 2059 + 29, 20);
  assert.throws(() => decodeHeader(header), ProtocolError);
});

test('JPEG IPC metadata and RWB1 vectors have independent byte order and strict bounds', () => {
  const payload = Buffer.from(
    '000000000000000100000000000000020400030001000000ffd8ffd9',
    'hex',
  );
  const frame = decodeCapturedFrame(payload);
  assert.equal(frame.revision, 1n);
  assert.equal(frame.width, 1024);
  assert.equal(frame.height, 768);
  const records = encodeJpegRecords(frame, 10, true);
  assert.equal(
    records[0].toString('hex'),
    '5257423101010002000000010000000a0000000000000002000000080102040003000000',
  );
  assert.equal(
    records[1].toString('hex'),
    '5257423101020003000000010000000b000000000000000200000004ffd8ffd9',
  );
  const noChange = Buffer.from(payload.subarray(0, 24));
  noChange[20] = 0;
  assert.equal(decodeCapturedFrame(noChange).jpeg, undefined);
  const zeroRevision = Buffer.from(payload);
  zeroRevision.fill(0, 0, 8);
  assert.throws(() => decodeCapturedFrame(zeroRevision), ProtocolError);
  for (const offset of [16, 18, 20, 21, 25, 27]) {
    const bad = Buffer.from(payload);
    bad[offset] = 255;
    assert.throws(() => decodeCapturedFrame(bad), ProtocolError);
  }
  assert.throws(
    () => decodeCapturedFrame(payload.subarray(0, 23)),
    ProtocolError,
  );
  assert.throws(
    () => decodeCapturedFrame(Buffer.alloc(MAX_JPEG_BYTES + 25)),
    ProtocolError,
  );
  assert.throws(
    () => decodeCapturedFrame(Buffer.concat([noChange, Buffer.alloc(1)])),
    ProtocolError,
  );
  const header = encodePacket({
    kind: Kind.Frame,
    requestId: 1n,
    payload,
  }).subarray(0, 24);
  header.writeUInt32BE(MAX_JPEG_BYTES + 25, 20);
  assert.throws(() => decodeHeader(header), ProtocolError);
});

test('RWI1 golden network-order vector is independent of native serializer', () => {
  const packet = encodePacket({
    kind: Kind.Hello,
    requestId: 0x0102030405060708n,
    payload: helloPayload(),
  });
  assert.equal(
    packet.toString('hex'),
    '5257493100010001000000000102030405060708000000080001000100000000',
  );
});

test('printer cache private setup and drain controls enforce their negotiated envelope limits', () => {
  assert.deepEqual(
    [
      Kind.PrinterCachePrepare,
      Kind.PrinterCachePrepareResult,
      Kind.PrinterCacheDrain,
      Kind.PrinterCacheDrainResult,
    ],
    [58, 59, 60, 61],
  );
  for (const [kind, size] of [
    [Kind.PrinterCachePrepare, 8],
    [Kind.PrinterCachePrepareResult, 16],
    [Kind.PrinterCacheDrain, 0],
    [Kind.PrinterCacheDrainResult, 16],
  ]) {
    const payload = Buffer.alloc(size),
      packet = encodePacket({ kind, requestId: 9n, payload });
    assert.deepEqual(decodeHeader(packet.subarray(0, 24)), {
      kind,
      requestId: 9n,
      length: size,
    });
    for (const badSize of [size === 0 ? 1 : size - 1, size + 1])
      assert.throws(
        () =>
          encodePacket({
            kind,
            requestId: 9n,
            payload: Buffer.alloc(badSize),
          }),
        ProtocolError,
      );
    assert.throws(
      () => encodePacket({ kind, requestId: 0n, payload }),
      ProtocolError,
    );
  }
});

test('printer resource sampling uses fixed private payloads and nonzero correlations', () => {
  assert.deepEqual(
    [Kind.PrinterResourceSample, Kind.PrinterResourceSnapshot],
    [62, 63],
  );
  for (const [kind, size] of [
    [Kind.PrinterResourceSample, 0],
    [Kind.PrinterResourceSnapshot, 52],
  ]) {
    const payload = Buffer.alloc(size);
    const packet = encodePacket({ kind, requestId: 9n, payload });
    assert.deepEqual(decodeHeader(packet.subarray(0, 24)), {
      kind,
      requestId: 9n,
      length: size,
    });
    for (const badSize of [size === 0 ? 1 : size - 1, size + 1])
      assert.throws(
        () =>
          encodePacket({ kind, requestId: 9n, payload: Buffer.alloc(badSize) }),
        ProtocolError,
      );
    assert.throws(
      () => encodePacket({ kind, requestId: 0n, payload }),
      ProtocolError,
    );
  }
});

test('build IPC: video quality capability preserves old peers and requires the native connection core', () => {
  const build = (flags) => {
    const header = Buffer.alloc(4);
    header.writeUInt16BE(1, 0);
    header.writeUInt16BE(flags, 2);
    return Buffer.concat([
      header,
      ...[
        '0.1.0',
        'fixture',
        '3.32.1',
        '3.32.1',
        'windows',
        'x64',
        'framed-pipes',
      ].flatMap((value) => {
        const text = Buffer.from(value);
        const size = Buffer.alloc(2);
        size.writeUInt16BE(text.length);
        return [size, text];
      }),
    ]);
  };
  assert.equal(decodeBuild(build(253)).capabilities.videoQuality, false);
  assert.equal(decodeBuild(build(509)).capabilities.videoQuality, true);
  assert.equal(decodeBuild(build(509)).capabilities.displayControl, false);
  assert.equal(decodeBuild(build(1021)).capabilities.displayControl, true);
  assert.equal(decodeBuild(build(1021)).capabilities.unicodeInput, false);
  assert.equal(decodeBuild(build(2045)).capabilities.unicodeInput, true);
  assert.equal(decodeBuild(build(4093)).capabilities.pcmOutput, false);
  assert.equal(decodeBuild(build(8189)).capabilities.pcmOutput, true);
  assert.equal(decodeBuild(build(8189)).capabilities.opusOutput, false);
  assert.equal(decodeBuild(build(16381)).capabilities.opusOutput, true);
  assert.equal(decodeBuild(build(8197)).capabilities.opusOutput, true);
  assert.equal(decodeBuild(build(8197)).capabilities.pcmOutput, false);
  assert.equal(decodeBuild(build(16381)).capabilities.audioReset, false);
  assert.equal(decodeBuild(build(24581)).capabilities.audioReset, true);
  assert.equal(decodeBuild(build(20485)).capabilities.audioReset, true);
  assert.equal(decodeBuild(build(32765)).capabilities.audioReset, true);
  assert.equal(decodeBuild(build(32765)).capabilities.pcmInput, false);
  assert.equal(decodeBuild(build(32773)).capabilities.pcmInput, true);
  assert.equal(decodeBuild(build(32773)).capabilities.opusOutput, false);
  assert.equal(decodeBuild(build(65533)).capabilities.pcmInput, true);
  for (const flags of [1, 253, 2045, 4093])
    assert.equal(decodeBuild(build(flags)).capabilities.penInput, false);
  for (const flags of [
    257, 513, 1025, 1029, 2049, 4097, 8193, 16385, 16389, 32769,
  ])
    assert.throws(() => decodeBuild(build(flags)), ProtocolError);
  const extended = (flags, bits) =>
    Buffer.concat([build(flags), Buffer.from([0, 1, 0, 0, ...bits])]);
  const dirty = (flags, bits) =>
    decodeBuild(extended(flags, bits)).capabilities.mediaDirtyNotify;
  assert.equal(dirty(5, [0x40, 0, 0, 0]), true);
  assert.throws(() => decodeBuild(extended(1, [0x40, 0, 0, 0])), ProtocolError);
  assert.throws(() => decodeBuild(extended(5, [0x80, 0, 0, 0])), ProtocolError);
});
test('media dirty notifications use fixed revision payloads and zero correlation', () => {
  const payload = Buffer.alloc(8);
  payload.writeBigUInt64BE(7n);
  assert.equal(decodeMediaDirty(payload), 7n);
  assert.throws(() => decodeMediaDirty(Buffer.alloc(8)), ProtocolError);
  assert.throws(() => decodeMediaDirty(payload.subarray(0, 7)), ProtocolError);
  assert.throws(() => decodeMediaDirty(Buffer.alloc(9)), ProtocolError);
  const packet = encodePacket({
    kind: Kind.MediaDirty,
    requestId: 0n,
    payload,
  });
  assert.equal(packet.readUInt16BE(6), 70);
  assert.throws(
    () => encodePacket({ kind: Kind.MediaDirty, requestId: 1n, payload }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodePacket({
        kind: Kind.MediaDirty,
        requestId: 0n,
        payload: payload.subarray(0, 7),
      }),
    ProtocolError,
  );
});

test('connection IPC: independent golden settings, byte limits and no legacy security fallback', () => {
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
  assert.equal(
    encodeConnectionSettings(settings).toString('hex'),
    '000100096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e8',
  );
  const videoQuality = {
    h264Fps: 10,
    jpegFps: 10,
    jpegQuality: 60,
    targetBitrate: 1000000,
    maxBitrate: 2000000,
  };
  assert.equal(
    encodeConnectionSettings({ ...settings, pcmOutput: true }).toString('hex'),
    '000500096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e81e145000003d0900003d090000000004',
  );
  assert.equal(
    encodeConnectionSettings({ ...settings, opusOutput: true }).toString('hex'),
    '000600096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e81e145000003d0900003d090000000008',
  );
  for (const touch of [false, true])
    for (const dynamicResolution of [false, true]) {
      const bytes = encodeConnectionSettings({
        ...settings,
        opusOutput: true,
        touch,
        dynamicResolution,
      });
      assert.equal(bytes.readUInt16BE(0), 6);
      assert.equal(
        bytes.subarray(-4).readUInt32BE(0),
        8 | (touch ? 2 : 0) | (dynamicResolution ? 1 : 0),
      );
    }
  assert.deepEqual(
    encodeConnectionSettings({ ...settings, opusOutput: false }),
    encodeConnectionSettings(settings),
  );
  assert.deepEqual(
    encodeConnectionSettings({
      ...settings,
      pcmOutput: true,
      opusOutput: false,
    }),
    encodeConnectionSettings({ ...settings, pcmOutput: true }),
  );
  for (const opusOutput of [null, 1, 'opus'])
    assert.throws(
      () => encodeConnectionSettings({ ...settings, opusOutput }),
      ProtocolError,
    );
  assert.throws(
    () =>
      encodeConnectionSettings({
        ...settings,
        opusOutput: true,
        pcmOutput: true,
      }),
    ProtocolError,
  );
  assert.equal(
    encodeConnectionSettings({
      ...settings,
      pcmOutput: true,
      touch: true,
      dynamicResolution: true,
    })
      .subarray(-4)
      .readUInt32BE(0),
    7,
  );
  assert.deepEqual(
    encodeConnectionSettings({ ...settings, pcmOutput: false }),
    encodeConnectionSettings(settings),
  );
  assert.throws(
    () => encodeConnectionSettings({ ...settings, pcmOutput: 'pcm' }),
    ProtocolError,
  );
  assert.equal(
    encodeConnectionSettings({ ...settings, videoQuality }).toString('hex'),
    '000200096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e80a0a3c00000f4240001e8480',
  );
  assert.equal(
    encodeConnectionSettings({
      ...settings,
      videoQuality,
      dynamicResolution: true,
    }).toString('hex'),
    '000300096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e80a0a3c00000f4240001e848000000001',
  );
  assert.equal(
    encodeConnectionSettings({ ...settings, dynamicResolution: true }).toString(
      'hex',
    ),
    '000300096c6f63616c686f737400017500000d3d0400030000200201020000001388000003e81e145000003d0900003d090000000001',
  );
  assert.deepEqual(
    encodeConnectionSettings({ ...settings, dynamicResolution: false }),
    encodeConnectionSettings(settings),
  );
  assert.throws(
    () => encodeConnectionSettings({ ...settings, dynamicResolution: 1 }),
    ProtocolError,
  );
  for (const patch of [
    { h264Fps: 0 },
    { h264Fps: 31 },
    { jpegFps: 21 },
    { jpegQuality: 0 },
    { jpegQuality: 101 },
    { targetBitrate: 99999 },
    { maxBitrate: 999999 },
    { maxBitrate: 20000001 },
    { maxBitrate: NaN },
  ])
    assert.throws(
      () =>
        encodeConnectionSettings({
          ...settings,
          videoQuality: { ...videoQuality, ...patch },
        }),
      ProtocolError,
    );
  for (const patch of [
    { host: '' },
    { host: 'host name' },
    { username: 'bad\0secret' },
    { username: '\ud800' },
    { username: 'я'.repeat(129) },
    { port: 0 },
    { width: 7681 },
    { height: 4321 },
    { colorDepth: 8 },
    { security: 3 },
    { certificatePolicy: 2 },
    { minimumTls: 1 },
    { connectMs: 99 },
    { tcpAckMs: 120001 },
  ])
    assert.throws(
      () => encodeConnectionSettings({ ...settings, ...patch }),
      ProtocolError,
    );
  assert.doesNotThrow(() =>
    encodePacket({
      kind: Kind.Secret,
      requestId: 1n,
      payload: Buffer.alloc(8196),
    }),
  );
  for (const [kind, length] of [
    [Kind.Configure, 16385],
    [Kind.Secret, 8197],
    [Kind.State, 7],
    [Kind.Certificate, 41],
    [Kind.CertificateDecision, 40],
  ]) {
    assert.throws(
      () =>
        encodePacket({ kind, requestId: 1n, payload: Buffer.alloc(length) }),
      ProtocolError,
    );
  }
  const state = Buffer.from('0005000300020008', 'hex');
  assert.deepEqual(decodeConnectionState(state), {
    state: 'failed',
    error: 'RDP_CERTIFICATE_REJECTED',
    nativeError: 131080,
  });
  for (const malformed of [
    Buffer.alloc(8),
    Buffer.from('0003000300000000', 'hex'),
    Buffer.from('0005000000000000', 'hex'),
  ])
    assert.throws(() => decodeConnectionState(malformed), ProtocolError);
});

test('certificate IPC: challenge and SHA-256 bound decisions, bounded metadata and no PEM echo', () => {
  const bytes = Buffer.alloc(42);
  bytes.writeBigUInt64BE(1n);
  bytes.writeUInt16BE(3, 8);
  bytes.fill(0xa5, 10);
  const prompt = decodeCertificatePrompt(bytes);
  assert.deepEqual(prompt, {
    challenge: '1',
    fingerprint: 'sha256:' + 'a5'.repeat(32),
    untrusted: true,
    hostnameMismatch: true,
  });
  const decision = encodeCertificateDecision(prompt, true);
  assert.equal(
    decision.toString('hex'),
    '0000000000000001' + 'a5'.repeat(32) + '01',
  );
  for (const patch of [
    { challenge: '0' },
    { challenge: '-1' },
    { challenge: '18446744073709551616' },
    { fingerprint: 'sha256:bad' },
  ])
    assert.throws(
      () => encodeCertificateDecision({ ...prompt, ...patch }, true),
      ProtocolError,
    );
  bytes.writeUInt16BE(4, 8);
  assert.throws(() => decodeCertificatePrompt(bytes), ProtocolError);
});

test('fragmentation at every split and coalesced empty records', () => {
  const records = [
    { kind: Kind.Hello, requestId: 1n, payload: helloPayload() },
    { kind: Kind.Heartbeat, requestId: 2n, payload: Buffer.alloc(0) },
    {
      kind: Kind.Shutdown,
      requestId: 0xffffffffffffffffn,
      payload: Buffer.alloc(0),
    },
  ];
  const bytes = Buffer.concat(records.map(encodePacket));
  for (let i = 0; i <= bytes.length; ++i) {
    const decoder = new PacketDecoder();
    const output = [];
    decoder.push(bytes.subarray(0, i), (packet) => output.push(packet));
    decoder.push(bytes.subarray(i), (packet) => output.push(packet));
    decoder.finish();
    assert.deepEqual(output, records);
  }
  const decoder = new PacketDecoder();
  const output = [];
  for (const byte of bytes)
    decoder.push(Buffer.from([byte]), (packet) => output.push(packet));
  assert.deepEqual(output, records);
});

test('reject unknown kinds, versions, flags and lengths before payload allocation', () => {
  const good = encodePacket({
    kind: Kind.Heartbeat,
    requestId: 1n,
    payload: Buffer.alloc(0),
  });
  for (const index of [0, 4, 7, 8, 20, 23]) {
    const bad = Buffer.from(good);
    bad[index] = 255;
    const decoder = new PacketDecoder();
    assert.throws(() => decoder.push(bad, () => assert.fail()), ProtocolError);
    assert.throws(() => decoder.push(good, () => assert.fail()), ProtocolError);
  }
  assert.throws(
    () =>
      encodePacket({
        kind: Kind.HelloAck,
        requestId: 1n,
        payload: Buffer.alloc(4097),
      }),
    ProtocolError,
  );
  assert.throws(
    () =>
      encodePacket({
        kind: Kind.Hello,
        requestId: 1n,
        payload: Buffer.alloc(7),
      }),
    ProtocolError,
  );
  assert.throws(() => decodeHeader(good.subarray(0, 23)), ProtocolError);
  const highBit = Buffer.from(good);
  highBit[0] |= 128;
  assert.throws(() => decodeHeader(highBit), ProtocolError);
});

test('truncated streams and malformed build reports never interpolate input into errors', () => {
  const packet = encodePacket({
    kind: Kind.Hello,
    requestId: 1n,
    payload: helloPayload(),
  });
  for (let n = 1; n < packet.length; ++n) {
    const decoder = new PacketDecoder();
    decoder.push(packet.subarray(0, n), () => assert.fail());
    assert.throws(() => decoder.finish(), ProtocolError);
  }
  const sentinel = 'sensitive-SENTINEL';
  assert.throws(
    () => decodeBuild(Buffer.from(sentinel)),
    (error) => !error.message.includes(sentinel),
  );
});
