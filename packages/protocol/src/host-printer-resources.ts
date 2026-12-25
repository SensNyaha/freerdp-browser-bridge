import { ProtocolError } from './index.js';

export const HOST_PRINTER_RESOURCE_SNAPSHOT_BYTES = 52;
export const HOST_PRINTER_RESOURCE_MAX_COUNTER = Number.MAX_SAFE_INTEGER;

/** Private native-to-Node printer state. Helper PID/error are never public diagnostics. */
export interface HostPrinterResourceSnapshot {
  readonly sequence: bigint;
  readonly activeJobs: number;
  readonly uncertainJobs: number;
  readonly backendRetained: number;
  readonly backendUncertain: number;
  readonly chargedBytes: number;
  readonly helperPid: number;
  readonly resourceError: number;
  readonly helperWorkingSetBytes: number;
  readonly helperCpuMicros: number;
  readonly supported: boolean;
  readonly sampleValid: boolean;
  readonly started: boolean;
  readonly retired: boolean;
  readonly joined: boolean;
  readonly forced: boolean;
}

const uint = (value: unknown, maximum: number) =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= maximum;
const record = (value: unknown): value is HostPrinterResourceSnapshot => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) return false;
  const keys = [
    'sequence',
    'activeJobs',
    'uncertainJobs',
    'backendRetained',
    'backendUncertain',
    'chargedBytes',
    'helperPid',
    'resourceError',
    'helperWorkingSetBytes',
    'helperCpuMicros',
    'supported',
    'sampleValid',
    'started',
    'retired',
    'joined',
    'forced',
  ];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keys.includes(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) return false;
  }
  return keys.every((key) => Object.hasOwn(value, key));
};
function admitted(
  value: unknown,
): asserts value is HostPrinterResourceSnapshot {
  if (
    !record(value) ||
    typeof value.sequence !== 'bigint' ||
    value.sequence < 0n ||
    value.sequence > 0xffffffffffffffffn ||
    !uint(value.activeJobs, 16) ||
    !uint(value.uncertainJobs, value.activeJobs) ||
    !uint(value.backendRetained, 16) ||
    !uint(value.backendUncertain, value.backendRetained) ||
    !uint(value.chargedBytes, 4294967296) ||
    !uint(value.helperPid, 0xffffffff) ||
    !uint(value.resourceError, 0xffffffff) ||
    !uint(value.helperWorkingSetBytes, HOST_PRINTER_RESOURCE_MAX_COUNTER) ||
    !uint(value.helperCpuMicros, HOST_PRINTER_RESOURCE_MAX_COUNTER) ||
    typeof value.supported !== 'boolean' ||
    typeof value.sampleValid !== 'boolean' ||
    typeof value.started !== 'boolean' ||
    typeof value.retired !== 'boolean' ||
    typeof value.joined !== 'boolean' ||
    typeof value.forced !== 'boolean'
  )
    throw new ProtocolError();
  if (value.sequence === 0n) {
    if (
      value.activeJobs ||
      value.uncertainJobs ||
      value.backendRetained ||
      value.backendUncertain ||
      value.chargedBytes ||
      value.helperPid ||
      value.resourceError ||
      value.helperWorkingSetBytes ||
      value.helperCpuMicros ||
      value.supported ||
      value.sampleValid ||
      value.started ||
      value.retired ||
      value.joined ||
      value.forced
    )
      throw new ProtocolError();
    return;
  }
  if (
    (!value.supported &&
      (value.backendRetained ||
        value.backendUncertain ||
        value.helperPid ||
        value.resourceError ||
        value.helperWorkingSetBytes ||
        value.helperCpuMicros ||
        value.sampleValid ||
        value.started ||
        value.retired ||
        value.joined ||
        value.forced)) ||
    (value.sampleValid && (!value.supported || value.resourceError)) ||
    (value.supported && !value.sampleValid && !value.resourceError)
  )
    throw new ProtocolError();
}

/** Fixed-size private snapshot, with every field checked before exposure. */
export function encodeHostPrinterResourceSnapshot(
  value: HostPrinterResourceSnapshot,
): Buffer {
  admitted(value);
  const bytes = Buffer.alloc(HOST_PRINTER_RESOURCE_SNAPSHOT_BYTES);
  bytes.writeBigUInt64BE(value.sequence, 0);
  bytes.writeUInt16BE(value.activeJobs, 8);
  bytes.writeUInt16BE(value.uncertainJobs, 10);
  bytes.writeUInt16BE(value.backendRetained, 12);
  bytes.writeUInt16BE(value.backendUncertain, 14);
  bytes.writeBigUInt64BE(BigInt(value.chargedBytes), 16);
  bytes.writeUInt32BE(value.helperPid, 24);
  bytes.writeUInt32BE(value.resourceError, 28);
  bytes.writeBigUInt64BE(BigInt(value.helperWorkingSetBytes), 32);
  bytes.writeBigUInt64BE(BigInt(value.helperCpuMicros), 40);
  bytes.writeUInt16BE(
    (value.supported ? 1 : 0) |
      (value.sampleValid ? 2 : 0) |
      (value.started ? 4 : 0) |
      (value.retired ? 8 : 0) |
      (value.joined ? 16 : 0) |
      (value.forced ? 32 : 0),
    48,
  );
  return bytes;
}

export function decodeHostPrinterResourceSnapshot(
  bytes: Buffer,
): HostPrinterResourceSnapshot {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length !== HOST_PRINTER_RESOURCE_SNAPSHOT_BYTES ||
    bytes.readUInt16BE(50) !== 0 ||
    (bytes.readUInt16BE(48) & ~63) !== 0
  )
    throw new ProtocolError();
  const flags = bytes.readUInt16BE(48);
  const result: HostPrinterResourceSnapshot = {
    sequence: bytes.readBigUInt64BE(0),
    activeJobs: bytes.readUInt16BE(8),
    uncertainJobs: bytes.readUInt16BE(10),
    backendRetained: bytes.readUInt16BE(12),
    backendUncertain: bytes.readUInt16BE(14),
    chargedBytes: Number(bytes.readBigUInt64BE(16)),
    helperPid: bytes.readUInt32BE(24),
    resourceError: bytes.readUInt32BE(28),
    helperWorkingSetBytes: Number(bytes.readBigUInt64BE(32)),
    helperCpuMicros: Number(bytes.readBigUInt64BE(40)),
    supported: Boolean(flags & 1),
    sampleValid: Boolean(flags & 2),
    started: Boolean(flags & 4),
    retired: Boolean(flags & 8),
    joined: Boolean(flags & 16),
    forced: Boolean(flags & 32),
  };
  admitted(result);
  return result;
}
