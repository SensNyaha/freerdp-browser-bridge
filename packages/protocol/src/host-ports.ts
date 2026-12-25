import { ProtocolError } from './index.js';

export const MAX_PORT_NAME_BYTES = 64;
export const MAX_PORT_PATH_BYTES = 1024;
export const MAX_PORTS = 16;
const NAME_PATTERN = /^[A-Za-z0-9_ -]+$/;
const DRIVERS = ['Serial', 'SerCx', 'SerCx2'] as const;

export type SerialDriver = (typeof DRIVERS)[number];

export interface HostSerialDescriptor {
  readonly name: string;
  readonly path: string;
  readonly driver?: SerialDriver;
  readonly permissive?: boolean;
}

export interface HostParallelDescriptor {
  readonly name: string;
  readonly path: string;
}

function text(value: unknown, maximum: number): string {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > maximum ||
    value.includes('\0')
  )
    throw new ProtocolError();
  const bytes = Buffer.from(value, 'utf8');
  if (
    bytes.length > maximum ||
    new TextDecoder('utf-8', { fatal: true }).decode(bytes) !== value
  )
    throw new ProtocolError();
  return value;
}

function portName(value: unknown): string {
  const name = text(value, MAX_PORT_NAME_BYTES);
  if (!NAME_PATTERN.test(name) || name.trim() !== name)
    throw new ProtocolError();
  return name;
}

function portPath(value: unknown): string {
  return text(value, MAX_PORT_PATH_BYTES);
}

function descriptors<T extends { name: string }>(
  value: unknown,
  validate: (item: Record<string, unknown>) => T,
): T[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_PORTS)
    throw new ProtocolError();
  const folded = new Set<string>();
  const result: T[] = [];
  for (let i = 0; i < value.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(value, i);
    if (!slot || !Object.hasOwn(slot, 'value')) throw new ProtocolError();
    const item: unknown = slot.value;
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new ProtocolError();
    const prototype = Object.getPrototypeOf(item);
    if (prototype !== null && prototype !== Object.prototype)
      throw new ProtocolError();
    const fields: Record<string, unknown> = Object.create(null);
    for (const key of Reflect.ownKeys(item)) {
      if (
        key !== 'name' &&
        key !== 'path' &&
        key !== 'driver' &&
        key !== 'permissive'
      )
        throw new ProtocolError();
      const field = Object.getOwnPropertyDescriptor(item, key);
      if (!field?.enumerable || !Object.hasOwn(field, 'value'))
        throw new ProtocolError();
      fields[key] = field.value;
    }
    const descriptor = validate(fields);
    const name = descriptor.name;
    if (folded.has(name.toLowerCase())) throw new ProtocolError();
    folded.add(name.toLowerCase());
    result.push(Object.freeze(descriptor));
  }
  return result;
}

export function hostSerialDescriptors(value: unknown): HostSerialDescriptor[] {
  return descriptors<HostSerialDescriptor>(value, (candidate) => {
    const driver = candidate.driver;
    if (
      driver !== undefined &&
      (typeof driver !== 'string' || !DRIVERS.includes(driver as SerialDriver))
    )
      throw new ProtocolError();
    const permissive = candidate.permissive;
    if (permissive !== undefined && typeof permissive !== 'boolean')
      throw new ProtocolError();
    return {
      name: portName(candidate.name),
      path: portPath(candidate.path),
      ...(driver === undefined ? {} : { driver: driver as SerialDriver }),
      ...(permissive === undefined ? {} : { permissive }),
    };
  });
}

export function hostParallelDescriptors(
  value: unknown,
): HostParallelDescriptor[] {
  return descriptors<HostParallelDescriptor>(value, (candidate) => {
    if ('driver' in candidate || 'permissive' in candidate)
      throw new ProtocolError();
    return {
      name: portName(candidate.name),
      path: portPath(candidate.path),
    };
  });
}
