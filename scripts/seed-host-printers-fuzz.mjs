import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { encodeHostPrinterSelection } from '../packages/protocol/dist/index.js';
const root = new URL('../build/fuzz/host-printers-corpus/', import.meta.url);
await mkdir(root, { recursive: true });
const golden = Buffer.from(
  (
    await readFile(
      new URL(
        '../tests/fixtures/host-printer-selection-v1.hex',
        import.meta.url,
      ),
      'utf8',
    )
  ).trim(),
  'hex',
);
const maximum = encodeHostPrinterSelection({
  maxActiveJobs: 16,
  maxJobBytes: 1073741824,
  maxTotalBytes: 4294967296,
  printers: Array.from({ length: 16 }, (_, n) => ({
    name: 'N'.repeat(62) + String(n).padStart(2, '0'),
    queue: 'q'.repeat(255),
    driver: 'd'.repeat(255),
    origin: 'bridge-host',
    isDefault: n === 0,
  })),
});
const samples = [
  golden,
  maximum,
  Buffer.alloc(0),
  Buffer.concat([golden, Buffer.of(0)]),
  golden.subarray(0, 24),
];
for (const [offset, value] of [
  [1, 2],
  [3, 17],
  [5, 17],
  [7, 1],
  [24, 1],
  [30, 1],
  [31, 2],
  [32, 255],
]) {
  const copy = Buffer.from(golden);
  copy[offset] = value;
  samples.push(copy);
}
for (const data of [
  [0xed, 0xa0, 0x80],
  [0xc0, 0xaf],
  [0xc2, 0x85],
  [0xf4, 0x90, 0x80, 0x80],
]) {
  const copy = Buffer.from(golden);
  Buffer.from(data).copy(copy, 38);
  samples.push(copy);
}
for (let n = 0; n < samples.length; n++)
  await writeFile(new URL('seed-' + n, root), samples[n]);
