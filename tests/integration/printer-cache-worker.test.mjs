import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  Kind,
  PacketDecoder,
  helloPayload,
  encodePacket,
  decodeHostPrinterCacheSetup,
  decodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import { HostPrinterClientCache } from '../../packages/node-bridge/dist/host-printer-cache.js';
import { PrinterCacheProtocolOwner } from '../../packages/node-bridge/dist/printer-cache-protocol.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';

const binaryDir = process.env.BRIDGE_TEST_BINARY_DIR;
const workerPath = join(
  resolve(binaryDir ?? 'build/foundation'),
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const scope = { principal: 'owned', server: 'verified-route' };
function fixture() {
  const policy = resolveHostPrintersPolicy({
    allow: [
      { name: 'Office', queue: 'PRIVATE-NEVER-OPENED', driver: 'Generic' },
    ],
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
    owner: new PrinterCacheProtocolOwner(cache, scope, selection, 2n),
  };
}
const packet = (kind, requestId, payload = Buffer.alloc(0)) =>
  encodePacket({ kind, requestId, payload });

test(
  'actual native worker validates printer cache setup but refuses activation; heartbeat and joined cleanup remain healthy, no RDP',
  { skip: !binaryDir, timeout: 15000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'bridge-owned-printer-cache-'));
    const { owner, cache } = fixture();
    let input, setup;
    try {
      setup = owner.setupPacket();
      assert.equal(
        decodeHostPrinterCacheSetup(setup.payload).seed.bindingCount,
        1,
      );
      input = Buffer.concat([
        packet(Kind.Hello, 1n, helloPayload()),
        encodePacket(setup),
        packet(Kind.Heartbeat, 3n),
        packet(Kind.Shutdown, 4n),
      ]);
      const child = spawnSync(workerPath, [], {
        cwd: root,
        input,
        timeout: 7000,
        maxBuffer: 131072,
        windowsHide: true,
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0);
      // spawnSync returns only after the input writer and child handles join.
      owner.setupWriteJoined(true);
      const records = [];
      new PacketDecoder().push(child.stdout, (record) => records.push(record));
      assert.deepEqual(
        records.map(({ kind, requestId }) => [kind, requestId]),
        [
          [Kind.HelloAck, 1n],
          [Kind.PrinterCacheSetupResult, 2n],
          [Kind.HeartbeatAck, 3n],
          [Kind.ShutdownAck, 4n],
        ],
      );
      assert.deepEqual(decodeHostPrinterCacheReceipt(records[1].payload), {
        status: 1,
        revision: 0n,
      });
      owner.receive(records[1]);
      assert.equal(owner.canReceive, false);
      assert.equal(owner.workerExited(child.status), false);
      assert.equal(cache.stats().unavailable, true);
      assert.deepEqual(await readdir(root), []);
    } finally {
      input?.fill(0);
      owner.workerExited(1);
      // If process creation failed the setup loan must still be joined.
      if (setup?.payload.some((value) => value !== 0))
        owner.setupWriteJoined(false);
      cache.reset(scope);
      cache.dispose();
      await rmdir(root);
    }
  },
);

test(
  'actual native worker refuses malformed nested printer cache bodies before backend activation',
  { skip: !binaryDir, timeout: 15000 },
  async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'bridge-owned-printer-cache-guard-'),
    );
    const { owner, cache } = fixture(),
      setup = owner.setupPacket();
    try {
      for (const offset of [0, 2, 4, 8, 12]) {
        const bad = Buffer.from(setup.payload);
        bad[offset] = 255;
        const input = Buffer.concat([
          packet(Kind.Hello, 1n, helloPayload()),
          packet(Kind.PrinterCacheSetup, 2n, bad),
        ]);
        try {
          const child = spawnSync(workerPath, [], {
            cwd: root,
            input,
            timeout: 2000,
            maxBuffer: 131072,
            windowsHide: true,
          });
          assert.ifError(child.error);
          assert.equal(child.status, 2);
          const records = [];
          new PacketDecoder().push(child.stdout, (record) =>
            records.push(record),
          );
          assert(
            !records.some(({ kind }) => kind === Kind.PrinterCacheSetupResult),
          );
        } finally {
          input.fill(0);
          bad.fill(0);
        }
        assert.deepEqual(await readdir(root), []);
      }
    } finally {
      owner.setupWriteJoined(false);
      owner.workerExited(1);
      cache.reset(scope);
      cache.dispose();
      await rmdir(root);
    }
  },
);
