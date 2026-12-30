import { ProtocolError } from './index.js';
import { validFileName } from './files.js';

export const MAX_HOST_DRIVES = 8;
export const MAX_HOST_DRIVE_PATH_BYTES = 1024;
const DOS_NAME_BYTES = 7;

export interface HostDriveDescriptor {
  readonly name: string;
  readonly path: string;
  readonly readOnly: boolean;
}

function text(value: unknown, maximum: number): string {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > maximum ||
    value.includes('\0') ||
    /[\u0000-\u001f\u007f]/.test(value)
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

/** Simple Unicode range folding matched by the native decoder for path uniqueness. */
function foldHostPath(value: string): string {
  let result = '';
  for (const character of value) {
    let codePoint = character.codePointAt(0)!;
    if (codePoint >= 0x41 && codePoint <= 0x5a) codePoint += 32;
    else if (
      (codePoint >= 0x00c0 && codePoint <= 0x00d6) ||
      (codePoint >= 0x00d8 && codePoint <= 0x00de)
    )
      codePoint += 32;
    else if (
      (codePoint >= 0x0391 && codePoint <= 0x03a1) ||
      (codePoint >= 0x03a3 && codePoint <= 0x03ab)
    )
      codePoint += 32;
    else if (codePoint >= 0x0410 && codePoint <= 0x042f) codePoint += 32;
    else if (codePoint >= 0x0400 && codePoint <= 0x040f) codePoint += 80;
    result += String.fromCodePoint(codePoint);
  }
  return result;
}

function validHostDrivePath(path: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  const windows = /^[A-Za-z]:\\/.test(path);
  if (windows) {
    if (path.includes('/')) return false;
  } else if (!path.startsWith('/')) {
    return false;
  }
  return !path
    .split(/[\\/]/)
    .some((component) => component === '.' || component === '..');
}

/** Trusted deployment policy descriptors; session JSON never supplies paths. */
export function hostDriveDescriptors(value: unknown): HostDriveDescriptor[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_HOST_DRIVES)
    throw new ProtocolError();
  const foldedNames = new Set<string>();
  const foldedDash = new Set<string>();
  const foldedPaths = new Set<string>();
  const result: HostDriveDescriptor[] = [];
  for (let i = 0; i < value.length; ++i) {
    const slot = Object.getOwnPropertyDescriptor(value, i);
    if (!slot || !Object.hasOwn(slot, 'value')) throw new ProtocolError();
    const item = slot.value as unknown;
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new ProtocolError();
    const prototype = Object.getPrototypeOf(item);
    if (prototype !== null && prototype !== Object.prototype)
      throw new ProtocolError();
    const fields: Record<string, unknown> = Object.create(null);
    for (const key of Reflect.ownKeys(item)) {
      if (key !== 'name' && key !== 'path' && key !== 'readOnly')
        throw new ProtocolError();
      const field = Object.getOwnPropertyDescriptor(item, key);
      if (!field?.enumerable || !Object.hasOwn(field, 'value'))
        throw new ProtocolError();
      fields[key] = field.value;
    }
    if (
      typeof fields.name !== 'string' ||
      fields.name.length > 64 ||
      !/^[A-Za-z0-9_ -]+$/.test(fields.name) ||
      !validFileName(fields.name) ||
      !validFileName(fields.name.slice(0, DOS_NAME_BYTES)) ||
      typeof fields.readOnly !== 'boolean'
    )
      throw new ProtocolError();
    const path = text(fields.path, MAX_HOST_DRIVE_PATH_BYTES);
    if (!validHostDrivePath(path)) throw new ProtocolError();
    const dashKey = fields.name.slice(0, DOS_NAME_BYTES).toUpperCase();
    const pathKey = foldHostPath(path);
    if (
      foldedNames.has(fields.name.toLowerCase()) ||
      foldedDash.has(dashKey) ||
      foldedPaths.has(pathKey)
    )
      throw new ProtocolError();
    foldedNames.add(fields.name.toLowerCase());
    foldedDash.add(dashKey);
    foldedPaths.add(pathKey);
    result.push(
      Object.freeze({
        name: fields.name,
        path,
        readOnly: fields.readOnly,
      }),
    );
  }
  return result;
}
