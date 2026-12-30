import { ConfigError, type SessionCreate } from '@freerdp-bridge/config';
import {
  MAX_HOST_DRIVES,
  MAX_HOST_DRIVE_PATH_BYTES,
  hostDriveDescriptors,
  ProtocolError,
  type HostDriveDescriptor,
} from '@freerdp-bridge/protocol';

export interface HostDriveBinding {
  readonly name: string;
  readonly path: string;
  readonly readOnly?: boolean;
}
export interface HostDriveOptions {
  readonly allow: readonly HostDriveBinding[];
}
export type SelectedHostDrive = HostDriveDescriptor;

function invalid(): never {
  throw new ConfigError();
}
function validHostDrivePath(path: string): boolean {
  if (process.platform === 'win32')
    return /^[A-Za-z]:\\/.test(path) && !path.includes('/');
  return path.startsWith('/');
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
function slots(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || !value.length || value.length > maximum)
    invalid();
  const items = [];
  for (let i = 0; i < value.length; ++i) {
    const slot = Object.getOwnPropertyDescriptor(value, i);
    if (!slot || !Object.hasOwn(slot, 'value')) invalid();
    items.push(slot.value);
  }
  return items;
}

/** Trusted host volume aliases; paths never enter session JSON or diagnostics. */
export function resolveHostDrivesPolicy(
  options: HostDriveOptions,
): readonly HostDriveDescriptor[] {
  const root = record(options, ['allow']);
  const allow = slots(root.allow, MAX_HOST_DRIVES).map((item) => {
    const binding = record(item, ['name', 'path', 'readOnly']);
    if (
      typeof binding.name !== 'string' ||
      typeof binding.path !== 'string' ||
      !binding.path.length ||
      binding.path.length > MAX_HOST_DRIVE_PATH_BYTES ||
      Buffer.byteLength(binding.path, 'utf8') > MAX_HOST_DRIVE_PATH_BYTES ||
      /[\u0000-\u001f\u007f]/.test(binding.path) ||
      !validHostDrivePath(binding.path) ||
      /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(binding.path) ||
      (binding.readOnly !== undefined && typeof binding.readOnly !== 'boolean')
    )
      invalid();
    return {
      name: binding.name,
      path: binding.path,
      readOnly: binding.readOnly === true,
    };
  });
  try {
    return Object.freeze(hostDriveDescriptors(allow));
  } catch (error) {
    if (error instanceof ProtocolError) invalid();
    throw error;
  }
}

/** Resolve only explicitly requested trusted aliases; effective read-only is monotonic. */
export function selectHostDrives(
  config: SessionCreate,
  policy?: readonly HostDriveDescriptor[],
): readonly SelectedHostDrive[] | undefined {
  const drives = config.redirection?.drives;
  if (drives === undefined) return;
  if (!Array.isArray(drives) || drives.length > 32) invalid();
  const selected: HostDriveDescriptor[] = [];
  const folded = new Set<string>();
  for (let index = 0; index < drives.length; ++index) {
    const slot = Object.getOwnPropertyDescriptor(drives, index);
    if (!slot || !Object.hasOwn(slot, 'value')) invalid();
    const entry = record(slot.value, ['name', 'source', 'readOnly']);
    const rawSource = entry.source;
    if (!rawSource || typeof rawSource !== 'object' || Array.isArray(rawSource))
      invalid();
    const kind = (rawSource as Record<string, unknown>).kind;
    if (kind === 'host-path') invalid();
    if (kind === 'session-sandbox') {
      record(rawSource, ['kind', 'subdir']);
      continue;
    }
    if (kind !== 'host-drive') invalid();
    const source = record(rawSource, ['kind']);
    if (source.kind !== 'host-drive') invalid();
    if (!policy) invalid();
    if (
      typeof entry.name !== 'string' ||
      (entry.readOnly !== undefined && typeof entry.readOnly !== 'boolean')
    )
      invalid();
    const alias = entry.name;
    if (folded.has(alias.toLowerCase())) invalid();
    const binding = policy.find((allowed) => allowed.name === alias);
    if (!binding) invalid();
    folded.add(alias.toLowerCase());
    selected.push({
      name: binding.name,
      path: binding.path,
      readOnly: binding.readOnly || entry.readOnly === true,
    });
  }
  if (!selected.length) return undefined;
  try {
    return Object.freeze(hostDriveDescriptors(selected));
  } catch (error) {
    if (error instanceof ProtocolError) invalid();
    throw error;
  }
}
