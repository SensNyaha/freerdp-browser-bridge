import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'build/fuzz/host-printer-jobs-corpus');
mkdirSync(root, { recursive: true });
const open = (printer = 0, ref = 0, flags = 0) => [0, printer, ref, 0, flags];
const write = (printer = 0, ref = 0, length = 4, flags = 0) => [
  1,
  printer,
  ref,
  length,
  flags,
];
const finish = (printer = 0, ref = 0, flags = 0) => [2, printer, ref, 0, flags];
const cancel = (printer = 0, ref = 0, flags = 0) => [3, printer, ref, 0, flags];
const seeds = [
  [open(), write(), finish()],
  [open(), write(0, 0, 0), write(), write(0, 0, 0), finish()],
  [open(), open(1, 1), write(), write(1, 1), finish(), finish(1, 1)],
  [open(), write(1), finish()],
  [open(), write(0, 0, 4, 4), finish()],
  [open(), write(0, 0, 4, 2), finish(), cancel()],
  [open(), write(0, 0, 64), write(0, 0, 64), write(), finish()],
  [open(0, 0, 2), cancel(0, 0, 1), cancel()],
  [open(0, 0, 3), open(1, 1), cancel()],
  [open(), open(1, 1, 8), cancel(1, 1), cancel()],
  [open(), finish(0, 0, 2), finish(), cancel()],
  [open(), write(0, 0, 4, 12), cancel()],
  [open(), open(1, 1), write(0, 0, 4, 12), write(1, 1), finish(1, 1), cancel()],
  [open(), finish(), open(0, 1), write(), write(0, 1), finish(0, 1)],
  [
    ...Array.from({ length: 16 }, (_, i) => open(i % 2, i)),
    open(),
    [4, 0, 0, 0, 2],
  ],
];
for (const [index, commands] of seeds.entries())
  writeFileSync(
    join(root, `seed-${index}`),
    Buffer.from([15, ...commands.flat()]),
  );
