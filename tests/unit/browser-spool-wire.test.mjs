import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  ProtocolError,
  encodePacket,
  decodePrinterJobReady,
  decodeBuild,
  encodeFileRecord,
  decodeFileRecord,
} from '../../packages/protocol/dist/index.js';

test('spool completion is a bounded unsolicited notice and preparation requires correlation', () => {
  const payload = Buffer.from(
    '000100000000000100000000000000110000000000000004',
    'hex',
  );
  assert.deepEqual(decodePrinterJobReady(payload), {
    sequence: 1,
    nativeId: 17n,
    size: 4,
  });
  const ready = { kind: Kind.PrinterJobReady, requestId: 0n, payload };
  const prepare = {
    kind: Kind.PrinterSpoolPrepare,
    requestId: 1n,
    payload: Buffer.alloc(8),
  };
  assert.equal(encodePacket(ready).readUInt16BE(6), 65);
  assert.equal(encodePacket(prepare).readUInt16BE(6), 64);
  for (const record of [ready, prepare]) {
    assert.throws(
      () => encodePacket({ ...record, requestId: 1n - record.requestId }),
      ProtocolError,
    );
    assert.throws(
      () => encodePacket({ ...record, payload: record.payload.subarray(1) }),
      ProtocolError,
    );
    assert.throws(
      () =>
        encodePacket({
          ...record,
          payload: Buffer.concat([record.payload, Buffer.of(0)]),
        }),
      ProtocolError,
    );
  }
  for (const [at, value] of [
    [1, 2],
    [3, 1],
    [7, 0],
    [7, 65],
    [15, 0],
    [16, 1],
  ]) {
    const bad = Buffer.from(payload);
    bad[at] = value;
    assert.throws(() => decodePrinterJobReady(bad), ProtocolError);
  }
  assert.throws(
    () => decodePrinterJobReady(payload.subarray(1)),
    ProtocolError,
  );
});
test('spool extension requires file access, cache control and verified peer', () => {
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
  const mask = 65536 | 32768 | 16384 | 1024;
  assert.equal(report(mask).capabilities.browserSpool, true);
  assert.equal(report(mask ^ 65536).capabilities.browserSpool, undefined);
  for (const bit of [32768, 16384, 1024, 131072])
    assert.throws(() => report(mask ^ bit), ProtocolError);
});
test('open-spool has a distinct file operation and reuses bounded reads', () => {
  const request = {
    operation: 'open-spool',
    status: 'ok',
    flags: 0,
    id: 17n,
    argument: 0n,
    value: 0n,
    data: Buffer.alloc(0),
  };
  const encoded = encodeFileRecord(request, false);
  assert.equal(encoded.readUInt16BE(2), 13);
  assert.deepEqual(decodeFileRecord(encoded, false), request);
  assert.throws(() => encodeFileRecord({ ...request, id: 0n }, false));
  assert.throws(() => encodeFileRecord({ ...request, value: 4n }, false));
  const result = { ...request, value: 4n };
  assert.deepEqual(
    decodeFileRecord(encodeFileRecord(result, true), true),
    result,
  );
});
