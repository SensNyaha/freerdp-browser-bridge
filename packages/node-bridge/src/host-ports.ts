import { ConfigError, type SessionCreate } from '@freerdp-bridge/config';
import {
  MAX_PORT_NAME_BYTES,
  MAX_PORTS,
  hostSerialDescriptors,
  hostParallelDescriptors,
  ProtocolError,
  type HostSerialDescriptor,
  type HostParallelDescriptor,
} from '@freerdp-bridge/protocol';

export interface HostSerialBinding {
  readonly name: string;
  readonly path: string;
  readonly driver?: 'Serial' | 'SerCx' | 'SerCx2';
  readonly permissive?: boolean;
}
export interface HostParallelBinding {
  readonly name: string;
  readonly path: string;
}
export interface HostSerialOptions {
  readonly allow: readonly HostSerialBinding[];
}
export interface HostParallelOptions {
  readonly allow: readonly HostParallelBinding[];
}
export type SelectedHostSerial = HostSerialDescriptor;
export type SelectedHostParallel = HostParallelDescriptor;

const NAME_PATTERN = /^[A-Za-z0-9_ -]+$/;

function invalid(): never {
  throw new ConfigError();
}
function record(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) invalid();
  const fields: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keys.includes(key)) invalid();
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) invalid();
    fields[key] = field.value;
  }
  return fields;
}
function requests(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > MAX_PORTS) invalid();
  const items = [];
  for (let i = 0; i < value.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(value, i);
    if (!slot || !Object.hasOwn(slot, 'value')) invalid();
    items.push(record(slot.value, keys));
  }
  return items;
}
function name(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > MAX_PORT_NAME_BYTES ||
    value.trim() !== value ||
    !NAME_PATTERN.test(value)
  )
    invalid();
  return value;
}
function resolvePolicy<T>(
  options: unknown,
  descriptors: (allow: unknown) => T[],
): readonly T[] {
  try {
    return Object.freeze(descriptors(record(options, ['allow']).allow));
  } catch (error) {
    if (error instanceof ProtocolError) invalid();
    throw error;
  }
}

export function resolveHostSerialPolicy(
  options: HostSerialOptions,
): readonly HostSerialDescriptor[] {
  return resolvePolicy(options, hostSerialDescriptors);
}

export function resolveHostParallelPolicy(
  options: HostParallelOptions,
): readonly HostParallelDescriptor[] {
  return resolvePolicy(options, hostParallelDescriptors);
}

/** Select deployment aliases only; a valid selection is not a device-open grant. */
export function selectHostSerial(
  config: SessionCreate,
  policy?: readonly HostSerialDescriptor[],
): readonly SelectedHostSerial[] | undefined {
  const requested = config.redirection?.serial;
  if (requested === undefined) return;
  if (Array.isArray(requested) && !requested.length) return;
  if (!policy) throw new ConfigError();
  const resolved: HostSerialDescriptor[] = [];
  const folded = new Set<string>();
  for (const item of requests(requested, ['name', 'driver', 'permissive'])) {
    const alias = name(item.name);
    if (folded.has(alias.toLowerCase())) invalid();
    const binding = policy.find((allowed) => allowed.name === alias);
    if (!binding) throw new ConfigError();
    if (
      item.driver !== undefined &&
      (typeof item.driver !== 'string' || item.driver !== binding.driver)
    )
      throw new ConfigError();
    if (
      item.permissive !== undefined &&
      (typeof item.permissive !== 'boolean' ||
        item.permissive !== binding.permissive)
    )
      throw new ConfigError();
    folded.add(alias.toLowerCase());
    resolved.push(Object.freeze({ ...binding }));
  }
  return Object.freeze(resolved);
}

export function selectHostParallel(
  config: SessionCreate,
  policy?: readonly HostParallelDescriptor[],
): readonly SelectedHostParallel[] | undefined {
  const requested = config.redirection?.parallel;
  if (requested === undefined) return;
  if (Array.isArray(requested) && !requested.length) return;
  if (!policy) throw new ConfigError();
  const resolved: HostParallelDescriptor[] = [];
  const folded = new Set<string>();
  for (const item of requests(requested, ['name'])) {
    const alias = name(item.name);
    if (folded.has(alias.toLowerCase())) invalid();
    const binding = policy.find((allowed) => allowed.name === alias);
    if (!binding) throw new ConfigError();
    folded.add(alias.toLowerCase());
    resolved.push(Object.freeze({ name: binding.name, path: binding.path }));
  }
  return Object.freeze(resolved);
}

export function hostPortsSelection(
  serial: readonly SelectedHostSerial[] | undefined,
  parallel: readonly SelectedHostParallel[] | undefined,
): { serial: HostSerialDescriptor[]; parallel: HostParallelDescriptor[] } {
  if (!serial?.length && !parallel?.length) throw new ConfigError();
  try {
    return {
      serial: serial?.length ? hostSerialDescriptors(serial) : [],
      parallel: parallel?.length ? hostParallelDescriptors(parallel) : [],
    };
  } catch (error) {
    if (error instanceof ProtocolError) invalid();
    throw error;
  }
}
