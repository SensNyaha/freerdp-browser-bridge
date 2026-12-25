import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Kind,
  HOST_PRINTER_CACHE_MAX_EVENT,
  decodeHostPrinterCacheSetup,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import {
  WorkerPrinterCacheIo,
  ownedPrinterCacheIo,
} from '../../packages/node-bridge/dist/printer-cache-io.js';
import { HostPrinterClientRegistry } from '../../packages/node-bridge/dist/host-printer-clients.js';
import { WorkerPeerScope } from '../../packages/node-bridge/dist/worker-peer-scope.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { eventually } from '../fixtures/session-worker.mjs';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';
const unavailable = { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' },
  busy = { code: 'HOST_PRINTER_CACHE_BUSY' };
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
function fixture(patch = {}) {
  const actor = {},
    scope = new WorkerPeerScope(actor);
  scope.configure({
    target: { host: 'owned.invalid' },
    auth: { username: 'synthetic' },
  });
  scope.accept({
    port: 3389,
    fingerprint: 'sha256:' + '12'.repeat(32),
    untrusted: false,
    hostnameMismatch: false,
  });
  const options = {
    allow: [{ name: 'Office', queue: 'PRIVATE-QUEUE', driver: 'Generic' }],
  };
  const registry = new HostPrinterClientRegistry(options);
  const client = registry.create('owner', actor);
  const selection = selectHostPrinters(
    {
      target: { host: 'owned.invalid' },
      auth: {},
      redirection: { printers: [{ mode: 'host', name: 'Office' }] },
    },
    resolveHostPrintersPolicy(options),
  );
  let failed = 0,
    revision,
    committed = 0;
  const received = [],
    writes = [];
  const channel = new WorkerPrinterCacheIo(actor, {
    setupId: () => 17n,
    timeoutMs: () => 1000,
    fail: () => {
      failed++;
    },
    write: async (packet) => {
      writes.push(packet.payload);
      if (packet.kind === Kind.PrinterCacheSetup) {
        revision = decodeHostPrinterCacheSetup(packet.payload).seed.revision;
        const reply = {
          kind: Kind.PrinterCacheSetupResult,
          requestId: packet.requestId,
          payload: encodeHostPrinterCacheReceipt(0, revision),
        };
        received.push(reply.payload);
        channel.receive(reply);
      } else {
        committed++;
        revision++;
      }
    },
    ...patch,
  });
  return {
    actor,
    scope,
    registry,
    client,
    selection,
    channel,
    writes,
    received,
    get failed() {
      return failed;
    },
    get revision() {
      return revision;
    },
    get committed() {
      return committed;
    },
    attach() {
      return registry.attach(client, 'owner', actor, selection);
    },
    fence(sequence = BigInt(committed)) {
      channel.receive({
        kind: Kind.PrinterCacheFence,
        requestId: sequence,
        payload: encodeHostPrinterCacheReceipt(0, revision),
      });
    },
    async dispose() {
      channel.cancel();
      await channel.retire(-1);
      registry.dispose();
    },
  };
}
test('bound cache / simulated dispatcher: owned chunks, ordinary control isolation, idle pulls, clean exit and exact worker identity', async () => {
  const f = fixture({ timeoutMs: () => 15 });
  const session = f.attach();
  try {
    assert.equal(ownedPrinterCacheIo(f.actor), f.channel);
    assert.equal(ownedPrinterCacheIo(Object.create(f.actor)), undefined);
    assert.throws(() => new WorkerPrinterCacheIo(f.actor, {}));
    assert.equal(
      f.channel.receive({
        kind: Kind.HeartbeatAck,
        requestId: 88n,
        payload: Buffer.alloc(0),
      }),
      false,
    );
    await session.ready;
    assert(f.received.every((b) => b.every((v) => v === 0)));
    assert(f.writes.every((b) => b.every((v) => v === 0)));
    const bytes = printerCacheEvent('update');
    const expected = Buffer.from(bytes);
    f.channel.receive({
      kind: Kind.PrinterCacheEvent,
      requestId: 1n,
      payload: bytes,
    });
    assert(bytes.every((v) => v === 0));
    await eventually(() => f.committed === 1);
    assert.equal(f.registry.inspect(f.client, 'owner').bytes, 4);
    // Ordinary steady-state waiting for a print event has no RPC idle deadline.
    await delay(40);
    assert.equal(f.failed, 0);
    f.fence();
    await f.channel.retire(0);
    assert.equal(await session.settled, true);
    assert.equal(f.registry.inspect(f.client, 'owner').active, false);
    assert.equal(f.channel.stats().joined, true);
    assert(expected.some((v) => v !== 0));
    expected.fill(0);
  } finally {
    await f.dispose();
  }
});
test('bound cache / graceful drain waits for the final cache fence before reporting drained', async () => {
  const f = fixture();
  const session = f.attach();
  try {
    await session.ready;
    let drained = false;
    const completion = f.channel.drain().then(() => {
      drained = true;
    });
    await delay(5);
    assert.equal(drained, false);
    f.fence();
    await completion;
    assert.equal(drained, true);
    await f.channel.retire(0);
    assert.equal(await session.settled, true);
  } finally {
    await f.dispose();
  }
});
test('bound cache / failed drain rejects and retains the lease until worker retirement joins', async () => {
  const f = fixture();
  const session = f.attach();
  try {
    await session.ready;
    const completion = f.channel.drain();
    f.channel.cancel();
    await assert.rejects(completion, unavailable);
    assert.equal(f.registry.inspect(f.client, 'owner').active, true);
    await f.channel.retire(-1);
    assert.equal(await session.settled, false);
    assert.equal(f.registry.inspect(f.client, 'owner').active, false);
    assert.equal(f.registry.inspect(f.client, 'owner').unavailable, true);
  } finally {
    await f.dispose();
  }
});
test('bound cache / held raw writer: write deadline and process close cannot wipe or free the seed before borrow join', async () => {
  const held = deferred(),
    entered = deferred();
  let loan;
  const f = fixture({
    timeoutMs: () => 15,
    write: async (packet) => {
      loan = packet.payload;
      entered.resolve();
      await held.promise;
    },
  });
  const session = f.attach();
  let retired = false;
  try {
    await entered.promise;
    const original = Buffer.from(loan);
    await assert.rejects(session.ready, unavailable);
    const retirement = f.channel.retire(-1).then(() => {
      retired = true;
    });
    await delay(10);
    assert.equal(retired, false);
    assert.deepEqual(loan, original);
    assert.throws(() => f.registry.reset(f.client, 'owner'), busy);
    assert.equal(f.registry.inspect(f.client, 'owner').active, true);
    held.resolve();
    await retirement;
    assert(loan.every((v) => v === 0));
    assert.equal(await session.settled, false);
    f.registry.reset(f.client, 'owner');
    original.fill(0);
  } finally {
    held.resolve();
    await f.dispose();
  }
});
test('bound cache / uncertain carrier: failed cleanup retains the active reservation even after a synthetic writer returns', async () => {
  const f = fixture();
  const session = f.attach();
  try {
    assert.equal(f.channel.stats().ready, false);
    await session.ready;
    assert.equal(f.channel.stats().ready, true);
    f.channel.unjoined();
    await assert.rejects(session.settled, unavailable);
    assert.equal(f.registry.inspect(f.client, 'owner').active, true);
    assert.throws(() => f.registry.close(f.client, 'owner'), busy);
  } finally {
    await f.dispose();
  }
});
test('bound cache / setup deadline: abort joins the pending pull and child retirement taints continuity', async () => {
  const f = fixture({ timeoutMs: () => 15, write: async () => {} });
  const session = f.attach();
  try {
    await assert.rejects(session.ready, unavailable);
    assert.equal(f.failed, 1);
    assert.equal(f.registry.inspect(f.client, 'owner').active, true);
    await f.channel.retire(-1);
    assert.equal(await session.settled, false);
  } finally {
    await f.dispose();
  }
});
test('bound cache / queue admission: seventeenth queued event and malformed classes refuse before retaining an extra body', async () => {
  for (const mode of ['overflow', 'oversize', 'receipt']) {
    const held = deferred(),
      entered = deferred();
    const f = fixture({
      write: async () => {
        entered.resolve();
        await held.promise;
      },
    });
    const session = f.attach();
    try {
      await entered.promise;
      if (mode === 'overflow') {
        for (let n = 1; n <= 16; n++)
          f.channel.receive({
            kind: Kind.PrinterCacheEvent,
            requestId: BigInt(n),
            payload: printerCacheEvent('update'),
          });
        assert.equal(f.channel.stats().queuedRecords, 16);
      }
      const bytes =
        mode === 'oversize'
          ? Buffer.alloc(HOST_PRINTER_CACHE_MAX_EVENT + 1, 1)
          : mode === 'receipt'
            ? Buffer.alloc(17, 1)
            : printerCacheEvent('update');
      assert.throws(
        () =>
          f.channel.receive({
            kind:
              mode === 'receipt'
                ? Kind.PrinterCacheSetupResult
                : Kind.PrinterCacheEvent,
            requestId: 17n,
            payload: bytes,
          }),
        unavailable,
      );
      assert(bytes.every((v) => v === 0));
      assert.equal(f.channel.stats().queuedRecords, 0);
      assert.equal(f.channel.stats().queuedBytes, 0);
      held.resolve();
      await assert.rejects(session.ready, unavailable);
      await f.channel.retire(-1);
      assert.equal(await session.settled, false);
    } finally {
      held.resolve();
      await f.dispose();
    }
  }
});
test('bound cache / lifecycle refusal: missing or failed fence, nonzero exit and pre-write abort cannot authorize reuse', async () => {
  for (const mode of ['missing', 'bad-fence', 'nonzero', 'early-abort']) {
    const f = fixture();
    const session = f.attach();
    try {
      if (mode === 'early-abort') session.abort();
      else {
        await session.ready;
        if (mode === 'nonzero') f.fence();
        if (mode === 'bad-fence')
          f.channel.receive({
            kind: Kind.PrinterCacheFence,
            requestId: 0n,
            payload: encodeHostPrinterCacheReceipt(1, f.revision),
          });
      }
      await f.channel.retire(mode === 'nonzero' ? 2 : 0);
      assert.equal(await session.settled, false);
      assert.equal(f.registry.inspect(f.client, 'owner').unavailable, true);
      if (mode === 'early-abort') {
        await assert.rejects(session.ready, unavailable);
        assert.equal(f.writes.length, 0);
      }
    } finally {
      await f.dispose();
    }
  }
});
