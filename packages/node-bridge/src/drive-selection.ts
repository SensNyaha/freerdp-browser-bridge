import type { SessionCreate } from '@freerdp-bridge/config';
import {
  managedDriveDescriptors,
  type ManagedDriveDescriptor,
} from '@freerdp-bridge/protocol';
/** Expand the product alias into the same bounded session-sandbox descriptors. */
export function selectManagedDrives(
  config: SessionCreate,
): ManagedDriveDescriptor[] | undefined {
  const r = config.redirection;
  if (!r) return;
  const emptyOptional = new Set([
    'printers',
    'smartcards',
    'serial',
    'parallel',
    'usb',
    'staticChannels',
    'dynamicChannels',
  ]);
  if (
    Object.keys(r).some((key) => {
      if (key === 'drives' || key === 'thinclientDrives') return false;
      if (!emptyOptional.has(key)) return true;
      const value = (r as Record<string, unknown>)[key];
      return !Array.isArray(value) || value.length !== 0;
    })
  )
    throw new Error('Unsupported redirection');
  const values: ManagedDriveDescriptor[] = [];
  for (const drive of r.drives ?? []) {
    if (drive.source.kind === 'host-drive') continue;
    if (drive.source.kind !== 'session-sandbox')
      throw new Error('Unsupported drive source');
    values.push({
      name: drive.name,
      subdir: drive.source.subdir,
      readOnly: drive.readOnly ?? false,
    });
  }
  for (const drive of r.thinclientDrives ?? [])
    values.push({
      name: drive.name,
      subdir: drive.subdir,
      readOnly: drive.readOnly ?? false,
    });
  return values.length ? managedDriveDescriptors(values) : undefined;
}
