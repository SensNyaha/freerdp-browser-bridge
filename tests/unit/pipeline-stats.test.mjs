import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  encodePacket,
  decodePipelineStats,
  ProtocolError,
} from '../../packages/protocol/dist/index.js';
test('pipeline counters have a fixed bounded payload and safe numeric timing values', () => {
  const p = Buffer.alloc(96);
  [100, 90, 15, 20000, 30000, 35000, 64, 5000, 12, 18000, 26000, 28000].forEach(
    (v, i) => p.writeBigUInt64BE(BigInt(v), i * 8),
  );
  assert.deepEqual(decodePipelineStats(p), {
    rdpChecks: 100,
    paints: 90,
    encodedFrames: 15,
    encodeMeanUs: 20000,
    encodeP95Us: 30000,
    encodeMaxUs: 35000,
    maxReadBatch: 64,
    maxReadBatchUs: 5000,
    paintToSendFrames: 12,
    paintToSendMeanUs: 18000,
    paintToSendP95Us: 26000,
    paintToSendMaxUs: 28000,
  });
  assert.equal(
    encodePacket({ kind: Kind.PipelineStatsAck, requestId: 1n, payload: p })
      .length,
    120,
  );
  assert.throws(
    () =>
      encodePacket({
        kind: Kind.PipelineStatsAck,
        requestId: 1n,
        payload: Buffer.alloc(97),
      }),
    ProtocolError,
  );
  assert.throws(() => decodePipelineStats(p.subarray(0, 95)), ProtocolError);
  const unsafe = Buffer.from(p);
  unsafe.writeBigUInt64BE(2n ** 63n);
  assert.throws(() => decodePipelineStats(unsafe), ProtocolError);
  const inconsistentEncode = Buffer.from(p);
  inconsistentEncode.writeBigUInt64BE(50000n, 24);
  assert.throws(() => decodePipelineStats(inconsistentEncode), ProtocolError);
  for (const mutate of [
    (value) => value.writeBigUInt64BE(16n, 64),
    (value) => value.writeBigUInt64BE(29000n, 72),
    (value) => value.writeBigUInt64BE(29000n, 80),
  ]) {
    const invalid = Buffer.from(p);
    mutate(invalid);
    assert.throws(() => decodePipelineStats(invalid), ProtocolError);
  }
  const empty = Buffer.alloc(96);
  empty.writeBigUInt64BE(100n);
  empty.writeBigUInt64BE(1000n);
  empty.writeBigUInt64BE(1n, 80);
  assert.throws(() => decodePipelineStats(empty), ProtocolError);
});
