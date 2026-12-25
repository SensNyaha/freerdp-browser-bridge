import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as wire from '../../packages/protocol/dist/index.js';

const selection = () => ({
  printers: [
    {
      name: 'Office',
      queue: 'Owned Q',
      driver: 'Generic',
      origin: 'bridge-host',
      isDefault: true,
    },
  ],
  maxActiveJobs: 2,
  maxJobBytes: 65536,
  maxTotalBytes: 4294967296,
});
const encode = (value) => wire.encodeHostPrinterSelection(value);
const decode = (bytes) => wire.decodeHostPrinterSelection(bytes);
const golden = Buffer.from(
  (
    await readFile(
      new URL('../fixtures/host-printer-selection-v1.hex', import.meta.url),
      'utf8',
    )
  ).trim(),
  'hex',
);
const resourceSnapshot = () => ({
  sequence: 2n,
  activeJobs: 1,
  uncertainJobs: 1,
  backendRetained: 2,
  backendUncertain: 1,
  chargedBytes: 123456,
  helperPid: 4242,
  resourceError: 0,
  helperWorkingSetBytes: 65536,
  helperCpuMicros: 123456,
  supported: true,
  sampleValid: true,
  started: true,
  retired: false,
  joined: false,
  forced: false,
});
const resourceGolden = Buffer.from(
  (
    await readFile(
      new URL('../fixtures/host-printer-resource-v1.hex', import.meta.url),
      'utf8',
    )
  ).trim(),
  'hex',
);

test('host printer wire shares the native golden vector and retains 64-bit quota fields', () => {
  assert.deepEqual(encode(selection()), golden);
  const input = Buffer.from(golden);
  const actual = decode(input);
  input.fill(0);
  assert.deepEqual(actual, selection());
});

test('host printer resource wire shares the native vector and bounds private resource fields', () => {
  assert.deepEqual(
    wire.encodeHostPrinterResourceSnapshot(resourceSnapshot()),
    resourceGolden,
  );
  const input = Buffer.from(resourceGolden);
  const actual = wire.decodeHostPrinterResourceSnapshot(input);
  input.fill(0);
  assert.deepEqual(actual, resourceSnapshot());
  for (let size = 0; size < resourceGolden.length; size++)
    assert.throws(
      () =>
        wire.decodeHostPrinterResourceSnapshot(
          resourceGolden.subarray(0, size),
        ),
      wire.ProtocolError,
    );
  assert.throws(
    () =>
      wire.decodeHostPrinterResourceSnapshot(
        Buffer.concat([resourceGolden, Buffer.of(0)]),
      ),
    wire.ProtocolError,
  );
  for (const [offset, value] of [
    [48, 0x40],
    [50, 1],
  ]) {
    const invalid = Buffer.from(resourceGolden);
    invalid[offset] = value;
    assert.throws(
      () => wire.decodeHostPrinterResourceSnapshot(invalid),
      wire.ProtocolError,
    );
  }
  for (const mutate of [
    (value) => {
      value.sequence = 0n;
    },
    (value) => {
      value.supported = false;
    },
    (value) => {
      value.sampleValid = false;
    },
    (value) => {
      value.resourceError = 1;
    },
    (value) => {
      value.helperWorkingSetBytes = Number.MAX_SAFE_INTEGER + 1;
    },
    (value) => {
      value.chargedBytes = 4294967297;
    },
    (value) => {
      value.uncertainJobs = 2;
    },
    (value) => {
      value.backendUncertain = 3;
    },
    (value) => {
      value.extra = true;
    },
  ]) {
    const invalid = resourceSnapshot();
    mutate(invalid);
    assert.throws(
      () => wire.encodeHostPrinterResourceSnapshot(invalid),
      wire.ProtocolError,
    );
  }
  assert.deepEqual(
    wire.decodeHostPrinterResourceSnapshot(
      wire.encodeHostPrinterResourceSnapshot({
        ...resourceSnapshot(),
        sampleValid: false,
        resourceError: 5,
      }),
    ),
    { ...resourceSnapshot(), sampleValid: false, resourceError: 5 },
  );
});

test('host printer cache preparation payload is a bounded schema-one wait', () => {
  for (const timeout of [100, 1000, 10000])
    assert.equal(
      wire.encodeHostPrinterCachePrepare(timeout).toString('hex'),
      '00010000' + timeout.toString(16).padStart(8, '0'),
    );
  for (const timeout of [0, 99, 10001, 1.5, '1000'])
    assert.throws(() => wire.encodeHostPrinterCachePrepare(timeout));
});

test('host printer wire refuses all truncations, trailing bytes and oversized frames', () => {
  for (let size = 0; size < golden.length; size++)
    assert.throws(() => decode(golden.subarray(0, size)), wire.ProtocolError);
  assert.throws(
    () => decode(Buffer.concat([golden, Buffer.of(0)])),
    wire.ProtocolError,
  );
  assert.throws(() => decode(Buffer.alloc(16385)), wire.ProtocolError);
});

test('host printer wire rejects header limits, reserved bits and malformed metadata before exposure', () => {
  for (const [offset, value] of [
    [1, 2],
    [3, 0],
    [3, 17],
    [5, 0],
    [5, 17],
    [7, 1],
    [8, 1],
    [16, 1],
    [25, 0],
    [24, 1],
    [27, 0],
    [26, 1],
    [29, 0],
    [28, 1],
    [30, 1],
    [31, 2],
    [32, 0],
    [32, 255],
  ]) {
    const input = Buffer.from(golden);
    input[offset] = value;
    assert.throws(() => decode(input), wire.ProtocolError);
  }
  const inconsistent = Buffer.from(golden);
  inconsistent.writeBigUInt64BE(65535n, 16);
  assert.throws(() => decode(inconsistent), wire.ProtocolError);
});

test('host printer wire preserves bounded Unicode metadata and refuses invalid Unicode/control/backend strings', () => {
  const value = selection();
  value.printers[0].queue = 'Owned 日本語😀';
  assert.deepEqual(decode(encode(value)), value);
  for (const [field, text] of [
    ['queue', ''],
    ['queue', ' '],
    ['queue', '\u00a0'],
    ['queue', 'bad\ud800'],
    ['queue', 'bad\u0085'],
    ['queue', '😀'.repeat(64)],
    ['driver', 'driver:foreign'],
    ['driver', 'bad\u0000'],
    ['driver', '\u3000'],
  ]) {
    const value = selection();
    value.printers[0][field] = text;
    assert.throws(() => encode(value), wire.ProtocolError);
  }
});

test('host printer wire admits exact limits and rejects duplicate aliases/defaults and untrusted shape', () => {
  const value = selection();
  value.maxActiveJobs = 16;
  value.maxJobBytes = 1073741824;
  value.printers = Array.from({ length: 16 }, (_, n) => ({
    name: 'N'.repeat(62) + String(n).padStart(2, '0'),
    queue: 'q'.repeat(255),
    driver: 'd'.repeat(255),
    origin: 'bridge-host',
    isDefault: n === 0,
  }));
  assert.deepEqual(decode(encode(value)), value);
  for (const mutate of [
    (v) => {
      v.printers = [];
    },
    (v) => {
      v.printers.push({ ...v.printers[0] });
    },
    (v) => {
      v.printers[1].name = v.printers[0].name.toLowerCase();
    },
    (v) => {
      v.printers[1].isDefault = true;
    },
    (v) => {
      v.printers[0].origin = 'browser-virtual';
    },
    (v) => {
      v.printers[0].backend = 'external';
    },
    (v) => {
      v.extra = true;
    },
  ]) {
    const bad = structuredClone(value);
    mutate(bad);
    assert.throws(() => encode(bad), wire.ProtocolError);
  }
  const excessive = { ...selection(), printers: new Array(17) };
  Object.defineProperty(excessive.printers, 0, {
    get() {
      throw new Error('MUST_NOT_READ');
    },
  });
  assert.throws(() => encode(excessive), wire.ProtocolError);
});

test('host printer decoder rejects malicious raw UTF-8 and backend strings independently of encoding', () => {
  for (const [at, data] of [
    [38, [0xed, 0xa0, 0x80]],
    [38, [0xc0, 0xaf]],
    [38, [0xc2, 0x85]],
    [38, [0xf4, 0x90, 0x80, 0x80]],
    [45, [0x3a]],
    [32, [0x20]],
    [37, [0x20]],
  ]) {
    const input = Buffer.from(golden);
    Buffer.from(data).copy(input, at);
    assert.throws(() => decode(input), wire.ProtocolError);
  }
  for (const data of [
    Buffer.alloc(7, 0x20),
    Buffer.from([0xc2, 0xa0, 0xc2, 0xa0, 0xc2, 0xa0, 0x20]),
  ]) {
    const input = Buffer.from(golden);
    data.copy(input, 38);
    assert.throws(() => decode(input), wire.ProtocolError);
  }
  const valid = Buffer.from(golden);
  Buffer.from('😀abc').copy(valid, 38);
  assert.equal(decode(valid).printers[0].queue, '😀abc');
});
