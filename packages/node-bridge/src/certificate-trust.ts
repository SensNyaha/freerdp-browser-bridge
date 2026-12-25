import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join, resolve } from 'node:path';
import { domainToASCII } from 'node:url';

export class CertificateTrustError extends Error {
  readonly code = 'CERTIFICATE_TRUST_FAILED' as const;
  constructor() {
    super('Certificate trust storage failed');
  }
}

const fingerprintPattern = /^sha256:[0-9a-f]{64}$/;
const keyPattern = /^[0-9a-f]{64}$/;
const fingerprintBytes = 71;

export interface CertificateTrustTarget {
  readonly host: string;
  readonly port?: number;
  readonly serverName?: string;
}

/** Trusted-host storage boundary. Keys and fingerprints are already canonical. */
export interface CertificateTrustStore {
  read(key: string): Promise<string | undefined> | string | undefined;
  remember(key: string, fingerprint: string): Promise<void> | void;
  forget(key: string): Promise<boolean | void> | boolean | void;
}

function canonicalName(value: string): string {
  if (isIP(value) === 4) return 'ipv4:' + value;
  if (isIP(value) === 6) {
    try {
      return (
        'ipv6:' + new URL('https://[' + value + ']/').hostname.toLowerCase()
      );
    } catch {
      return 'ipv6-exact:' + value; // Preserve interface-qualified literals.
    }
  }
  if (/[\s/\\:?#@%[\]\u0000-\u001f\u007f]/u.test(value))
    return 'exact:' + value;
  try {
    const ascii = domainToASCII(value);
    if (
      ascii.length <= 253 &&
      /[a-z]/i.test(ascii) &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i.test(
        ascii,
      )
    )
      return 'dns:' + ascii.replace(/\.$/, '').toLowerCase();
  } catch {
    // Scope unusual configured host strings exactly; never alias them as DNS.
  }
  return 'exact:' + value;
}

function validHost(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 253 &&
    !/[\s\u0000-\u001f\u007f]/u.test(value)
  );
}

/** Stable endpoint/expected-name key; never includes credentials or paths. */
export function certificateTrustKey(target: CertificateTrustTarget): string {
  if (!target || typeof target !== 'object' || Array.isArray(target))
    throw new CertificateTrustError();
  const host = target.host;
  const port = target.port ?? 3389;
  const serverName = target.serverName;
  if (
    !validHost(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (serverName !== undefined && !validHost(serverName))
  )
    throw new CertificateTrustError();
  return createHash('sha256')
    .update(
      JSON.stringify([
        'bridge.certificate-trust.v1',
        canonicalName(host),
        port,
        canonicalName(serverName ?? host),
      ]),
    )
    .digest('hex');
}

export function validTrustedFingerprint(value: unknown): value is string {
  return typeof value === 'string' && fingerprintPattern.test(value);
}

function validTrustKey(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !keyPattern.test(value))
    throw new CertificateTrustError();
}

export interface DirectoryCertificateTrustStoreOptions {
  /** Trusted host-owned directory. It is created privately when absent. */
  readonly directory: string;
  readonly maxEntries?: number;
}

/** Bounded private file store. No path or network input enters a file name. */
export class DirectoryCertificateTrustStore implements CertificateTrustStore {
  readonly #directory: string;
  readonly #maxEntries: number;

  constructor(options: DirectoryCertificateTrustStoreOptions) {
    if (!options || typeof options !== 'object' || Array.isArray(options))
      throw new CertificateTrustError();
    const prototype = Object.getPrototypeOf(options);
    if (prototype !== null && prototype !== Object.prototype)
      throw new CertificateTrustError();
    for (const key of Reflect.ownKeys(options)) {
      if (key !== 'directory' && key !== 'maxEntries')
        throw new CertificateTrustError();
      const descriptor = Object.getOwnPropertyDescriptor(options, key);
      if (!descriptor || !('value' in descriptor))
        throw new CertificateTrustError();
    }
    const directory = options.directory;
    const maxEntries = options.maxEntries ?? 256;
    if (
      typeof directory !== 'string' ||
      directory.length < 1 ||
      directory.length > 1024 ||
      directory.includes('\0') ||
      !Number.isInteger(maxEntries) ||
      maxEntries < 1 ||
      maxEntries > 4096
    )
      throw new CertificateTrustError();
    this.#directory = resolve(directory);
    this.#maxEntries = maxEntries;
  }

  #path(key: string): string {
    return join(this.#directory, key + '.json');
  }

  async #ensureDirectory(): Promise<void> {
    try {
      const info = await lstat(this.#directory);
      if (
        info.isSymbolicLink() ||
        !info.isDirectory() ||
        (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new CertificateTrustError();
      return;
    } catch (error) {
      if (
        error instanceof CertificateTrustError ||
        (error as NodeJS.ErrnoException).code !== 'ENOENT'
      )
        throw error instanceof CertificateTrustError
          ? error
          : new CertificateTrustError();
    }
    try {
      await mkdir(this.#directory, { recursive: true, mode: 0o700 });
      const info = await lstat(this.#directory);
      if (
        info.isSymbolicLink() ||
        !info.isDirectory() ||
        (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new CertificateTrustError();
    } catch (error) {
      throw error instanceof CertificateTrustError
        ? error
        : new CertificateTrustError();
    }
  }

  async read(key: string): Promise<string | undefined> {
    validTrustKey(key);
    let info;
    try {
      info = await lstat(this.#path(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new CertificateTrustError();
    }
    if (
      info.isSymbolicLink() ||
      !info.isFile() ||
      info.size !== fingerprintBytes
    )
      throw new CertificateTrustError();
    let handle;
    try {
      handle = await open(this.#path(key), 'r');
      const info = await handle.stat();
      if (
        !info.isFile() ||
        info.size !== fingerprintBytes ||
        (process.platform !== 'win32' && (info.mode & 0o077) !== 0)
      )
        throw new CertificateTrustError();
      const buffer = Buffer.alloc(fingerprintBytes + 1);
      try {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        if (bytesRead !== fingerprintBytes) throw new CertificateTrustError();
        const value = buffer.subarray(0, fingerprintBytes).toString('ascii');
        if (!validTrustedFingerprint(value)) throw new CertificateTrustError();
        return value;
      } finally {
        buffer.fill(0);
      }
    } catch (error) {
      throw error instanceof CertificateTrustError
        ? error
        : new CertificateTrustError();
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  async remember(key: string, fingerprint: string): Promise<void> {
    validTrustKey(key);
    if (!validTrustedFingerprint(fingerprint))
      throw new CertificateTrustError();
    await this.#ensureDirectory();
    let temporary: string | undefined;
    try {
      const names = await readdir(this.#directory);
      let existing = false;
      let count = 0;
      for (const name of names) {
        if (name === key + '.json') existing = true;
        else if (/^[0-9a-f]{64}\.json$/.test(name)) count++;
      }
      if (!existing && count >= this.#maxEntries)
        throw new CertificateTrustError();
      temporary = join(
        this.#directory,
        key + '.' + randomBytes(8).toString('hex') + '.tmp',
      );
      const handle = await open(temporary, 'wx', 0o600);
      try {
        await handle.writeFile(fingerprint, 'ascii');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, this.#path(key));
      temporary = undefined;
    } catch (error) {
      throw error instanceof CertificateTrustError
        ? error
        : new CertificateTrustError();
    } finally {
      if (temporary) await unlink(temporary).catch(() => {});
    }
  }

  async forget(key: string): Promise<boolean> {
    validTrustKey(key);
    try {
      await unlink(this.#path(key));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw new CertificateTrustError();
    }
  }
}
