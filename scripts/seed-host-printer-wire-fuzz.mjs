import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'build/fuzz/host-printer-wire-corpus');
mkdirSync(root, { recursive: true });
function packet(mode, major, body, file = 1, minor = 0) {
  const bytes = Buffer.alloc(13 + body.length);
  bytes[0] = mode;
  bytes.writeUInt32LE(major, 1);
  bytes.writeUInt32LE(minor, 5);
  bytes.writeUInt32LE(file, 9);
  body.copy(bytes, 13);
  return bytes;
}
function write(length) {
  const body = Buffer.alloc(32 + length, 0xa5);
  body.writeUInt32LE(length);
  return body;
}
const create = Buffer.alloc(32, 0xa5);
create.writeUInt32LE(0, 28);
const seeds = [
  packet(0, 0, create),
  packet(1, 0, create, 0, 0xffffffff),
  packet(1, 4, write(0)),
  packet(1, 4, write(1)),
  packet(1, 4, write(65536)),
  packet(1, 4, write(1024 * 1024)),
  packet(3, 4, write(131072)),
  packet(5, 4, write(65536)),
  packet(129, 4, write(131073)),
  packet(1, 4, write(4), 0),
  packet(1, 4, write(4), 17),
  packet(1, 2, Buffer.alloc(32, 0xff)),
  packet(9, 2, Buffer.alloc(32)),
  packet(25, 2, Buffer.alloc(32)),
  packet(1, 14, Buffer.alloc(32)),
  packet(1, 3, Buffer.alloc(32)),
  packet(65, 0, create),
  packet(1, 0, Buffer.alloc(31)),
  packet(1, 0, Buffer.alloc(33)),
  packet(1, 0, Buffer.alloc(32, 0xff)),
  packet(1, 4, write(4).subarray(0, 35)),
  packet(1, 4, Buffer.concat([write(4), Buffer.from([0])])),
  packet(1, 4, write(1024 * 1024 + 1)),
];
for (const [index, bytes] of seeds.entries())
  writeFileSync(join(root, `seed-${index}`), bytes);
