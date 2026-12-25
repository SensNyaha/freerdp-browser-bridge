import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import {
  decodeHostPrinterCacheEvent,
  decodeHostPrinterCacheSeed,
  encodeHostPrinterCacheSeed,
  HOST_PRINTER_CACHE_MAX_BLOB,
  HOST_PRINTER_CACHE_MAX_SEED,
} from '../../packages/protocol/dist/index.js';
import {
  HostPrinterClientCache,
  HostPrinterCacheError,
} from '../../packages/node-bridge/dist/host-printer-cache.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';

const scope = { principal: 'owner-A', server: 'verified-server-route-A' };
const makePolicy = (count = 2) =>
  resolveHostPrintersPolicy({
    allow: Array.from({ length: count }, (_, n) => ({
      name: n === 0 ? 'Office' : 'Other' + n,
      queue: 'PRIVATE-QUEUE-' + n,
      driver: 'Generic',
    })),
  });
const selected = (policy, names = ['Office']) =>
  selectHostPrinters(
    {
      target: { host: 'owned.invalid' },
      auth: {},
      redirection: {
        printers: names.map((name, index) => ({
          mode: 'host',
          name,
          default: index === 0,
        })),
      },
    },
    policy,
  );
const refused = (code = 'HOST_PRINTER_CACHE_REFUSED') => ({ code });
function open(cache, policy, names = ['Office']) {
  const lease = cache.begin(scope, selected(policy, names));
  const loan = cache.takeSeed(lease);
  const decoded = decodeHostPrinterCacheSeed(loan);
  const seed = {
    ...decoded,
    queues: decoded.queues.map((queue) => ({
      ...queue,
      config: Buffer.from(queue.config),
    })),
  };
  cache.releaseSeed(lease, true);
  assert(loan.every((value) => value === 0));
  return { lease, seed };
}

test('printer cache raw events preserve Unicode and borrow opaque bytes after complete validation', () => {
  for (const kind of ['add', 'update', 'erase', 'rename']) {
    const packet = printerCacheEvent(kind, { name: 'Office Ж日本語😀' });
    const decoded = decodeHostPrinterCacheEvent(packet);
    assert.equal(decoded.kind, kind);
    assert.equal(decoded.name, 'Office Ж日本語😀');
    if ('config' in decoded) {
      assert.deepEqual(decoded.config, Buffer.from([0, 255, 17, 128]));
      packet[packet.length - 1] = 93;
      assert.equal(decoded.config.at(-1), 93);
    }
    for (let cut = 0; cut < packet.length; cut++)
      assert.throws(() => decodeHostPrinterCacheEvent(packet.subarray(0, cut)));
    assert.throws(() =>
      decodeHostPrinterCacheEvent(Buffer.concat([packet, Buffer.of(0)])),
    );
    packet.fill(0);
    assert.equal(decoded.name, 'Office Ж日本語😀');
  }
  assert.equal(
    decodeHostPrinterCacheEvent(
      printerCacheEvent('update', {
        config: Buffer.alloc(HOST_PRINTER_CACHE_MAX_BLOB),
      }),
    ).config.length,
    HOST_PRINTER_CACHE_MAX_BLOB,
  );
  assert.throws(() =>
    decodeHostPrinterCacheEvent(
      printerCacheEvent('update', {
        config: Buffer.alloc(HOST_PRINTER_CACHE_MAX_BLOB + 1),
      }),
    ),
  );
  for (const name of [
    '',
    'a\0b',
    'a\nb',
    'a\rb',
    'a\tb',
    'x\u009f',
    '\ud800',
    '\udc00',
    'x'.repeat(256),
  ])
    assert.throws(() =>
      decodeHostPrinterCacheEvent(printerCacheEvent('update', { name })),
    );
});

test('printer cache seeds reject foreign indexes duplicate IDs/names missing bases and malformed lengths', () => {
  const seed = {
    revision: 19n,
    bindingCount: 1,
    queues: [
      {
        id: 7,
        binding: 0,
        manual: false,
        name: 'Office Ж😀',
        config: Buffer.of(0, 255),
      },
      {
        id: 9,
        binding: 0,
        manual: true,
        name: 'Manual',
        config: Buffer.of(17, 128),
      },
    ],
  };
  const bytes = encodeHostPrinterCacheSeed(seed);
  assert.deepEqual(decodeHostPrinterCacheSeed(bytes), seed);
  for (let cut = 0; cut < bytes.length; cut++)
    assert.throws(() => decodeHostPrinterCacheSeed(bytes.subarray(0, cut)));
  for (const offset of [0, 2, 4, 6, 20, 22, 24, 26, 28]) {
    const bad = Buffer.from(bytes);
    bad[offset] = 255;
    assert.throws(() => decodeHostPrinterCacheSeed(bad));
  }
  const noId = Buffer.from(bytes);
  noId.fill(0, 16, 20);
  assert.throws(() => decodeHostPrinterCacheSeed(noId));
  assert.throws(() =>
    decodeHostPrinterCacheSeed(Buffer.concat([bytes, Buffer.of(0)])),
  );
  for (const change of [
    { id: 7 },
    { name: 'oFFICE Ж😀' },
    { manual: false },
    { binding: 1 },
    { binding: -0 },
    { config: Buffer.alloc(32769) },
  ])
    assert.throws(() =>
      encodeHostPrinterCacheSeed({
        ...seed,
        queues: [seed.queues[0], { ...seed.queues[1], ...change }],
      }),
    );
  const maximum = {
    revision: 1n,
    bindingCount: 16,
    queues: Array.from({ length: 16 }, (_, binding) => ({
      id: binding + 1,
      binding,
      manual: false,
      name: String(binding).padEnd(255, 'x'),
      config: Buffer.alloc(32768, binding),
    })),
  };
  assert.equal(
    encodeHostPrinterCacheSeed(maximum).length,
    HOST_PRINTER_CACHE_MAX_SEED,
  );
  assert.deepEqual(
    decodeHostPrinterCacheSeed(encodeHostPrinterCacheSeed(maximum)),
    maximum,
  );
});

test('printer cache retains renamed base/manual queues and exact BLOBs across independent worker leases', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy);
  const first = open(cache, policy);
  assert.equal(first.seed.queues.length, 1);
  const update = printerCacheEvent('update');
  cache.apply(first.lease, 1n, update);
  update.fill(0);
  cache.apply(
    first.lease,
    2n,
    printerCacheEvent('rename', { newName: 'Рабочий 😀' }),
  );
  cache.apply(
    first.lease,
    3n,
    printerCacheEvent('add', { name: 'Manual', config: Buffer.of(31, 32) }),
  );
  cache.apply(
    first.lease,
    4n,
    printerCacheEvent('rename', { name: 'Manual', newName: 'Копия' }),
  );
  cache.finish(first.lease, 4n);
  const second = open(cache, policy);
  assert.deepEqual(
    second.seed.queues.map((queue) => [
      queue.binding,
      queue.manual,
      queue.name,
    ]),
    [
      [0, false, 'Рабочий 😀'],
      [0, true, 'Копия'],
    ],
  );
  assert.equal(second.seed.queues[0].id, first.seed.queues[0].id);
  assert.deepEqual(second.seed.queues[0].config, Buffer.of(0, 255, 17, 128));
  assert.deepEqual(second.seed.queues[1].config, Buffer.of(31, 32));
  cache.apply(second.lease, 1n, printerCacheEvent('erase', { name: 'Копия' }));
  cache.apply(
    second.lease,
    2n,
    printerCacheEvent('erase', { name: 'Рабочий 😀' }),
  );
  cache.finish(second.lease, 2n);
  const third = open(cache, policy);
  assert.equal(third.seed.queues.length, 1);
  assert.equal(third.seed.queues[0].name, 'Рабочий 😀');
  assert.equal(third.seed.queues[0].config.length, 0);
  cache.finish(third.lease, 0n);
  cache.dispose();
});

test('printer cache never accepts another principal/server lease or mutable physical binding', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy);
  for (const foreign of [
    { ...scope, principal: 'owner-B' },
    { ...scope, server: 'other-server' },
  ])
    assert.throws(() => cache.begin(foreign, selected(policy)), refused());
  for (const change of [
    { queue: 'PRIVATE-FOREIGN' },
    { driver: 'Other Driver' },
  ]) {
    const selection = selected(policy);
    assert.throws(
      () =>
        cache.begin(scope, {
          ...selection,
          printers: [{ ...selection.printers[0], ...change }],
        }),
      refused(),
    );
  }
  const a = open(cache, policy),
    independent = new HostPrinterClientCache(scope, policy),
    b = open(independent, policy);
  assert.throws(() => cache.takeSeed(b.lease), refused());
  assert.throws(
    () => independent.apply(a.lease, 1n, printerCacheEvent('update')),
    refused(),
  );
  assert.throws(
    () => cache.begin(scope, selected(policy)),
    refused('HOST_PRINTER_CACHE_BUSY'),
  );
  cache.apply(a.lease, 1n, printerCacheEvent('update'));
  assert.equal(independent.stats().bytes, 0);
  cache.finish(a.lease, 1n);
  independent.finish(b.lease, 0n);
  cache.dispose();
  independent.dispose();
});

test('printer cache policy refusals are atomic and cannot select a driver port or unselected queue', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy),
    { lease } = open(cache, policy);
  const before = cache.stats();
  for (const packet of [
    printerCacheEvent('add', { driver: 'cups:foreign', name: 'Manual' }),
    printerCacheEvent('add', { port: 15, name: 'Manual' }),
    printerCacheEvent('update', { name: 'Other1' }),
    printerCacheEvent('erase', { name: 'Other1' }),
    printerCacheEvent('rename', { newName: 'other1' }),
    Buffer.of(255, 255, 255, 255),
  ]) {
    assert.throws(() => cache.apply(lease, 1n, packet), HostPrinterCacheError);
    assert.deepEqual(cache.stats(), before);
  }
  cache.apply(lease, 1n, printerCacheEvent('update'));
  cache.finish(lease, 1n);
  const next = open(cache, policy);
  assert.deepEqual(next.seed.queues[0].config, Buffer.of(0, 255, 17, 128));
  cache.finish(next.lease, 0n);
  cache.dispose();
});

test('printer cache sequences refuse replay and an incomplete final fence taints continuity', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy),
    { lease } = open(cache, policy);
  for (const sequence of [0n, -1n, 2n, 1, 0x10000000000000000n])
    assert.throws(
      () => cache.apply(lease, sequence, printerCacheEvent('update')),
      refused(),
    );
  cache.apply(lease, 1n, printerCacheEvent('update'));
  assert.throws(
    () => cache.apply(lease, 1n, printerCacheEvent('erase')),
    refused(),
  );
  assert.throws(
    () => cache.finish(lease, 0n),
    refused('HOST_PRINTER_CACHE_UNAVAILABLE'),
  );
  assert.equal(cache.stats().unavailable, true);
  assert.throws(
    () => cache.begin(scope, selected(policy)),
    refused('HOST_PRINTER_CACHE_UNAVAILABLE'),
  );
  cache.reset(scope);
  const next = open(cache, policy);
  assert.equal(next.seed.queues[0].config.length, 0);
  assert.throws(
    () => cache.apply(lease, 1n, printerCacheEvent('update')),
    refused(),
  );
  cache.finish(next.lease, 0n);
  cache.dispose();
});

test('printer cache preserves a live seed buffer until its writer joins even after worker failure', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy);
  const first = open(cache, policy);
  cache.apply(first.lease, 1n, printerCacheEvent('update'));
  cache.finish(first.lease, 1n);
  const lease = cache.begin(scope, selected(policy)),
    loan = cache.takeSeed(lease),
    original = Buffer.from(loan);
  assert.throws(() => cache.takeSeed(lease), refused());
  cache.abort(lease);
  assert.deepEqual(loan, original);
  assert.equal(cache.stats().leased, true);
  assert.throws(() => cache.dispose(), refused('HOST_PRINTER_CACHE_BUSY'));
  assert.throws(() => cache.reset(scope), refused('HOST_PRINTER_CACHE_BUSY'));
  cache.releaseSeed(lease, false);
  assert(loan.every((value) => value === 0));
  assert.equal(cache.stats().leased, false);
  assert.throws(
    () => cache.begin(scope, selected(policy)),
    refused('HOST_PRINTER_CACHE_UNAVAILABLE'),
  );
  assert.throws(() => cache.reset({ ...scope, principal: 'other' }), refused());
  cache.reset(scope);
  assert.equal(cache.stats().bytes, 0);
  cache.dispose();
  original.fill(0);
});

test('printer cache retains at most 16 future redirects per selection and never silently evicts manual queues', () => {
  const policy = makePolicy(1),
    cache = new HostPrinterClientCache(scope, policy),
    first = open(cache, policy);
  for (let index = 1; index <= 15; index++)
    cache.apply(
      first.lease,
      BigInt(index),
      printerCacheEvent('add', {
        name: 'Manual' + index,
        config: Buffer.alloc(0),
      }),
    );
  assert.throws(
    () =>
      cache.apply(
        first.lease,
        16n,
        printerCacheEvent('add', { name: 'Overflow' }),
      ),
    refused('HOST_PRINTER_CACHE_LIMIT'),
  );
  cache.finish(first.lease, 15n);
  const next = open(cache, policy);
  assert.equal(next.seed.queues.length, 16);
  assert.equal(next.seed.queues.filter((queue) => queue.manual).length, 15);
  cache.finish(next.lease, 0n);
  cache.dispose();
});

test('printer cache total-byte quota is cumulative across selections and permits atomic replacement', () => {
  const policy = makePolicy(128),
    cache = new HostPrinterClientCache(scope, policy);
  const config = Buffer.alloc(32768, 0xa5);
  for (let index = 0; index < 128; index++) {
    const name = index ? 'Other' + index : 'Office',
      { lease } = open(cache, policy, [name]);
    cache.apply(lease, 1n, printerCacheEvent('update', { name, config }));
    cache.finish(lease, 1n);
  }
  assert.equal(cache.stats().bytes, 4 * 1024 * 1024);
  const { lease } = open(cache, policy);
  assert.throws(
    () =>
      cache.apply(
        lease,
        1n,
        printerCacheEvent('add', { name: 'Extra', config: Buffer.of(9) }),
      ),
    refused('HOST_PRINTER_CACHE_LIMIT'),
  );
  cache.apply(
    lease,
    1n,
    printerCacheEvent('update', { config: Buffer.alloc(0) }),
  );
  cache.apply(lease, 2n, printerCacheEvent('add', { name: 'Extra', config }));
  assert.equal(cache.stats().bytes, 4 * 1024 * 1024);
  cache.finish(lease, 2n);
  cache.dispose();
});

test('printer cache errors and diagnostics contain no BLOB physical binding or foreign exception data', () => {
  const policy = makePolicy(),
    cache = new HostPrinterClientCache(scope, policy);
  const original = new HostPrinterCacheError('HOST_PRINTER_CACHE_LIMIT');
  original.message = 'PRIVATE-PAYLOAD';
  original.cause = 'PRIVATE-PAYLOAD';
  const hostile = new Proxy(
    {},
    {
      getPrototypeOf() {
        throw original;
      },
    },
  );
  assert.throws(
    () => cache.begin(hostile, selected(policy)),
    (error) => {
      assert.notEqual(error, original);
      assert(!inspect(error).includes('PRIVATE-PAYLOAD'));
      return error.code === 'HOST_PRINTER_CACHE_LIMIT';
    },
  );
  assert.equal(JSON.stringify(cache), '{}');
  assert(!inspect(cache).includes('PRIVATE-QUEUE'));
  const lease = cache.begin(scope, selected(policy)),
    loan = cache.takeSeed(lease);
  assert(!loan.includes(Buffer.from('PRIVATE-QUEUE')));
  assert(!loan.includes(Buffer.from(scope.principal)));
  assert(!loan.includes(Buffer.from(scope.server)));
  cache.releaseSeed(lease, true);
  cache.finish(lease, 0n);
  cache.dispose();
});
