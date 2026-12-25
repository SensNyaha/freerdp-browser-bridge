import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  encodePacket,
  decodeHeader,
  decodeHostPrinterCacheSetup,
  decodeHostPrinterCacheReceipt,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import { HostPrinterClientCache } from '../../packages/node-bridge/dist/host-printer-cache.js';
import { PrinterCacheProtocolOwner } from '../../packages/node-bridge/dist/printer-cache-protocol.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';

const scope = { principal: 'owner', server: 'verified-route' };
function fixture() {
  const policy = resolveHostPrintersPolicy({
    allow: [{ name: 'Office', queue: 'PRIVATE-QUEUE', driver: 'Generic' }],
  });
  const selection = selectHostPrinters(
    {
      target: { host: 'owned.invalid' },
      auth: {},
      redirection: { printers: [{ mode: 'host', name: 'Office' }] },
    },
    policy,
  );
  const cache = new HostPrinterClientCache(scope, policy);
  const create = () =>
    new PrinterCacheProtocolOwner(cache, scope, selection, 77n);
  return { cache, create, selection, owner: create() };
}
const receipt = (kind, requestId, revision, status = 0) => ({
  kind,
  requestId,
  payload: encodeHostPrinterCacheReceipt(status, revision),
});
function ready(owner) {
  const setup = owner.setupPacket();
  const revision = decodeHostPrinterCacheSetup(setup.payload).seed.revision;
  owner.setupWriteJoined(true);
  owner.receive(
    receipt(Kind.PrinterCacheSetupResult, setup.requestId, revision),
  );
  assert.equal(owner.canReceive, true);
  return revision;
}
function clean(owner, sequence, revision) {
  owner.receive(receipt(Kind.PrinterCacheFence, sequence, revision));
  assert.equal(owner.canReceive, false);
  assert.equal(owner.workerExited(0), true);
}

test('printer cache setup waits for both write join and matching result before accepting events', () => {
  for (const replyFirst of [false, true]) {
    const { owner, cache } = fixture();
    assert.throws(() => owner.setupWriteJoined(true));
    const setup = owner.setupPacket(),
      original = Buffer.from(setup.payload);
    assert.throws(() => owner.setupPacket());
    const revision = decodeHostPrinterCacheSetup(setup.payload).seed.revision;
    if (replyFirst) {
      owner.receive(receipt(Kind.PrinterCacheSetupResult, 77n, revision));
      assert.deepEqual(setup.payload, original);
      assert.equal(owner.canReceive, false);
    }
    owner.setupWriteJoined(true);
    assert(setup.payload.every((value) => value === 0));
    if (!replyFirst) {
      assert.equal(owner.canReceive, false);
      owner.receive(receipt(Kind.PrinterCacheSetupResult, 77n, revision));
    }
    assert.equal(owner.canReceive, true);
    clean(owner, 0n, revision);
    cache.dispose();
    original.fill(0);
  }
});

test('printer cache pauses an event arriving before setup write join without consuming it', () => {
  const { owner, cache } = fixture();
  const setup = owner.setupPacket();
  const revision = decodeHostPrinterCacheSetup(setup.payload).seed.revision;
  owner.receive(receipt(Kind.PrinterCacheSetupResult, 77n, revision));
  const event = {
    kind: Kind.PrinterCacheEvent,
    requestId: 1n,
    payload: printerCacheEvent('update'),
  };
  const original = Buffer.from(event.payload);
  assert.throws(() => owner.receive(event), {
    code: 'HOST_PRINTER_CACHE_BUSY',
  });
  assert.deepEqual(event.payload, original);
  owner.setupWriteJoined(true);
  owner.receive(event);
  owner.commitWriteJoined(1n, true);
  clean(owner, 1n, revision + 1n);
  cache.dispose();
  original.fill(0);
});

test('printer cache owner abandoned before setup handoff releases its unborrowed seed', () => {
  const { owner, cache } = fixture();
  assert.equal(owner.workerExited(1), false);
  assert.equal(cache.stats().leased, false);
  cache.reset(scope);
  cache.dispose();
});

test('printer cache protocol carries exact config across separate worker owners after joined commits and fence', () => {
  const { owner, cache, create } = fixture();
  const revision = ready(owner),
    body = printerCacheEvent('update');
  const commit = owner.receive({
    kind: Kind.PrinterCacheEvent,
    requestId: 1n,
    payload: body,
  });
  assert.equal(commit.kind, Kind.PrinterCacheCommit);
  assert.deepEqual(decodeHostPrinterCacheReceipt(commit.payload), {
    status: 0,
    revision: revision + 1n,
  });
  assert(body.every((value) => value === 0));
  owner.commitWriteJoined(1n, true);
  assert(commit.payload.every((value) => value === 0));
  assert.throws(() => owner.commitWriteJoined(1n, true));
  clean(owner, 1n, revision + 1n);
  const next = create(),
    setup = next.setupPacket();
  const seed = decodeHostPrinterCacheSetup(setup.payload).seed;
  assert.deepEqual(seed.queues[0].config, Buffer.from([0, 255, 17, 128]));
  assert.equal(seed.revision, revision + 1n);
  next.setupWriteJoined(true);
  next.receive(receipt(Kind.PrinterCacheSetupResult, 77n, seed.revision));
  clean(next, 0n, seed.revision);
  cache.dispose();
});

test('printer cache protocol bounds outstanding commit loans and busy refusal leaves input untouched', () => {
  const { owner, cache } = fixture();
  const revision = ready(owner),
    commits = [];
  for (let index = 1; index <= 16; index++)
    commits.push(
      owner.receive({
        kind: Kind.PrinterCacheEvent,
        requestId: BigInt(index),
        payload: printerCacheEvent('update'),
      }),
    );
  assert.equal(owner.stats().pendingWrites, 16);
  assert.equal(owner.canReceive, false);
  const packet = {
      kind: Kind.PrinterCacheEvent,
      requestId: 17n,
      payload: printerCacheEvent('update'),
    },
    original = Buffer.from(packet.payload);
  assert.throws(() => owner.receive(packet), {
    code: 'HOST_PRINTER_CACHE_BUSY',
  });
  assert.deepEqual(packet.payload, original);
  assert.equal(owner.stats().failed, false);
  owner.commitWriteJoined(1n, true);
  assert.equal(owner.canReceive, true);
  commits.push(owner.receive(packet));
  for (let index = 2; index <= 17; index++)
    owner.commitWriteJoined(BigInt(index), true);
  assert(commits.every(({ payload }) => payload.every((value) => value === 0)));
  clean(owner, 17n, revision + 17n);
  cache.dispose();
  original.fill(0);
});

test('printer cache refuses policy mutations and drains later events with negative acknowledgements without reuse', () => {
  const { owner, cache, create } = fixture(),
    revision = ready(owner);
  const first = owner.receive({
    kind: Kind.PrinterCacheEvent,
    requestId: 1n,
    payload: printerCacheEvent('add', { driver: 'Foreign' }),
  });
  assert.deepEqual(decodeHostPrinterCacheReceipt(first.payload), {
    status: 1,
    revision,
  });
  const second = owner.receive({
    kind: Kind.PrinterCacheEvent,
    requestId: 2n,
    payload: printerCacheEvent('update'),
  });
  assert.deepEqual(decodeHostPrinterCacheReceipt(second.payload), {
    status: 1,
    revision,
  });
  owner.commitWriteJoined(1n, true);
  owner.commitWriteJoined(2n, true);
  assert.equal(owner.workerExited(0), false);
  assert.throws(create, { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' });
  cache.reset(scope);
  cache.dispose();
});

test('printer cache early exit preserves in-flight setup and commit buffers until each write joins', () => {
  {
    const { owner, cache } = fixture(),
      setup = owner.setupPacket(),
      original = Buffer.from(setup.payload);
    assert.equal(owner.workerExited(1), false);
    assert.deepEqual(setup.payload, original);
    assert.throws(() => cache.reset(scope), {
      code: 'HOST_PRINTER_CACHE_BUSY',
    });
    owner.setupWriteJoined(false);
    assert(setup.payload.every((value) => value === 0));
    cache.reset(scope);
    cache.dispose();
    original.fill(0);
  }
  {
    const { owner, cache } = fixture();
    ready(owner);
    const commit = owner.receive({
        kind: Kind.PrinterCacheEvent,
        requestId: 1n,
        payload: printerCacheEvent('update'),
      }),
      original = Buffer.from(commit.payload);
    assert.equal(owner.workerExited(1), false);
    assert.deepEqual(commit.payload, original);
    owner.commitWriteJoined(1n, false);
    assert(commit.payload.every((value) => value === 0));
    cache.reset(scope);
    cache.dispose();
    original.fill(0);
  }
});

test('printer cache missing/wrong fence failed writes sequence gaps and duplicate setup cannot complete cleanly', () => {
  for (const fault of [
    'no-fence',
    'wrong-fence',
    'failed-fence',
    'write',
    'gap',
    'duplicate',
    'pending-write',
  ]) {
    const { owner, cache, create } = fixture(),
      revision = ready(owner);
    if (fault === 'wrong-fence')
      assert.throws(() =>
        owner.receive(receipt(Kind.PrinterCacheFence, 0n, revision + 1n)),
      );
    if (fault === 'failed-fence')
      assert.throws(() =>
        owner.receive(receipt(Kind.PrinterCacheFence, 0n, revision, 1)),
      );
    if (fault === 'gap')
      assert.throws(() =>
        owner.receive({
          kind: Kind.PrinterCacheEvent,
          requestId: 2n,
          payload: printerCacheEvent('update'),
        }),
      );
    if (fault === 'duplicate')
      assert.throws(() =>
        owner.receive(receipt(Kind.PrinterCacheSetupResult, 77n, revision)),
      );
    if (fault === 'write' || fault === 'pending-write') {
      owner.receive({
        kind: Kind.PrinterCacheEvent,
        requestId: 1n,
        payload: printerCacheEvent('update'),
      });
      if (fault === 'write') owner.commitWriteJoined(1n, false);
      else owner.receive(receipt(Kind.PrinterCacheFence, 1n, revision + 1n));
    }
    assert.equal(owner.workerExited(0), false, fault);
    if (fault === 'pending-write') owner.commitWriteJoined(1n, true);
    assert.throws(create, { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' });
    cache.reset(scope);
    cache.dispose();
  }
});

test('printer cache unavailable setup is joined and taints continuity without enabling the worker path', () => {
  for (const replyFirst of [false, true]) {
    const { owner, cache } = fixture(),
      setup = owner.setupPacket();
    if (!replyFirst) owner.setupWriteJoined(true);
    owner.receive(receipt(Kind.PrinterCacheSetupResult, 77n, 0n, 1));
    if (replyFirst) owner.setupWriteJoined(true);
    assert.equal(owner.canReceive, false);
    assert.equal(owner.workerExited(0), false);
    assert(setup.payload.every((value) => value === 0));
    cache.reset(scope);
    cache.dispose();
  }
});

test('printer cache private header limits reject oversize bodies and zero event correlations before allocation', () => {
  const { owner, cache } = fixture(),
    setup = owner.setupPacket();
  const frame = encodePacket(setup);
  assert.equal(
    decodeHeader(frame.subarray(0, 24)).kind,
    Kind.PrinterCacheSetup,
  );
  for (const [kind, maximum, minimum] of [
    [Kind.PrinterCacheEvent, 34844, 12],
    [Kind.PrinterCacheSetup, 545040, 84],
  ]) {
    for (const length of [minimum - 1, maximum + 1]) {
      const header = Buffer.from(frame.subarray(0, 24));
      header.writeUInt16BE(kind, 6);
      header.writeUInt32BE(length, 20);
      assert.throws(() => decodeHeader(header));
    }
    const header = Buffer.from(frame.subarray(0, 24));
    header.writeUInt16BE(kind, 6);
    header.writeUInt32BE(minimum, 20);
    header.writeBigUInt64BE(0n, 12);
    assert.throws(() => decodeHeader(header));
  }
  owner.setupWriteJoined(false);
  owner.workerExited(1);
  cache.reset(scope);
  cache.dispose();
  frame.fill(0);
});
