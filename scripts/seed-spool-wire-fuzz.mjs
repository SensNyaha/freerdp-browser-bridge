import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const root = resolve(process.argv[2] ?? 'build/fuzz/spool-wire-corpus');
mkdirSync(root, { recursive: true });
function header(op, length, serial, token, reply = false) {
  const b = Buffer.alloc(33);
  b[0] = reply ? 1 : 0;
  b.write('RPB1', 1);
  b.writeUInt16BE(1, 5);
  b.writeUInt16BE(op | (reply ? 0x8000 : 0), 7);
  b.writeUInt32BE(length, 9);
  b.writeBigUInt64BE(BigInt(serial), 17);
  b.writeBigUInt64BE(BigInt(token), 25);
  return b;
}
const queue = Buffer.from('Owned Ж日本語😀'),
  document = Buffer.from('freerdp-bridge-0123456789abcdef0123456789abcdef');
const body = Buffer.alloc(9);
body[0] = 2;
body.writeUInt16BE(queue.length, 1);
body.writeUInt16BE(document.length, 3);
const open = Buffer.concat([body, queue, document]);
const seeds = [
  open,
  header(1, open.length - 1, 1, 1),
  header(2, 65536, 2, 1),
  header(4, 0, 3, 1),
  header(5, 0, 4, 0),
  header(6, 16, 0, 0, true),
];
for (const op of [1, 2, 3, 4, 5, 6]) {
  const b = Buffer.alloc(17);
  b[0] = op + 2;
  if (op < 5) b.writeUInt32BE(41, 9);
  if (op === 2) b.writeUInt32BE(65536, 5);
  seeds.push(b);
}
for (const i of [0, 1, 2, 3, 4, 5, 8, 9, open.length - 1]) {
  const bad = Buffer.from(open);
  bad[i] ^= 255;
  seeds.push(bad);
}
const retired = Buffer.alloc(17);
retired[0] = 4;
retired.writeUInt32BE(2, 1);
retired.writeUInt32BE(41, 9);
retired.writeUInt32BE(1, 13);
seeds.push(retired);
for (const [index, bytes] of seeds.entries())
  writeFileSync(join(root, String(index)), bytes);
