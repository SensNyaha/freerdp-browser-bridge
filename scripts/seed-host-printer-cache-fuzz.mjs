import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  encodeHostPrinterCacheSeed,
  encodeHostPrinterCacheSetup,
  encodeHostPrinterCacheReceipt,
} from '../packages/protocol/dist/index.js';
import { printerCacheEvent } from '../tests/fixtures/host-printer-cache.mjs';
const root = resolve(process.argv[2] ?? 'build/fuzz/host-printer-cache-corpus');
mkdirSync(root, { recursive: true });
const selection = {
  maxActiveJobs: 1,
  maxJobBytes: 65536,
  maxTotalBytes: 65536,
  printers: [
    {
      name: 'Office',
      queue: 'OWNED-FUZZ-QUEUE',
      driver: 'Generic',
      origin: 'bridge-host',
      isDefault: true,
    },
  ],
};
const seeds = [];
for (const kind of ['add', 'update', 'erase', 'rename'])
  seeds.push(Buffer.concat([Buffer.of(0), printerCacheEvent(kind)]));
for (const count of [1, 16]) {
  const seed = encodeHostPrinterCacheSeed({
    revision: 1n,
    bindingCount: 1,
    queues: Array.from({ length: count }, (_, n) => ({
      id: n + 1,
      binding: 0,
      manual: n !== 0,
      name: String(n).padEnd(255, 'x'),
      config: Buffer.alloc(32768, n),
    })),
  });
  seeds.push(
    Buffer.concat([Buffer.of(1), seed]),
    Buffer.concat([Buffer.of(2), encodeHostPrinterCacheSetup(selection, seed)]),
  );
}
for (const status of [0, 1, 2, 3])
  seeds.push(
    Buffer.concat([Buffer.of(3), encodeHostPrinterCacheReceipt(status, 19n)]),
  );
for (const original of [...seeds]) {
  seeds.push(
    original.subarray(0, Math.min(original.length, 17)),
    Buffer.concat([original, Buffer.of(0)]),
  );
  const invalid = Buffer.from(original);
  if (invalid.length > 2) invalid[2] = 255;
  seeds.push(invalid);
}
for (const [n, seed] of seeds.entries())
  writeFileSync(join(root, 'seed-' + n), seed);
