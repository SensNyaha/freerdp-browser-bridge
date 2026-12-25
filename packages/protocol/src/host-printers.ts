import { isUtf8 } from 'node:buffer';
import { ProtocolError } from './index.js';

export const HOST_PRINTER_MAX_DEVICES = 16;
export const HOST_PRINTER_MAX_BYTES = 16384;
export const HOST_PRINTER_MAX_JOB_BYTES = 1073741824;
export const HOST_PRINTER_MAX_TOTAL_BYTES = 4294967296;
export interface HostPrinterDescriptor {
  readonly name: string;
  readonly queue: string;
  readonly driver: string;
  readonly origin: 'bridge-host';
  readonly isDefault: boolean;
}
export interface HostPrinterSelection {
  readonly printers: readonly HostPrinterDescriptor[];
  readonly maxActiveJobs: number;
  readonly maxJobBytes: number;
  readonly maxTotalBytes: number;
}
function refuse(): never {
  throw new ProtocolError();
}
function record(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) return false;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keys.includes(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) return false;
  }
  return true;
}
function uint(value: unknown, maximum: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= maximum
  );
}
function text(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 255 &&
    value.trim().length > 0 &&
    Buffer.byteLength(value) <= 255 &&
    !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value)
  );
}
function alias(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    value.trim() === value &&
    /^[A-Za-z0-9_ -]+$/.test(value)
  );
}
function limits(jobs: unknown, job: unknown, total: unknown): boolean {
  return (
    uint(jobs, HOST_PRINTER_MAX_DEVICES) &&
    uint(job, HOST_PRINTER_MAX_JOB_BYTES) &&
    uint(total, HOST_PRINTER_MAX_TOTAL_BYTES) &&
    job <= total
  );
}
function admittedSize(value: HostPrinterSelection): number {
  if (
    !record(value, [
      'printers',
      'maxActiveJobs',
      'maxJobBytes',
      'maxTotalBytes',
    ]) ||
    !Array.isArray(value.printers) ||
    !value.printers.length ||
    value.printers.length > HOST_PRINTER_MAX_DEVICES ||
    !limits(value.maxActiveJobs, value.maxJobBytes, value.maxTotalBytes)
  )
    refuse();
  let size = 24,
    defaults = 0;
  const names = new Set<string>();
  for (const printer of value.printers) {
    if (
      !record(printer, ['name', 'queue', 'driver', 'origin', 'isDefault']) ||
      !alias(printer.name) ||
      !text(printer.queue) ||
      !text(printer.driver) ||
      printer.driver.includes(':') ||
      printer.origin !== 'bridge-host' ||
      typeof printer.isDefault !== 'boolean' ||
      names.has(printer.name.toLowerCase()) ||
      (printer.isDefault && ++defaults > 1)
    )
      refuse();
    names.add(printer.name.toLowerCase());
    size +=
      8 +
      Buffer.byteLength(printer.name) +
      Buffer.byteLength(printer.queue) +
      Buffer.byteLength(printer.driver);
    if (size > HOST_PRINTER_MAX_BYTES) refuse();
  }
  return size;
}
/** Metadata grammar only: no RWI1 command/capability activation or device access. */
export function encodeHostPrinterSelection(
  value: HostPrinterSelection,
): Buffer {
  const size = admittedSize(value),
    bytes = Buffer.alloc(size);
  bytes.writeUInt16BE(1, 0);
  bytes.writeUInt16BE(value.printers.length, 2);
  bytes.writeUInt16BE(value.maxActiveJobs, 4);
  bytes.writeBigUInt64BE(BigInt(value.maxJobBytes), 8);
  bytes.writeBigUInt64BE(BigInt(value.maxTotalBytes), 16);
  let offset = 24;
  for (const printer of value.printers) {
    const parts = [printer.name, printer.queue, printer.driver];
    for (let n = 0; n < parts.length; n++)
      bytes.writeUInt16BE(Buffer.byteLength(parts[n]!), offset + n * 2);
    bytes.writeUInt16BE(printer.isDefault ? 1 : 0, offset + 6);
    offset += 8;
    for (const part of parts) offset += bytes.write(part, offset, 'utf8');
  }
  return bytes;
}
export function decodeHostPrinterSelection(
  bytes: Buffer,
): HostPrinterSelection {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 35 ||
    bytes.length > HOST_PRINTER_MAX_BYTES ||
    bytes.readUInt16BE(0) !== 1 ||
    bytes.readUInt16BE(6) !== 0
  )
    refuse();
  const count = bytes.readUInt16BE(2),
    maxActiveJobs = bytes.readUInt16BE(4),
    maxJobBytes = Number(bytes.readBigUInt64BE(8)),
    maxTotalBytes = Number(bytes.readBigUInt64BE(16));
  if (
    !uint(count, HOST_PRINTER_MAX_DEVICES) ||
    !limits(maxActiveJobs, maxJobBytes, maxTotalBytes)
  )
    refuse();
  let offset = 24;
  const printers: HostPrinterDescriptor[] = [];
  for (let n = 0; n < count; n++) {
    if (bytes.length - offset < 8) refuse();
    const lengths = [
        bytes.readUInt16BE(offset),
        bytes.readUInt16BE(offset + 2),
        bytes.readUInt16BE(offset + 4),
      ] as const,
      flags = bytes.readUInt16BE(offset + 6);
    if (
      !uint(lengths[0], 64) ||
      !uint(lengths[1], 255) ||
      !uint(lengths[2], 255) ||
      flags > 1
    )
      refuse();
    offset += 8;
    if (lengths[0] + lengths[1] + lengths[2] > bytes.length - offset) refuse();
    const parts: string[] = [];
    for (const length of lengths) {
      const part = bytes.subarray(offset, offset + length);
      if (!isUtf8(part)) refuse();
      parts.push(part.toString('utf8'));
      offset += length;
    }
    printers.push({
      name: parts[0]!,
      queue: parts[1]!,
      driver: parts[2]!,
      origin: 'bridge-host',
      isDefault: flags === 1,
    });
  }
  if (offset !== bytes.length) refuse();
  const result = { printers, maxActiveJobs, maxJobBytes, maxTotalBytes };
  admittedSize(result);
  return result;
}
