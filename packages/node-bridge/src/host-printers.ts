import { ConfigError, type SessionCreate } from '@freerdp-bridge/config';
import {
  HOST_PRINTER_MAX_DEVICES,
  HOST_PRINTER_MAX_JOB_BYTES,
  HOST_PRINTER_MAX_TOTAL_BYTES,
  type HostPrinterDescriptor,
  type HostPrinterSelection,
} from '@freerdp-bridge/protocol';
import type { HostPrinterResourceSnapshot } from '@freerdp-bridge/protocol';
export type { HostPrinterSelection } from '@freerdp-bridge/protocol';

/** Public scalar printer supervision. It excludes helper PID and native error. */
export interface HostPrinterResourceDiagnostics {
  readonly activeJobs: number;
  readonly uncertainJobs: number;
  readonly backendRetained: number;
  readonly backendUncertain: number;
  readonly chargedBytes: number;
  readonly helperResourceState: 'supported' | 'unsupported' | 'unavailable';
  readonly helperWorkingSetBytes?: number;
  readonly helperCpuMicros?: number;
  readonly started: boolean;
  readonly retired: boolean;
  readonly joined: boolean;
  readonly forced: boolean;
}

/** Trusted deployment binding. A session selects only name, never queue/backend. */
export interface HostPrinterBinding {
  name: string;
  queue: string;
  driver: string;
}
export interface HostPrintersOptions {
  allow: readonly HostPrinterBinding[];
  maxActiveJobs?: number;
  maxJobBytes?: number;
  maxTotalBytes?: number;
}
export interface BrowserSpoolOptions
  extends Omit<HostPrintersOptions, 'allow'> {
  name: string;
  driver: string;
}
export interface HostPrintersPolicy {
  readonly allow: readonly Readonly<HostPrinterBinding>[];
  readonly maxActiveJobs: number;
  readonly maxJobBytes: number;
  readonly maxTotalBytes: number;
}
export type SelectedHostPrinter = HostPrinterDescriptor;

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
function name(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    value.trim() === value &&
    /^[A-Za-z0-9_ -]+$/.test(value)
  );
}
function uint(value: unknown, maximum: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= maximum
  );
}
function invalid(): never {
  throw new Error('Invalid host printer policy');
}

export function projectHostPrinterResourceDiagnostics(
  sample: HostPrinterResourceSnapshot,
): HostPrinterResourceDiagnostics {
  return Object.freeze({
    activeJobs: sample.activeJobs,
    uncertainJobs: sample.uncertainJobs,
    backendRetained: sample.backendRetained,
    backendUncertain: sample.backendUncertain,
    chargedBytes: sample.chargedBytes,
    helperResourceState: !sample.supported
      ? 'unsupported'
      : sample.sampleValid
        ? 'supported'
        : 'unavailable',
    ...(sample.supported && sample.sampleValid
      ? {
          helperWorkingSetBytes: sample.helperWorkingSetBytes,
          helperCpuMicros: sample.helperCpuMicros,
        }
      : {}),
    started: sample.started,
    retired: sample.retired,
    joined: sample.joined,
    forced: sample.forced,
  });
}

export function validateHostPrinterResourceDiagnostics(
  value: unknown,
): asserts value is HostPrinterResourceDiagnostics {
  const keys = [
    'activeJobs',
    'uncertainJobs',
    'backendRetained',
    'backendUncertain',
    'chargedBytes',
    'helperResourceState',
    'helperWorkingSetBytes',
    'helperCpuMicros',
    'started',
    'retired',
    'joined',
    'forced',
  ];
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== null &&
      Object.getPrototypeOf(value) !== Object.prototype) ||
    Reflect.ownKeys(value).some(
      (key) =>
        typeof key !== 'string' ||
        !keys.includes(key) ||
        !Object.getOwnPropertyDescriptor(value, key) ||
        !('value' in Object.getOwnPropertyDescriptor(value, key)!),
    )
  )
    throw new Error('Invalid host printer diagnostics');
  const sample = value as Record<string, unknown>;
  const counter = (item: unknown, maximum: number) =>
    typeof item === 'number' &&
    Number.isSafeInteger(item) &&
    item >= 0 &&
    item <= maximum;
  const state = sample.helperResourceState;
  const helperMetrics =
    state === 'supported'
      ? counter(sample.helperWorkingSetBytes, Number.MAX_SAFE_INTEGER) &&
        counter(sample.helperCpuMicros, Number.MAX_SAFE_INTEGER)
      : !Object.hasOwn(sample, 'helperWorkingSetBytes') &&
        !Object.hasOwn(sample, 'helperCpuMicros');
  if (
    !keys
      .filter(
        (key) => key !== 'helperWorkingSetBytes' && key !== 'helperCpuMicros',
      )
      .every((key) => Object.hasOwn(sample, key)) ||
    !counter(sample.activeJobs, HOST_PRINTER_MAX_DEVICES) ||
    !counter(sample.uncertainJobs, HOST_PRINTER_MAX_DEVICES) ||
    (sample.uncertainJobs as number) > (sample.activeJobs as number) ||
    !counter(sample.backendRetained, HOST_PRINTER_MAX_DEVICES) ||
    !counter(sample.backendUncertain, HOST_PRINTER_MAX_DEVICES) ||
    (sample.backendUncertain as number) > (sample.backendRetained as number) ||
    !counter(sample.chargedBytes, HOST_PRINTER_MAX_TOTAL_BYTES) ||
    !['supported', 'unsupported', 'unavailable'].includes(String(state)) ||
    !helperMetrics ||
    typeof sample.started !== 'boolean' ||
    typeof sample.retired !== 'boolean' ||
    typeof sample.joined !== 'boolean' ||
    typeof sample.forced !== 'boolean'
  )
    throw new Error('Invalid host printer diagnostics');
}

/** Resolve metadata/limits only. This function opens no printer or native worker. */
export function resolveHostPrintersPolicy(
  options: HostPrintersOptions,
): HostPrintersPolicy {
  if (
    !record(options, [
      'allow',
      'maxActiveJobs',
      'maxJobBytes',
      'maxTotalBytes',
    ]) ||
    !Array.isArray(options.allow) ||
    options.allow.length < 1 ||
    options.allow.length > 128
  )
    invalid();
  const maxActiveJobs =
    options.maxActiveJobs === undefined ? 16 : options.maxActiveJobs;
  const maxJobBytes =
    options.maxJobBytes === undefined ? 67108864 : options.maxJobBytes;
  const maxTotalBytes =
    options.maxTotalBytes === undefined ? 268435456 : options.maxTotalBytes;
  if (
    !uint(maxActiveJobs, HOST_PRINTER_MAX_DEVICES) ||
    !uint(maxJobBytes, HOST_PRINTER_MAX_JOB_BYTES) ||
    !uint(maxTotalBytes, HOST_PRINTER_MAX_TOTAL_BYTES) ||
    maxJobBytes > maxTotalBytes
  )
    invalid();
  const names = new Set<string>();
  const allow: Readonly<HostPrinterBinding>[] = [];
  for (const item of options.allow) {
    if (
      !record(item, ['name', 'queue', 'driver']) ||
      !name(item.name) ||
      !text(item.queue) ||
      !text(item.driver) ||
      item.driver.includes(':') ||
      names.has(item.name.toLowerCase())
    )
      invalid();
    names.add(item.name.toLowerCase());
    allow.push(
      Object.freeze({
        name: item.name,
        queue: item.queue,
        driver: item.driver,
      }),
    );
  }
  return Object.freeze({
    allow: Object.freeze(allow),
    maxActiveJobs,
    maxJobBytes,
    maxTotalBytes,
  });
}

export function resolveBrowserSpoolPolicy(
  options: BrowserSpoolOptions,
): HostPrintersPolicy {
  if (
    !record(options, [
      'name',
      'driver',
      'maxActiveJobs',
      'maxJobBytes',
      'maxTotalBytes',
    ])
  )
    invalid();
  const { name, driver, ...limits } = options;
  return resolveHostPrintersPolicy({
    ...limits,
    allow: [{ name, driver, queue: 'browser-spool' }],
  });
}

/** Select deployment aliases only. A valid selection is not a device-open grant. */
export function selectHostPrinters(
  config: SessionCreate,
  policy?: HostPrintersPolicy,
): HostPrinterSelection | undefined {
  const requested = config.redirection?.printers;
  if (requested === undefined) return;
  if (!Array.isArray(requested) || requested.length > HOST_PRINTER_MAX_DEVICES)
    throw new ConfigError();
  if (requested.length === 0) return;
  if (!policy) throw new ConfigError();
  let resolved: HostPrintersPolicy;
  try {
    resolved = resolveHostPrintersPolicy(policy);
  } catch {
    throw new ConfigError();
  }
  const names = new Set<string>();
  const printers: SelectedHostPrinter[] = [];
  let defaults = 0;
  for (const item of requested) {
    if (
      !record(item, ['mode', 'name', 'driver', 'default']) ||
      item.mode !== 'host' ||
      !name(item.name) ||
      names.has(item.name) ||
      (item.default !== undefined && typeof item.default !== 'boolean')
    )
      throw new ConfigError();
    const binding = resolved.allow.find(
      (allowed) => allowed.name === item.name,
    );
    if (
      !binding ||
      (item.driver !== undefined && item.driver !== binding.driver) ||
      (item.default === true && ++defaults > 1)
    )
      throw new ConfigError();
    names.add(item.name);
    printers.push(
      Object.freeze({
        ...binding,
        origin: 'bridge-host',
        isDefault: item.default === true,
      }),
    );
  }
  return Object.freeze({
    printers: Object.freeze(printers),
    maxActiveJobs: resolved.maxActiveJobs,
    maxJobBytes: resolved.maxJobBytes,
    maxTotalBytes: resolved.maxTotalBytes,
  });
}
