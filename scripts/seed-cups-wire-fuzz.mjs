import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const root = resolve(process.argv[2] ?? 'build/fuzz/cups-wire-corpus');
mkdirSync(root, { recursive: true });
function field(tag, name, value) {
  const n = Buffer.from(name),
    v = Buffer.isBuffer(value) ? value : Buffer.from(value);
  const h = Buffer.alloc(3),
    len = Buffer.alloc(2);
  h[0] = tag;
  h.writeUInt16BE(n.length, 1);
  len.writeUInt16BE(v.length);
  return Buffer.concat([h, n, len, v]);
}
function integer(value) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(value);
  return b;
}
const prefix = Buffer.from('020000000000000101', 'hex');
const base = Buffer.concat([
  prefix,
  field(0x47, 'attributes-charset', 'utf-8'),
  field(0x48, 'attributes-natural-language', 'en'),
  Buffer.from([2]),
]);
const identity = Buffer.concat([
  field(0x21, 'job-id', integer(41)),
  field(0x23, 'job-state', integer(4)),
  field(0x42, 'job-name', 'Owned marker'),
  field(0x45, 'job-uuid', 'urn:uuid:01234567-89ab-cdef-0123-456789abcdef'),
  field(0x45, 'job-printer-uri', 'ipp://localhost/printers/Owned'),
]);
const good = Buffer.concat([base, identity, Buffer.from([3])]);
const seeds = [
  good,
  Buffer.concat([
    base,
    field(0x21, 'job-id', integer(41)),
    field(0x21, 'job-id', integer(41)),
    Buffer.from([3]),
  ]),
  Buffer.concat([
    base,
    field(0x42, 'unknown', 'x'.repeat(1025)),
    Buffer.from([3]),
  ]),
  good.subarray(0, -1),
  Buffer.concat([good, Buffer.from([0])]),
  Buffer.concat([
    base,
    field(0x45, 'job-uuid', 'urn:uuid:bad'),
    Buffer.from([3]),
  ]),
];
for (const offset of [0, 1, 4, 7, 10, 11, 30, 31]) {
  const bad = Buffer.from(good);
  bad[offset] ^= 255;
  seeds.push(bad);
}
for (const [index, bytes] of seeds.entries())
  writeFileSync(join(root, `seed-${index}`), bytes);
