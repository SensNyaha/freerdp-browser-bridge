import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import type { SessionCreate } from '@freerdp-bridge/config';
import type { VerifiedRdpPeer } from '@freerdp-bridge/protocol';
import { HostPrinterCacheError } from './host-printer-cache.js';

type PeerRecord = {
  route?: string;
  server?: string;
  port?: number;
  prompt?: boolean;
  retired: boolean;
};
const workers = new WeakMap<object, PeerRecord>();
const digest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

function hostIdentity(host: string): readonly string[] {
  if (isIP(host) === 4) return ['ipv4', host];
  if (isIP(host) === 6) {
    try {
      return ['ipv6', new URL('https://[' + host + ']/').hostname];
    } catch {
      return ['ipv6-exact', host]; // Preserve interface-qualified literals.
    }
  }
  if (/[\s/\\:?#@%\[\]\u0000-\u001f\u007f]/u.test(host)) return ['exact', host];
  try {
    const ascii = domainToASCII(host);
    if (
      ascii.length <= 253 &&
      /[a-z]/i.test(ascii) &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i.test(
        ascii,
      )
    )
      return ['dns', ascii.replace(/\.$/, '').toLowerCase()];
  } catch {
    // Scope unusual configured host strings exactly; do not narrow RDP support.
  }
  return ['exact', host];
}

/** Internal authority owned by WorkerProcess, never an input/parser API.
 * Configure only from its validated, applied direct connection settings; accept
 * only after its private peer/prompt/lifecycle checks. Retain no credentials.
 */
export class WorkerPeerScope {
  readonly #record: PeerRecord;
  constructor(worker: object) {
    if (
      !worker ||
      !['object', 'function'].includes(typeof worker) ||
      workers.has(worker)
    )
      throw new HostPrinterCacheError();
    this.#record = { retired: false };
    workers.set(worker, this.#record);
  }
  configure(config: SessionCreate): void {
    const record = this.#record;
    try {
      if (record.retired || record.route !== undefined)
        throw new HostPrinterCacheError();
      const host = config.target.host,
        port = config.target.port ?? 3389,
        serverName = config.target.serverName,
        username = config.auth.username ?? '',
        domain = config.auth.domain ?? '',
        prefer = config.target.preferIPv6,
        force = config.target.forceIpVersion,
        authMode = config.auth.mode ?? 'auto',
        protocol = config.security?.protocol ?? 'auto',
        certificatePolicy = config.security?.certificatePolicy ?? 'strict',
        minimumTls = config.security?.minimumTls ?? '1.2',
        tlsSecurityLevel = config.security?.tlsSecurityLevel ?? undefined;
      if (
        typeof host !== 'string' ||
        host.length < 1 ||
        host.length > 253 ||
        (serverName !== undefined &&
          (typeof serverName !== 'string' ||
            serverName.length < 1 ||
            serverName.length > 253)) ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        typeof username !== 'string' ||
        username.length > 256 ||
        typeof domain !== 'string' ||
        domain.length > 256 ||
        (prefer !== undefined && typeof prefer !== 'boolean') ||
        (force !== undefined && force !== null && force !== 4 && force !== 6) ||
        !['auto', 'password', 'restricted-admin'].includes(authMode) ||
        !['auto', 'nla', 'tls'].includes(protocol) ||
        !['strict', 'prompt'].includes(certificatePolicy) ||
        !['1.2', '1.3'].includes(minimumTls) ||
        (tlsSecurityLevel !== undefined &&
          (!Number.isInteger(tlsSecurityLevel) ||
            tlsSecurityLevel < 0 ||
            tlsSecurityLevel > 5)) ||
        (config.gateway !== undefined && config.gateway.enabled !== false) ||
        Object.hasOwn(config, 'proxy')
      )
        throw new HostPrinterCacheError();
      // Explicit primitive projection: never spread/stringify auth/config or
      // read password, passwordHash, gateway/proxy credentials or access tokens.
      record.route = digest([
        'bridge.worker-route.v1',
        hostIdentity(host),
        port,
        serverName === undefined
          ? hostIdentity(host)
          : hostIdentity(serverName),
        prefer ?? null,
        force === undefined ? 'absent' : force,
        username,
        domain,
        authMode,
        protocol,
        certificatePolicy,
        minimumTls,
        tlsSecurityLevel ?? 2,
      ]);
      record.port = port;
      record.prompt = certificatePolicy === 'prompt';
    } catch {
      this.retire();
      throw new HostPrinterCacheError();
    }
  }
  accept(peer: VerifiedRdpPeer): void {
    const record = this.#record;
    try {
      if (
        record.retired ||
        !record.route ||
        record.server !== undefined ||
        peer.port !== record.port ||
        typeof peer.fingerprint !== 'string' ||
        !/^sha256:[0-9a-f]{64}$/.test(peer.fingerprint) ||
        typeof peer.untrusted !== 'boolean' ||
        typeof peer.hostnameMismatch !== 'boolean' ||
        ((peer.untrusted || peer.hostnameMismatch) && !record.prompt)
      )
        throw new HostPrinterCacheError();
      record.server = digest([
        'bridge.verified-server.v1',
        record.route,
        peer.fingerprint,
        peer.untrusted,
        peer.hostnameMismatch,
      ]);
    } catch {
      this.retire();
      throw new HostPrinterCacheError();
    }
  }
  retire(): void {
    this.#record.retired = true;
    delete this.#record.route;
    delete this.#record.server;
    delete this.#record.port;
    delete this.#record.prompt;
  }
}

/** Opaque identity lookup, not a getter on caller-provided data or prototypes. */
export function verifiedWorkerScope(worker: object): string | undefined {
  const record = workers.get(worker);
  return record && !record.retired ? record.server : undefined;
}
