import { isUtf8 } from 'node:buffer';
import { ProtocolError } from './index.js';
import {
  HOST_PRINTER_MAX_BYTES,
  decodeHostPrinterSelection,
  encodeHostPrinterSelection,
  type HostPrinterSelection,
} from './host-printers.js';

export const HOST_PRINTER_CACHE_MAX_BLOB = 32768;
export const HOST_PRINTER_CACHE_MAX_NAME = 255;
export const HOST_PRINTER_CACHE_MAX_EVENT = 28 + 1024 + 2 * 512 + 32768;
export const HOST_PRINTER_CACHE_MAX_SEED = 16 + 16 * (16 + 255 + 32768);
export const HOST_PRINTER_CACHE_MAX_SETUP =
  16 + HOST_PRINTER_MAX_BYTES + HOST_PRINTER_CACHE_MAX_SEED;
export function encodeHostPrinterCachePrepare(timeoutMs: number): Buffer {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000)
    throw new ProtocolError();
  const bytes = Buffer.alloc(8);
  bytes.writeUInt16BE(1);
  bytes.writeUInt32BE(timeoutMs, 4);
  return bytes;
}
export interface HostPrinterCacheQueue {
  readonly id: number;
  readonly binding: number;
  readonly manual: boolean;
  readonly name: string;
  readonly config: Buffer;
}
export interface HostPrinterCacheSeed {
  readonly revision: bigint;
  readonly bindingCount: number;
  readonly queues: readonly HostPrinterCacheQueue[];
}
export type HostPrinterCacheEvent =
  | {
      readonly kind: 'add';
      readonly port: number;
      readonly name: string;
      readonly driver: string;
      readonly config: Buffer;
    }
  | { readonly kind: 'update'; readonly name: string; readonly config: Buffer }
  | { readonly kind: 'erase'; readonly name: string }
  | {
      readonly kind: 'rename';
      readonly name: string;
      readonly newName: string;
    };

/** Protocol queue identity, distinct from the immutable deployment alias/path. */
export function validPrinterCacheName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= HOST_PRINTER_CACHE_MAX_NAME &&
    Buffer.byteLength(value) <= HOST_PRINTER_CACHE_MAX_NAME &&
    !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value)
  );
}
function refuse(): never {
  throw new ProtocolError();
}
function unicode(bytes: Buffer): string {
  if (
    bytes.length < 4 ||
    bytes.length > 512 ||
    bytes.length % 2 ||
    bytes.readUInt16LE(bytes.length - 2)
  )
    refuse();
  for (let i = 0; i + 2 < bytes.length; i += 2) {
    const word = bytes.readUInt16LE(i);
    if (word < 32 || (word >= 127 && word <= 159)) refuse();
    if (word >= 0xd800 && word <= 0xdbff) {
      if (i + 4 >= bytes.length) refuse();
      const low = bytes.readUInt16LE(i + 2);
      if (low < 0xdc00 || low > 0xdfff) refuse();
      i += 2;
    } else if (word >= 0xdc00 && word <= 0xdfff) refuse();
  }
  const result = bytes.subarray(0, -2).toString('utf16le');
  if (!validPrinterCacheName(result)) refuse();
  return result;
}

/** No BLOB copy: caller must copy admitted bytes before wiping/reusing the packet. */
export function decodeHostPrinterCacheEvent(
  bytes: Buffer,
): HostPrinterCacheEvent {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 4 ||
    bytes.length > HOST_PRINTER_CACHE_MAX_EVENT
  )
    refuse();
  let offset = 4;
  const take = (size: number): Buffer => {
    if (size > bytes.length - offset) refuse();
    const part = bytes.subarray(offset, offset + size);
    offset += size;
    return part;
  };
  const word = (): number => take(4).readUInt32LE();
  const finish = <T extends HostPrinterCacheEvent>(value: T): T => {
    if (offset !== bytes.length) refuse();
    return value;
  };
  switch (bytes.readUInt32LE()) {
    case 1: {
      const portBytes = take(8);
      if (
        portBytes[0] !== 80 ||
        portBytes[1] !== 82 ||
        portBytes[2] !== 78 ||
        portBytes[5] ||
        portBytes[6] ||
        portBytes[7]
      )
        refuse();
      const tens = portBytes[3]! - 48,
        ones = portBytes[4]! - 48,
        port = tens * 10 + ones - 1;
      if (
        tens < 0 ||
        tens > 9 ||
        ones < 0 ||
        ones > 9 ||
        port < 0 ||
        port >= 16
      )
        refuse();
      const pnpLength = word(),
        driverLength = word(),
        nameLength = word(),
        configLength = word();
      if (
        pnpLength > 1024 ||
        driverLength > 512 ||
        nameLength > 512 ||
        configLength > HOST_PRINTER_CACHE_MAX_BLOB
      )
        refuse();
      take(pnpLength); // PnP is bounded but explicitly ignored, not used as a driver/path.
      const driver = unicode(take(driverLength)),
        name = unicode(take(nameLength));
      return finish({
        kind: 'add',
        port,
        name,
        driver,
        config: take(configLength),
      });
    }
    case 2: {
      const nameLength = word(),
        configLength = word();
      if (nameLength > 512 || configLength > HOST_PRINTER_CACHE_MAX_BLOB)
        refuse();
      const name = unicode(take(nameLength));
      return finish({ kind: 'update', name, config: take(configLength) });
    }
    case 3: {
      const nameLength = word();
      if (nameLength > 512) refuse();
      return finish({ kind: 'erase', name: unicode(take(nameLength)) });
    }
    case 4: {
      const oldLength = word(),
        newLength = word();
      if (oldLength > 512 || newLength > 512) refuse();
      return finish({
        kind: 'rename',
        name: unicode(take(oldLength)),
        newName: unicode(take(newLength)),
      });
    }
    default:
      return refuse();
  }
}

/** Strict name admission for private UTF8 snapshots; never replace malformed bytes. */
export function decodePrinterCacheName(bytes: Buffer): string {
  if (
    !Buffer.isBuffer(bytes) ||
    !bytes.length ||
    bytes.length > HOST_PRINTER_CACHE_MAX_NAME ||
    !isUtf8(bytes)
  )
    refuse();
  const value = bytes.toString('utf8');
  if (!validPrinterCacheName(value)) refuse();
  return value;
}

export function printerCacheNameKey(name: string): string {
  return name.replace(/[A-Z]/g, (char) => char.toLowerCase());
}
function object(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return false;
  return Reflect.ownKeys(value).every(
    (key) =>
      typeof key === 'string' &&
      keys.includes(key) &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'),
  );
}
function admittedSeed(seed: HostPrinterCacheSeed): number {
  if (
    !object(seed, ['revision', 'bindingCount', 'queues']) ||
    typeof seed.revision !== 'bigint' ||
    seed.revision < 1n ||
    seed.revision > 0xffffffffffffffffn ||
    !Number.isInteger(seed.bindingCount) ||
    seed.bindingCount < 1 ||
    seed.bindingCount > 16 ||
    !Array.isArray(seed.queues) ||
    seed.queues.length < seed.bindingCount ||
    seed.queues.length > 16
  )
    refuse();
  let size = 16;
  const ids = new Set<number>(),
    names = new Set<string>(),
    bases = Array<number>(seed.bindingCount).fill(0);
  for (const queue of seed.queues) {
    if (
      !object(queue, ['id', 'binding', 'manual', 'name', 'config']) ||
      typeof queue.id !== 'number' ||
      !Number.isInteger(queue.id) ||
      queue.id < 1 ||
      queue.id > 0xffffffff ||
      ids.has(queue.id) ||
      typeof queue.binding !== 'number' ||
      !Number.isInteger(queue.binding) ||
      queue.binding < 0 ||
      Object.is(queue.binding, -0) ||
      queue.binding >= seed.bindingCount ||
      typeof queue.manual !== 'boolean' ||
      !validPrinterCacheName(queue.name) ||
      !Buffer.isBuffer(queue.config) ||
      queue.config.length > HOST_PRINTER_CACHE_MAX_BLOB
    )
      refuse();
    const key = printerCacheNameKey(queue.name);
    if (names.has(key)) refuse();
    ids.add(queue.id);
    names.add(key);
    if (!queue.manual && ++bases[queue.binding]! !== 1) refuse();
    size += 16 + Buffer.byteLength(queue.name) + queue.config.length;
  }
  if (bases.some((count) => count !== 1) || size > HOST_PRINTER_CACHE_MAX_SEED)
    refuse();
  return size;
}
/** One bounded owned seed packet. No principal, physical queue or driver fields. */
export function encodeHostPrinterCacheSeed(seed: HostPrinterCacheSeed): Buffer {
  const size = admittedSeed(seed),
    bytes = Buffer.alloc(size);
  bytes.writeUInt16BE(1);
  bytes.writeUInt16BE(seed.queues.length, 2);
  bytes.writeUInt16BE(seed.bindingCount, 4);
  bytes.writeBigUInt64BE(seed.revision, 8);
  let offset = 16;
  for (const queue of seed.queues) {
    const name = Buffer.from(queue.name);
    bytes.writeUInt32BE(queue.id, offset);
    bytes.writeUInt16BE(queue.binding, offset + 4);
    bytes.writeUInt16BE(queue.manual ? 1 : 0, offset + 6);
    bytes.writeUInt16BE(name.length, offset + 8);
    bytes.writeUInt32BE(queue.config.length, offset + 12);
    offset += 16;
    name.copy(bytes, offset);
    offset += name.length;
    queue.config.copy(bytes, offset);
    offset += queue.config.length;
  }
  return bytes;
}
/** Names are owned strings; configs borrow the input until the receiver copies them. */
export function decodeHostPrinterCacheSeed(
  bytes: Buffer,
): HostPrinterCacheSeed {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 16 ||
    bytes.length > HOST_PRINTER_CACHE_MAX_SEED ||
    bytes.readUInt16BE() !== 1 ||
    bytes.readUInt16BE(6) !== 0
  )
    refuse();
  const count = bytes.readUInt16BE(2),
    bindingCount = bytes.readUInt16BE(4),
    revision = bytes.readBigUInt64BE(8);
  if (!count || count > 16 || !bindingCount || bindingCount > count) refuse();
  const queues: HostPrinterCacheQueue[] = [];
  let offset = 16;
  for (let index = 0; index < count; index++) {
    if (bytes.length - offset < 16) refuse();
    const id = bytes.readUInt32BE(offset),
      binding = bytes.readUInt16BE(offset + 4),
      flags = bytes.readUInt16BE(offset + 6);
    const nameLength = bytes.readUInt16BE(offset + 8),
      configLength = bytes.readUInt32BE(offset + 12);
    if (
      flags > 1 ||
      bytes.readUInt16BE(offset + 10) ||
      nameLength < 1 ||
      nameLength > 255 ||
      configLength > HOST_PRINTER_CACHE_MAX_BLOB ||
      nameLength + configLength > bytes.length - offset - 16
    )
      refuse();
    offset += 16;
    const name = decodePrinterCacheName(
      bytes.subarray(offset, offset + nameLength),
    );
    offset += nameLength;
    const config = bytes.subarray(offset, offset + configLength);
    offset += configLength;
    queues.push({ id, binding, manual: flags === 1, name, config });
  }
  if (offset !== bytes.length) refuse();
  const seed = { revision, bindingCount, queues };
  admittedSeed(seed);
  return seed;
}

export function encodeHostPrinterCacheSetup(
  selection: HostPrinterSelection,
  seed: Buffer,
): Buffer {
  const selected = encodeHostPrinterSelection(selection);
  try {
    const cached = decodeHostPrinterCacheSeed(seed);
    if (selection.printers.length !== cached.bindingCount) refuse();
    const bytes = Buffer.alloc(16 + selected.length + seed.length);
    bytes.writeUInt16BE(1);
    bytes.writeUInt32BE(selected.length, 4);
    bytes.writeUInt32BE(seed.length, 8);
    selected.copy(bytes, 16);
    seed.copy(bytes, 16 + selected.length);
    return bytes;
  } finally {
    selected.fill(0);
  }
}
export function decodeHostPrinterCacheSetup(bytes: Buffer): {
  selection: HostPrinterSelection;
  seed: HostPrinterCacheSeed;
} {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 84 ||
    bytes.length > HOST_PRINTER_CACHE_MAX_SETUP ||
    bytes.readUInt16BE() !== 1 ||
    bytes.readUInt16BE(2) ||
    bytes.readUInt32BE(12)
  )
    refuse();
  const selectionBytes = bytes.readUInt32BE(4),
    seedBytes = bytes.readUInt32BE(8);
  if (
    selectionBytes < 35 ||
    selectionBytes > HOST_PRINTER_MAX_BYTES ||
    seedBytes < 33 ||
    seedBytes > HOST_PRINTER_CACHE_MAX_SEED ||
    selectionBytes + seedBytes !== bytes.length - 16
  )
    refuse();
  const selection = decodeHostPrinterSelection(
    bytes.subarray(16, 16 + selectionBytes),
  );
  const seed = decodeHostPrinterCacheSeed(bytes.subarray(16 + selectionBytes));
  if (selection.printers.length !== seed.bindingCount) refuse();
  return { selection, seed };
}
export function encodeHostPrinterCacheReceipt(
  status: number,
  revision: bigint,
): Buffer {
  if (
    !Number.isInteger(status) ||
    status < 0 ||
    Object.is(status, -0) ||
    status > 3 ||
    typeof revision !== 'bigint' ||
    revision < 0n ||
    revision > 0xffffffffffffffffn
  )
    refuse();
  const bytes = Buffer.alloc(16);
  bytes.writeUInt16BE(1);
  bytes.writeUInt16BE(status, 2);
  bytes.writeBigUInt64BE(revision, 8);
  return bytes;
}
export function decodeHostPrinterCacheReceipt(
  bytes: Buffer,
  maximumStatus = 3,
): { status: number; revision: bigint } {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length !== 16 ||
    bytes.readUInt16BE() !== 1 ||
    bytes.readUInt32BE(4) ||
    !Number.isInteger(maximumStatus) ||
    maximumStatus < 0 ||
    maximumStatus > 3
  )
    refuse();
  const status = bytes.readUInt16BE(2);
  if (status > maximumStatus) refuse();
  return { status, revision: bytes.readBigUInt64BE(8) };
}
