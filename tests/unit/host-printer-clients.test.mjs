import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Kind,
  decodeHostPrinterCacheSetup,
  decodeHostPrinterCacheReceipt,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import {
  HostPrinterClientRegistry,
  hostPrinterClientLimit,
} from '../../packages/node-bridge/dist/host-printer-clients.js';
import { WorkerPeerScope } from '../../packages/node-bridge/dist/worker-peer-scope.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';
const refused = { code: 'HOST_PRINTER_CACHE_REFUSED' },
  busy = { code: 'HOST_PRINTER_CACHE_BUSY' },
  unavailable = { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' },
  limit = { code: 'HOST_PRINTER_CACHE_LIMIT' };
const options = () => ({
  allow: [{ name: 'Office', queue: 'PRIVATE-QUEUE', driver: 'Generic' }],
});
const configuration = () => ({
  target: { host: 'owned.invalid' },
  auth: { username: 'synthetic' },
});
function worker(config = configuration(), peer = {}) {
  const actor = {},
    scope = new WorkerPeerScope(actor);
  scope.configure(config);
  scope.accept({
    port: config.target.port ?? 3389,
    fingerprint: 'sha256:' + '12'.repeat(32),
    untrusted: false,
    hostnameMismatch: false,
    ...peer,
  });
  return { actor, scope };
}
function selected(policy = resolveHostPrintersPolicy(options())) {
  return selectHostPrinters(
    {
      ...configuration(),
      redirection: { printers: [{ mode: 'host', name: 'Office' }] },
    },
    policy,
  );
}
const reply = (kind, id, revision, status = 0) => ({
  kind,
  requestId: id,
  payload: encodeHostPrinterCacheReceipt(status, revision),
});
function channel() {
  const queue = [],
    setups = [];
  let revision;
  const io = {
    async write(packet) {
      if (packet.kind === Kind.PrinterCacheSetup) {
        const seed = decodeHostPrinterCacheSetup(packet.payload).seed;
        revision = seed.revision;
        setups.push(
          seed.queues.map(({ name, manual, config }) => ({
            name,
            manual,
            config: Buffer.from(config),
          })),
        );
        queue.push(
          reply(Kind.PrinterCacheSetupResult, packet.requestId, revision),
        );
      } else {
        assert.equal(packet.kind, Kind.PrinterCacheCommit);
        const receipt = decodeHostPrinterCacheReceipt(packet.payload, 1);
        assert.equal(receipt.status, 0);
        assert.equal(receipt.revision, revision + 1n);
        revision = receipt.revision;
      }
    },
    async read() {
      assert.ok(
        queue.length,
        'owned fake IO never manufactures an absent packet',
      );
      return queue.shift();
    },
  };
  return {
    io,
    queue,
    setups,
    async finish(transport, sequence = 0n) {
      queue.push(reply(Kind.PrinterCacheFence, sequence, revision));
      await transport.next();
      assert.equal(transport.exited(0), true);
    },
  };
}
const noIo = {
  read: async () => assert.fail('no IO expected'),
  write: async () => assert.fail('no IO expected'),
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('printer clients / registry: reconnect reuses only the principal and verified server scope', () => {
  const registry = new HostPrinterClientRegistry(options());
  const first = worker();
  const sameServer = worker();
  const otherPrincipal = worker();
  const otherServer = worker({
    ...configuration(),
    target: { host: 'another.invalid' },
  });
  const original = registry.forWorker('owner', first.actor);
  assert.equal(registry.forWorker('owner', sameServer.actor), original);
  const differentPrincipal = registry.forWorker(
    'another-owner',
    otherPrincipal.actor,
  );
  const changedServer = registry.forWorker('owner', otherServer.actor);
  assert.notEqual(differentPrincipal, original);
  assert.notEqual(changedServer, original);
  assert.equal(registry.stats().clients, 3);
  registry.close(original, 'owner');
  registry.close(differentPrincipal, 'another-owner');
  registry.close(changedServer, 'owner');
  registry.dispose();
});

test('printer clients / simulated scope and IO: clean cache continuity retains names/BLOBs across distinct workers under immutable policy', async () => {
  const source = options(),
    policy = resolveHostPrintersPolicy(source),
    selection = selected(policy),
    registry = new HostPrinterClientRegistry(source);
  source.allow[0].queue = 'UNAPPROVED';
  source.allow[0].driver = 'UNAPPROVED';
  const first = worker(),
    client = registry.create('owner', first.actor);
  let transport;
  try {
    assert.ok(Object.isFrozen(client));
    assert.equal(Object.getPrototypeOf(client), null);
    assert.equal(JSON.stringify(client), '{}');
    const io = channel();
    transport = registry.begin(
      client,
      'owner',
      first.actor,
      selection,
      1n,
      io.io,
    );
    await transport.start();
    for (const [n, kind, args] of [
      [1, 'update', { config: Buffer.of(1, 2, 3) }],
      [2, 'rename', { newName: 'Cached' }],
      [3, 'add', { name: 'Manual', config: Buffer.of(4, 0, 255) }],
    ]) {
      const payload = printerCacheEvent(kind, args);
      io.queue.push({
        kind: Kind.PrinterCacheEvent,
        requestId: BigInt(n),
        payload,
      });
      await transport.next();
      assert(payload.every((byte) => byte === 0));
    }
    assert.equal(registry.inspect(client, 'owner').bytes, 6);
    await io.finish(transport, 3n);
    assert.equal(registry.inspect(client, 'owner').active, false);
    assert.throws(
      () => registry.begin(client, 'owner', first.actor, selection, 2n, noIo),
      busy,
    );
    const next = worker(),
      restored = channel();
    transport = registry.begin(
      client,
      'owner',
      next.actor,
      selection,
      2n,
      restored.io,
    );
    await transport.start();
    assert.deepEqual(restored.setups, [
      [
        { name: 'Cached', manual: false, config: Buffer.of(1, 2, 3) },
        { name: 'Manual', manual: true, config: Buffer.of(4, 0, 255) },
      ],
    ]);
    assert.throws(() => registry.reset(client, 'owner'), busy);
    await restored.finish(transport);
    registry.close(client, 'owner');
    assert.equal(registry.stats().clients, 0);
  } finally {
    transport?.abort();
    transport?.exited(-1);
    registry.dispose();
  }
});

test('printer clients / simulated scope: owner, verified worker identity, route/account/trust and registry policy cannot be replaced by caller data', () => {
  const registry = new HostPrinterClientRegistry(options()),
    other = new HostPrinterClientRegistry(options());
  const peer = worker(),
    client = registry.create('owner', peer.actor),
    selection = selected();
  try {
    for (const action of [
      () => registry.inspect(client, 'foreign'),
      () => registry.reset(client, 'foreign'),
      () => registry.close(client, 'foreign'),
      () => other.inspect(client, 'owner'),
      () => registry.inspect(JSON.parse(JSON.stringify(client)), 'owner'),
    ])
      assert.throws(action, refused);
    const variants = [
      worker({ ...configuration(), auth: { username: 'other' } }),
      worker({ ...configuration(), target: { host: 'foreign.invalid' } }),
      worker({ ...configuration(), security: { certificatePolicy: 'prompt' } }),
      worker(configuration(), { fingerprint: 'sha256:' + '34'.repeat(32) }),
    ];
    for (const item of variants)
      assert.throws(
        () => registry.begin(client, 'owner', item.actor, selection, 1n, noIo),
        refused,
      );
    for (const fake of [
      {
        verifiedPeer: { fingerprint: 'sha256:' + '12'.repeat(32), port: 3389 },
      },
      Object.create(peer.actor),
      { ...peer.actor },
    ])
      assert.throws(
        () => registry.begin(client, 'owner', fake, selection, 1n, noIo),
        unavailable,
      );
    const bad = structuredClone(selection);
    bad.printers[0].driver = 'UNAPPROVED';
    assert.throws(
      () => registry.begin(client, 'owner', peer.actor, bad, 1n, noIo),
      refused,
    );
    assert.equal(registry.inspect(client, 'owner').unavailable, false);
    const transport = registry.begin(
      client,
      'owner',
      peer.actor,
      selection,
      1n,
      noIo,
    );
    transport.abort();
    assert.equal(transport.exited(-1), false);
    const second = other.create('owner', peer.actor);
    assert.throws(
      () => other.begin(second, 'owner', peer.actor, selection, 1n, noIo),
      busy,
    );
    peer.scope.retire();
    assert.throws(
      () => registry.begin(client, 'owner', peer.actor, selection, 2n, noIo),
      unavailable,
    );
  } finally {
    registry.dispose();
    other.dispose();
  }
});

test('printer clients / supervisor context: a shared hard limit spans owners, explicit disposal releases slots and reset cannot rebind a fingerprint', () => {
  const first = new HostPrinterClientRegistry(options(), { maxClients: 8 }),
    second = new HostPrinterClientRegistry(options()),
    third = new HostPrinterClientRegistry(options());
  const peer = worker(),
    clients = [];
  try {
    assert.equal(hostPrinterClientLimit, 16);
    for (let n = 0; n < 8; n++) clients.push(first.create('owner', peer.actor));
    assert.throws(() => first.create('owner', peer.actor), limit);
    for (let n = 0; n < 8; n++) second.create('owner', peer.actor);
    assert.throws(() => third.create('owner', peer.actor), limit);
    assert.equal(first.stats().records + second.stats().records, 16);
    first.close(clients.pop(), 'owner');
    const client = third.create('Ж'.repeat(256), peer.actor);
    assert.throws(() => third.inspect(client, 'Ж'.repeat(255) + 'X'), refused);
    third.reset(client, 'Ж'.repeat(256));
    const changed = worker(configuration(), {
      fingerprint: 'sha256:' + '34'.repeat(32),
    });
    assert.throws(
      () =>
        third.begin(
          client,
          'Ж'.repeat(256),
          changed.actor,
          selected(),
          1n,
          noIo,
        ),
      refused,
    );
    assert.equal(third.stats().bytes, 0);
    assert.equal(JSON.stringify(third), '{}');
  } finally {
    first.dispose();
    second.dispose();
    third.dispose();
    first.dispose();
  }
  const after = new HostPrinterClientRegistry(options());
  try {
    for (let n = 0; n < 16; n++) after.create('owner', peer.actor);
  } finally {
    after.dispose();
  }
  assert.throws(() => after.create('owner', peer.actor), unavailable);
});

test('printer clients / owned IO: aborted setup retains the slot and bytes until both writer and external retirement join', async () => {
  const registry = new HostPrinterClientRegistry(options()),
    peer = worker(),
    client = registry.create('owner', peer.actor),
    held = deferred();
  let loan;
  const transport = registry.begin(
    client,
    'owner',
    peer.actor,
    selected(),
    1n,
    {
      write: async (packet) => {
        loan = packet.payload;
        await held.promise;
      },
      read: noIo.read,
    },
  );
  const started = transport.start(),
    original = Buffer.from(loan);
  try {
    transport.abort();
    assert.deepEqual(loan, original);
    assert.throws(() => transport.exited(-1), busy);
    assert.throws(() => registry.reset(client, 'owner'), busy);
    assert.throws(() => registry.close(client, 'owner'), busy);
    assert.throws(() => registry.dispose(), busy);
    held.resolve();
    await assert.rejects(started, unavailable);
    assert(loan.every((byte) => byte === 0));
    assert.equal(registry.inspect(client, 'owner').leased, false);
    assert.equal(registry.inspect(client, 'owner').active, true);
    assert.throws(() => registry.reset(client, 'owner'), busy);
    transport.exited(-1);
    registry.reset(client, 'owner');
    assert.equal(registry.inspect(client, 'owner').unavailable, false);
  } finally {
    held.resolve();
    await started.catch(() => {});
    transport.abort();
    transport.exited(-1);
    registry.dispose();
    original.fill(0);
  }
});

test('printer clients / owned IO: pending commit and stale exit cannot release the next client lease', async () => {
  const registry = new HostPrinterClientRegistry(options()),
    peer = worker(),
    client = registry.create('owner', peer.actor),
    held = deferred(),
    entered = deferred();
  const fake = channel();
  let loan;
  const transport = registry.begin(
    client,
    'owner',
    peer.actor,
    selected(),
    1n,
    {
      read: fake.io.read,
      write: async (packet) => {
        if (packet.kind === Kind.PrinterCacheSetup)
          return fake.io.write(packet);
        loan = packet.payload;
        entered.resolve();
        await held.promise;
      },
    },
  );
  let next, pending;
  try {
    await transport.start();
    fake.queue.push({
      kind: Kind.PrinterCacheEvent,
      requestId: 1n,
      payload: printerCacheEvent('update'),
    });
    pending = transport.next();
    await entered.promise;
    transport.abort();
    assert.equal(registry.inspect(client, 'owner').leased, false);
    assert.equal(registry.inspect(client, 'owner').active, true);
    assert.throws(() => registry.reset(client, 'owner'), busy);
    held.resolve();
    await assert.rejects(pending, unavailable);
    assert(loan.every((byte) => byte === 0));
    transport.exited(-1);
    registry.reset(client, 'owner');
    next = registry.begin(
      client,
      'owner',
      worker().actor,
      selected(),
      2n,
      noIo,
    );
    transport.exited(0);
    assert.equal(registry.inspect(client, 'owner').active, true);
    assert.throws(() => registry.close(client, 'owner'), busy);
    next.abort();
    next.exited(-1);
    assert.equal(registry.inspect(client, 'owner').active, false);
  } finally {
    held.resolve();
    await pending?.catch(() => {});
    transport.abort();
    transport.exited(-1);
    next?.abort();
    next?.exited(-1);
    registry.dispose();
  }
});

test('printer clients / simulated scope: reentrant selection cannot expose a seed after worker retirement; option diagnostics reveal no foreign data', () => {
  const registry = new HostPrinterClientRegistry(options()),
    peer = worker(),
    client = registry.create('owner', peer.actor);
  try {
    let nested;
    const selection = new Proxy(selected(), {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'printers') {
          try {
            registry.dispose();
          } catch (error) {
            nested = error.code;
          }
          peer.scope.retire();
        }
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    assert.throws(
      () => registry.begin(client, 'owner', peer.actor, selection, 1n, noIo),
      unavailable,
    );
    assert.equal(nested, busy.code);
    const stats = registry.inspect(client, 'owner');
    assert.equal(stats.active, false);
    assert.equal(stats.seedBytes, 0);
    assert.equal(stats.unavailable, true);
    registry.reset(client, 'owner');
    assert.equal(registry.inspect(client, 'owner').unavailable, false);
  } finally {
    registry.dispose();
  }
  let read = false;
  const getter = {};
  Object.defineProperty(getter, 'maxClients', {
    get() {
      read = true;
      throw new Error('PRIVATE-OPTION');
    },
  });
  assert.throws(() => new HostPrinterClientRegistry(options(), getter), {
    message: 'HOST_PRINTER_CACHE_REFUSED',
  });
  assert.equal(read, false);
  for (const value of [0, 17, 1.5, '16'])
    assert.throws(
      () => new HostPrinterClientRegistry(options(), { maxClients: value }),
      refused,
    );
});

test('printer clients / simulated scope: another registry cannot claim the same worker during reentrant selection validation', () => {
  const first = new HostPrinterClientRegistry(options()),
    second = new HostPrinterClientRegistry(options()),
    peer = worker();
  const a = first.create('owner', peer.actor),
    b = second.create('owner', peer.actor);
  let nested;
  try {
    const selection = new Proxy(selected(), {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'printers' && !nested)
          nested = second.begin(b, 'owner', peer.actor, selected(), 2n, noIo);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    assert.throws(
      () => first.begin(a, 'owner', peer.actor, selection, 1n, noIo),
      busy,
    );
    assert.equal(first.inspect(a, 'owner').active, false);
    assert.equal(first.inspect(a, 'owner').seedBytes, 0);
    assert.equal(second.inspect(b, 'owner').active, true);
  } finally {
    nested?.abort();
    nested?.exited(-1);
    first.dispose();
    second.dispose();
  }
});
