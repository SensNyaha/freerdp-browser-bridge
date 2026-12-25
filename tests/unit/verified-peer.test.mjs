import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  Kind,
  PacketDecoder,
  ProtocolError,
  decodeHeader,
  decodeVerifiedRdpPeer,
  encodeVerifiedRdpPeer,
  encodePacket,
} from '../../packages/protocol/dist/index.js';

const vector = Buffer.from(
  readFileSync(
    new URL('../fixtures/verified-peer-v1.hex', import.meta.url),
    'utf8',
  ).trim(),
  'hex',
);
const expected = {
  port: 3389,
  fingerprint:
    'sha256:000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
  untrusted: true,
  hostnameMismatch: true,
};
test('verified peer: independent fixed native/TypeScript vector, owned scalar snapshot and fragmented header', () => {
  assert.equal(vector.length, 64);
  assert.deepEqual(decodeHeader(vector.subarray(0, 24)), {
    kind: 57,
    requestId: 0n,
    length: 40,
  });
  const body = Buffer.from(vector.subarray(24));
  const peer = decodeVerifiedRdpPeer(body);
  body.fill(0);
  assert.deepEqual(peer, expected);
  assert.ok(Object.isFrozen(peer));
  assert.deepEqual(encodeVerifiedRdpPeer(expected), vector.subarray(24));
  assert.deepEqual(
    encodePacket({
      kind: Kind.VerifiedPeer,
      requestId: 0n,
      payload: encodeVerifiedRdpPeer(peer),
    }),
    vector,
  );
  const decoder = new PacketDecoder(),
    packets = [];
  for (const byte of vector)
    decoder.push(Buffer.of(byte), (packet) => packets.push(packet));
  assert.equal(packets.length, 1);
  assert.deepEqual(decodeVerifiedRdpPeer(packets[0].payload), expected);
  for (const port of [1, 65535])
    for (const flags of [0, 1, 2, 3]) {
      const value = {
        ...expected,
        port,
        untrusted: Boolean(flags & 1),
        hostnameMismatch: Boolean(flags & 2),
      };
      assert.deepEqual(
        decodeVerifiedRdpPeer(encodeVerifiedRdpPeer(value)),
        value,
      );
    }
});
test('verified peer: fixed layout, port, flags, types and unsupported header claims fail without payload allocation', () => {
  const body = vector.subarray(24);
  for (let length = 0; length < 40; length++)
    assert.throws(
      () => decodeVerifiedRdpPeer(body.subarray(0, length)),
      ProtocolError,
    );
  for (const input of [
    null,
    {},
    new Uint8Array(40),
    Buffer.alloc(41),
    Buffer.alloc(400),
  ])
    assert.throws(() => decodeVerifiedRdpPeer(input), ProtocolError);
  for (const offset of [0, 1, 2, 3, 6, 7]) {
    const bad = Buffer.from(body);
    bad[offset] ^= 128;
    assert.throws(() => decodeVerifiedRdpPeer(bad), ProtocolError);
  }
  const zeroPort = Buffer.from(body);
  zeroPort.fill(0, 4, 6);
  assert.throws(() => decodeVerifiedRdpPeer(zeroPort), ProtocolError);
  for (const patch of [
    { port: 0 },
    { port: 65536 },
    { port: 1.5 },
    { port: '3389' },
    { port: 1n },
    { fingerprint: 'PRIVATE-PEER' },
    { fingerprint: expected.fingerprint.toUpperCase() },
    { untrusted: 1 },
    { hostnameMismatch: 'false' },
    { extra: true },
  ])
    assert.throws(
      () => encodeVerifiedRdpPeer({ ...expected, ...patch }),
      ProtocolError,
    );
  let accessed = false;
  const getter = { ...expected };
  Object.defineProperty(getter, 'port', {
    get() {
      accessed = true;
      throw new Error('PRIVATE-PEER');
    },
  });
  assert.throws(() => encodeVerifiedRdpPeer(getter), ProtocolError);
  assert.equal(accessed, false);
  assert.throws(
    () => encodeVerifiedRdpPeer(Object.create(expected)),
    ProtocolError,
  );
  assert.throws(() => encodeVerifiedRdpPeer({ port: 3389 }), ProtocolError);
  for (const offset of [19, 23]) {
    const header = Buffer.from(vector.subarray(0, 24));
    header[offset] = 255;
    const decoder = new PacketDecoder();
    assert.throws(
      () => decoder.push(header, () => assert.fail()),
      ProtocolError,
    );
  }
});
