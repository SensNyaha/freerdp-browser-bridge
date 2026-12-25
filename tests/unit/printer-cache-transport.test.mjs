import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  decodeHostPrinterCacheSetup,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import { HostPrinterClientCache } from '../../packages/node-bridge/dist/host-printer-cache.js';
import { PrinterCacheProtocolOwner } from '../../packages/node-bridge/dist/printer-cache-protocol.js';
import { PrinterCacheTransport } from '../../packages/node-bridge/dist/printer-cache-transport.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';
const scope = { principal: 'owned-client', server: 'verified-route' };
const unavailable = { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' };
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
  return {
    cache,
    owner: new PrinterCacheProtocolOwner(cache, scope, selection, 1n),
  };
}
const reply = (kind, id, revision, status = 0) => ({
  kind,
  requestId: id,
  payload: encodeHostPrinterCacheReceipt(status, revision),
});
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
test('cache transport / owned IO: abort cannot wipe a setup loan before the writer joins or initiate a later read', async () => {
  const { cache, owner } = fixture(),
    write = deferred();
  let loan;
  const transport = new PrinterCacheTransport(owner, {
    write: async (packet) => {
      loan = packet.payload;
      await write.promise;
    },
    read: async () => assert.fail('aborted setup cannot read'),
  });
  const start = transport.start();
  const original = Buffer.from(loan);
  transport.abort();
  assert.deepEqual(loan, original);
  assert.throws(() => transport.exited(1), { code: 'HOST_PRINTER_CACHE_BUSY' });
  assert.throws(() => cache.reset(scope), { code: 'HOST_PRINTER_CACHE_BUSY' });
  write.resolve();
  await assert.rejects(start, unavailable);
  assert(loan.every((v) => v === 0));
  assert.equal(transport.exited(1), false);
  cache.reset(scope);
  cache.dispose();
  original.fill(0);
});
test('cache transport / owned IO: commit buffers and one consumer remain owned through cancellation and write join', async () => {
  const { cache, owner } = fixture(),
    entered = deferred(),
    write = deferred();
  let revision, loan;
  const body = printerCacheEvent('update');
  let read = 0;
  const transport = new PrinterCacheTransport(owner, {
    write: async (packet) => {
      if (packet.kind === Kind.PrinterCacheSetup) {
        revision = decodeHostPrinterCacheSetup(packet.payload).seed.revision;
        return;
      }
      loan = packet.payload;
      entered.resolve();
      await write.promise;
    },
    read: async () =>
      read++ === 0
        ? reply(Kind.PrinterCacheSetupResult, 1n, revision)
        : { kind: Kind.PrinterCacheEvent, requestId: 1n, payload: body },
  });
  await transport.start();
  const pending = transport.next();
  await entered.promise;
  const original = Buffer.from(loan);
  assert(body.every((v) => v === 0));
  await assert.rejects(transport.next(), { code: 'HOST_PRINTER_CACHE_BUSY' });
  transport.abort();
  assert.deepEqual(loan, original);
  assert.throws(() => transport.exited(1), { code: 'HOST_PRINTER_CACHE_BUSY' });
  write.resolve();
  await assert.rejects(pending, unavailable);
  assert(loan.every((v) => v === 0));
  assert.equal(transport.exited(1), false);
  cache.reset(scope);
  cache.dispose();
  original.fill(0);
});
test('cache transport / owned IO: failed writes and EOF taint the client with content-free errors', async () => {
  for (const failure of [
    'setup-write',
    'setup-read',
    'commit-write',
    'event-read',
  ]) {
    const { cache, owner } = fixture();
    let revision,
      loan,
      reads = 0;
    const transport = new PrinterCacheTransport(owner, {
      write: async (packet) => {
        loan = packet.payload;
        if (packet.kind === Kind.PrinterCacheSetup) {
          revision = decodeHostPrinterCacheSetup(packet.payload).seed.revision;
          if (failure === 'setup-write') throw new Error('PRIVATE-PAYLOAD');
        } else if (failure === 'commit-write')
          throw new Error('PRIVATE-PAYLOAD');
      },
      read: async () => {
        if (failure === 'setup-read' || (reads > 0 && failure === 'event-read'))
          throw new Error('PRIVATE-PAYLOAD');
        return reads++ === 0
          ? reply(Kind.PrinterCacheSetupResult, 1n, revision)
          : {
              kind: Kind.PrinterCacheEvent,
              requestId: 1n,
              payload: printerCacheEvent('update'),
            };
      },
    });
    const operation = async () => {
      await transport.start();
      await transport.next();
    };
    await assert.rejects(
      operation(),
      (error) =>
        error.code === 'HOST_PRINTER_CACHE_UNAVAILABLE' &&
        !String(error).includes('PRIVATE') &&
        error.cause === undefined,
    );
    assert(loan.every((v) => v === 0));
    assert.equal(transport.exited(1), false);
    assert.equal(cache.stats().unavailable, true);
    cache.reset(scope);
    cache.dispose();
  }
});
test('cache transport / owned IO: late records after abort cannot escape their cancelled reader and are wiped', async () => {
  for (const packet of [
    { kind: Kind.HeartbeatAck, requestId: 8n, payload: Buffer.alloc(0) },
    {
      kind: Kind.PrinterCacheEvent,
      requestId: 1n,
      payload: printerCacheEvent('update'),
    },
  ]) {
    const { cache, owner } = fixture(),
      wait = deferred();
    let revision,
      reads = 0;
    const transport = new PrinterCacheTransport(owner, {
      write: async (packet) => {
        revision = decodeHostPrinterCacheSetup(packet.payload).seed.revision;
      },
      read: async () =>
        reads++ === 0
          ? reply(Kind.PrinterCacheSetupResult, 1n, revision)
          : wait.promise,
    });
    await transport.start();
    const pending = transport.next();
    transport.abort();
    wait.resolve(packet);
    await assert.rejects(pending, unavailable);
    assert(packet.payload.every((value) => value === 0));
    assert.equal(transport.exited(1), false);
    cache.reset(scope);
    cache.dispose();
  }
});
test('cache transport / owned IO: a clean fence and joined process permit reuse; ordinary control retains dispatcher ownership', async () => {
  const { cache, owner } = fixture();
  let revision,
    reads = 0;
  const transport = new PrinterCacheTransport(owner, {
    write: async (packet) => {
      revision = decodeHostPrinterCacheSetup(packet.payload).seed.revision;
    },
    read: async () =>
      [
        reply(Kind.PrinterCacheSetupResult, 1n, revision),
        { kind: Kind.HeartbeatAck, requestId: 8n, payload: Buffer.alloc(0) },
        reply(Kind.PrinterCacheFence, 0n, revision),
      ][reads++],
  });
  await transport.start();
  assert.equal((await transport.next()).kind, Kind.HeartbeatAck);
  assert.equal(await transport.next(), undefined);
  assert.equal(transport.exited(0), true);
  transport.abort();
  assert.equal(transport.exited(0), true);
  cache.dispose();
});
