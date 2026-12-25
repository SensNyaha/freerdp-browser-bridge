import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Kind } from '../../packages/protocol/dist/index.js';
import { HostPrinterClientCache } from '../../packages/node-bridge/dist/host-printer-cache.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';
import { cacheSdkPeer } from '../fixtures/printer-cache-sdk.mjs';

const suffix = process.platform === 'win32' ? '.exe' : '';
const directory = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
);
const linked =
  process.env.BRIDGE_TEST_PRINTER_CACHE_SDK === '1' ||
  JSON.parse(
    execFileSync(join(directory, 'rdp-worker' + suffix), ['--capabilities'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    }),
  ).capabilities.connectCore;
const binary = join(directory, 'fixture-printer-cache-sdk' + suffix);
const scope = {
  principal: 'owned-client',
  server: 'verified-owned-server-route',
};
function fixture(driver = 'Generic') {
  const policy = resolveHostPrintersPolicy({
    allow: [{ name: 'Office', queue: 'PRIVATE-NEVER-OPENED', driver }],
  });
  const selection = selectHostPrinters(
    {
      target: { host: 'owned.invalid' },
      auth: {},
      redirection: {
        printers: [{ mode: 'host', name: 'Office', default: true }],
      },
    },
    policy,
  );
  return { cache: new HostPrinterClientCache(scope, policy), selection };
}
async function event(peer, sequence, kind, options) {
  const bytes = printerCacheEvent(kind, options);
  try {
    await peer.io.write({
      kind: Kind.PrinterCacheEvent,
      requestId: BigInt(sequence),
      payload: bytes,
    });
    assert.equal(await peer.transport.next(), undefined);
  } finally {
    bytes.fill(0);
  }
}
const renamed = 'Renamed \u0416\ud83d\ude00';
const seedEquals = (expected) => (seed) =>
  assert.deepEqual(
    seed.queues.map(({ name, manual, config }) => ({ name, manual, config })),
    expected,
  );
for (const carrier of ['framed-pipes', 'unix-seqpacket-rws1']) {
  const packetAvailable =
    process.platform === 'linux' && existsSync(join(directory, 'rdp-ipc.node'));
  if (
    carrier === 'unix-seqpacket-rws1' &&
    process.env.BRIDGE_TEST_PRINTER_CACHE_RWS1 === '1'
  ) {
    assert.equal(
      linked,
      true,
      'Explicit cache RWS1 acceptance requires the linked SDK profile',
    );
    assert.equal(
      packetAvailable,
      true,
      'Explicit cache RWS1 acceptance requires the actual Linux Node packet addon',
    );
  }
  const profile = {
    skip: !linked
      ? 'explicit linked public SDK build required; foundation is not printer acceptance'
      : carrier === 'unix-seqpacket-rws1' && !packetAvailable
        ? 'Linux Node packet addon required; framed pipes do not prove RWS1 acceptance'
        : false,
    timeout: 30000,
  };
  const check = (name, options, run) =>
    test(name + ' / ' + carrier, options, run);
  const openPeer = (binary, cache, context, selection, root, onSetup) =>
    cacheSdkPeer(binary, cache, context, selection, root, onSetup, carrier);

  check(
    'actual SDK child processes: exact cached names/BLOBs reach real SVC announcements after Node-owned restart and manual queue changes',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-'));
      const { cache, selection } = fixture();
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        const config = Buffer.alloc(32768, 0xa5);
        await event(peer, 1, 'update', { config });
        await event(peer, 2, 'rename', { newName: renamed });
        await event(peer, 3, 'add', {
          name: 'Manual',
          config: Buffer.of(0, 255, 17, 128),
        });
        assert.equal(cache.stats().bytes, 32772);
        assert.equal(await peer.finish(), 0);
        await peer.dispose();
        // The next process compares its real SDK announcement byte-for-byte to its
        // seed before accepting setup; the previous process and its IO have joined.
        peer = await openPeer(
          binary,
          cache,
          scope,
          selection,
          root,
          seedEquals([
            { name: renamed, manual: false, config },
            {
              name: 'Manual',
              manual: true,
              config: Buffer.of(0, 255, 17, 128),
            },
          ]),
        );
        await peer.transport.start();
        await event(peer, 1, 'update', {
          name: renamed,
          config: Buffer.of(31, 32, 0, 255),
        });
        await event(peer, 2, 'rename', {
          name: 'Manual',
          newName: 'Manual renamed',
        });
        await event(peer, 3, 'erase', { name: 'Manual renamed' });
        assert.equal(await peer.finish(), 0);
        await peer.dispose();
        peer = await openPeer(
          binary,
          cache,
          scope,
          selection,
          root,
          seedEquals([
            { name: renamed, manual: false, config: Buffer.of(31, 32, 0, 255) },
          ]),
        );
        await peer.transport.start();
        assert.equal(cache.stats().bytes, 4);
        await peer.io.write({
          kind: Kind.Heartbeat,
          requestId: 90n,
          payload: Buffer.alloc(0),
        });
        assert.equal((await peer.transport.next()).kind, Kind.HeartbeatAck);
        assert.equal(await peer.finish(), 0);
        config.fill(0);
      } finally {
        await peer?.dispose();
        cache.dispose();
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );
  check(
    'actual SDK cache: sixteen queued server notices retain order and survive private writer handoff',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-burst-'));
      const { cache, selection } = fixture();
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        for (let n = 1; n <= 16; n++) {
          const body = printerCacheEvent('update', { config: Buffer.of(n) });
          try {
            await peer.io.write({
              kind: Kind.PrinterCacheEvent,
              requestId: BigInt(n),
              payload: body,
            });
          } finally {
            body.fill(0);
          }
        }
        for (let n = 1; n <= 16; n++)
          assert.equal(await peer.transport.next(), undefined);
        assert.equal(await peer.finish(), 0);
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        assert.equal(await peer.finish(), 0);
      } finally {
        await peer?.dispose();
        cache.dispose();
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );
  check(
    'actual SDK cache: a crashed process without final fence taints the client and never silently reuses stale state',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-crash-'));
      const { cache, selection } = fixture();
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        await event(peer, 1, 'update', { config: Buffer.of(93) });
        await peer.dispose();
        assert.equal(cache.stats().unavailable, true);
        assert.throws(() => cache.begin(scope, selection), {
          code: 'HOST_PRINTER_CACHE_UNAVAILABLE',
        });
        cache.reset(scope);
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        assert.equal(cache.stats().bytes, 0);
        assert.equal(await peer.finish(), 0);
      } finally {
        await peer?.dispose();
        cache.dispose();
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );

  check(
    'actual SDK child restart: sixteen maximum-size logical queues and BLOBs survive Node handoff',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-maximum-'));
      const driver = 'd'.repeat(255),
        { cache, selection } = fixture(driver);
      const config = Buffer.alloc(32768, 0xa5),
        names = Array.from({ length: 16 }, (_, n) =>
          String(n).padEnd(255, 'x'),
        );
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        await event(peer, 1, 'update', { config });
        await event(peer, 2, 'rename', { newName: names[0] });
        for (let n = 1; n < 16; n++)
          await event(peer, n + 2, 'add', { name: names[n], driver, config });
        assert.equal(await peer.finish(), 0);
        peer = await openPeer(
          binary,
          cache,
          scope,
          selection,
          root,
          seedEquals(
            names.map((name, n) => ({ name, manual: n !== 0, config })),
          ),
        );
        await peer.transport.start();
        assert.equal(cache.stats().bytes, 16 * 32768);
        assert.equal(await peer.finish(), 0);
      } finally {
        await peer?.dispose();
        cache.dispose();
        config.fill(0);
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );
  check(
    'actual SDK cache refuses a foreign driver, exits without a clean fence and prevents reuse',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-denied-'));
      const { cache, selection } = fixture();
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        const body = printerCacheEvent('add', {
          name: 'Foreign',
          driver: 'Foreign Driver',
        });
        try {
          await peer.io.write({
            kind: Kind.PrinterCacheEvent,
            requestId: 1n,
            payload: body,
          });
        } finally {
          body.fill(0);
        }
        await assert.rejects(peer.transport.next(), {
          code: 'HOST_PRINTER_CACHE_UNAVAILABLE',
        });
        assert.equal(await peer.closed, 2);
        await peer.dispose();
        assert.equal(cache.stats().unavailable, true);
        assert.throws(() => cache.begin(scope, selection), {
          code: 'HOST_PRINTER_CACHE_UNAVAILABLE',
        });
      } finally {
        await peer?.dispose();
        cache.dispose();
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );
  check(
    'actual SDK cache seventeenth unacknowledged event refuses before emission and cannot produce a final fence',
    profile,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'bridge-cache-sdk-overflow-'));
      const { cache, selection } = fixture();
      let peer;
      try {
        peer = await openPeer(binary, cache, scope, selection, root);
        await peer.transport.start();
        for (let n = 1; n <= 16; n++) {
          const body = printerCacheEvent('update', { config: Buffer.of(n) });
          try {
            await peer.io.write({
              kind: Kind.PrinterCacheEvent,
              requestId: BigInt(n),
              payload: body,
            });
          } finally {
            body.fill(0);
          }
        }
        for (let n = 1; n <= 16; n++) {
          const packet = await peer.io.read();
          assert.equal(packet.kind, Kind.PrinterCacheEvent);
          assert.equal(packet.requestId, BigInt(n));
          packet.payload.fill(0);
        }
        // Delivery is not a commit: all sixteen SDK notices still lack ACKs.
        // Establish their delivery before triggering terminal output cancellation.
        const overflow = printerCacheEvent('update', { config: Buffer.of(17) });
        try {
          await peer.io.write({
            kind: Kind.PrinterCacheEvent,
            requestId: 17n,
            payload: overflow,
          });
        } finally {
          overflow.fill(0);
        }
        await assert.rejects(peer.io.read());
        assert.equal(await peer.closed, 2);
        await peer.dispose();
        assert.equal(cache.stats().unavailable, true);
      } finally {
        await peer?.dispose();
        cache.dispose();
        assert.deepEqual(await readdir(root), []);
        await rmdir(root);
      }
    },
  );

  if (carrier === 'unix-seqpacket-rws1') {
    check(
      'actual SDK cache RWS1 repeats ten joined lifecycles without descriptor growth',
      profile,
      async () => {
        const root = await mkdtemp(
          join(tmpdir(), 'bridge-cache-sdk-rws1-repeat-'),
        );
        const { cache, selection } = fixture();
        let peer;
        const before = (await readdir('/proc/self/fd')).length;
        try {
          for (let n = 0; n < 10; n++) {
            peer = await openPeer(binary, cache, scope, selection, root);
            await peer.transport.start();
            assert.equal(await peer.finish(), 0);
            assert.equal(peer.packetOwner.snapshot.retired, true);
            assert.equal(peer.packetOwner.snapshot.bytes, 0);
            assert.equal(peer.packetOwner.snapshot.readRemaining, 0);
          }
          assert.equal((await readdir('/proc/self/fd')).length, before);
        } finally {
          await peer?.dispose();
          cache.dispose();
          assert.deepEqual(await readdir(root), []);
          await rmdir(root);
        }
      },
    );
    check(
      'actual SDK cache RWS1 cancelled pull joins packet ownership and taints continuity',
      profile,
      async () => {
        const root = await mkdtemp(
          join(tmpdir(), 'bridge-cache-sdk-rws1-cancel-'),
        );
        const { cache, selection } = fixture();
        let peer;
        try {
          peer = await openPeer(binary, cache, scope, selection, root);
          await peer.transport.start();
          const pending = peer.transport.next();
          peer.transport.abort();
          assert.throws(() => peer.transport.exited(1), {
            code: 'HOST_PRINTER_CACHE_BUSY',
          });
          peer.packetOwner.destroy();
          await assert.rejects(pending, {
            code: 'HOST_PRINTER_CACHE_UNAVAILABLE',
          });
          await peer.dispose();
          assert.equal(peer.packetOwner.snapshot.retired, true);
          assert.equal(peer.packetOwner.snapshot.bytes, 0);
          assert.equal(cache.stats().unavailable, true);
          cache.reset(scope);
        } finally {
          await peer?.dispose();
          cache.dispose();
          assert.deepEqual(await readdir(root), []);
          await rmdir(root);
        }
      },
    );
  }
}
