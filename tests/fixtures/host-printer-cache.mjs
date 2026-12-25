const word = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
const nameBytes = (name) => Buffer.from(name + '\0', 'utf16le');
/** Owned protocol fixture, no OS printer or SDK activity. */
export function printerCacheEvent(kind, options = {}) {
  const {
    name = 'Office',
    newName = 'Renamed Ж😀',
    driver = 'Generic',
    port = 0,
    config = Buffer.from([0, 255, 17, 128]),
    pnp = Buffer.from([255, 0, 128]),
  } = options;
  const title = nameBytes(name);
  if (kind === 'add') {
    const driverBytes = nameBytes(driver);
    const dos = Buffer.alloc(8);
    dos.write('PRN' + String(port + 1).padStart(2, '0'), 'ascii');
    return Buffer.concat([
      word(1),
      dos,
      word(pnp.length),
      word(driverBytes.length),
      word(title.length),
      word(config.length),
      pnp,
      driverBytes,
      title,
      config,
    ]);
  }
  if (kind === 'update')
    return Buffer.concat([
      word(2),
      word(title.length),
      word(config.length),
      title,
      config,
    ]);
  if (kind === 'erase')
    return Buffer.concat([word(3), word(title.length), title]);
  if (kind === 'rename') {
    const next = nameBytes(newName);
    return Buffer.concat([
      word(4),
      word(title.length),
      word(next.length),
      title,
      next,
    ]);
  }
  throw new Error('OWNED_PRINTER_CACHE_FIXTURE_REFUSED');
}
