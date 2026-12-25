import {
  decodeHostPrinterCacheEvent,
  decodeHostPrinterSelection,
  encodeHostPrinterCacheSeed,
  encodeHostPrinterSelection,
  printerCacheNameKey,
  validPrinterCacheName,
  type HostPrinterSelection,
} from '@freerdp-bridge/protocol';
import {
  resolveHostPrintersPolicy,
  type HostPrintersPolicy,
} from './host-printers.js';

export const hostPrinterCacheRecordLimit = 256;
export const hostPrinterCacheByteLimit = 4 * 1024 * 1024;
const maximumSequence = 0xffffffffffffffffn;
type Failure =
  | 'HOST_PRINTER_CACHE_REFUSED'
  | 'HOST_PRINTER_CACHE_BUSY'
  | 'HOST_PRINTER_CACHE_LIMIT'
  | 'HOST_PRINTER_CACHE_UNAVAILABLE';
function failure(value: unknown): Failure {
  return value === 'HOST_PRINTER_CACHE_BUSY' ||
    value === 'HOST_PRINTER_CACHE_LIMIT' ||
    value === 'HOST_PRINTER_CACHE_UNAVAILABLE'
    ? value
    : 'HOST_PRINTER_CACHE_REFUSED';
}
export class HostPrinterCacheError extends Error {
  readonly code: Failure;
  constructor(code: Failure = 'HOST_PRINTER_CACHE_REFUSED') {
    super(failure(code));
    this.code = failure(code);
    this.name = 'HostPrinterCacheError';
  }
}
export interface HostPrinterCacheContext {
  readonly principal: string;
  /** Trusted normalized server/route/trust identity, never a caller's cache key. */
  readonly server: string;
}
declare const leaseBrand: unique symbol;
export type HostPrinterCacheLease = { readonly [leaseBrand]: true };
type Row = {
  id: number;
  binding: string;
  name: string;
  config: Buffer;
  manual: boolean;
  deleted: boolean;
};
type Lease = {
  token: HostPrinterCacheLease;
  selected: Set<string>;
  ports: number[];
  names: Map<string, number>;
  next: bigint;
  seed: Buffer;
  issued: boolean;
  held: boolean;
  accepted: boolean;
  ended: boolean;
};
function refuse(code: Failure = 'HOST_PRINTER_CACHE_REFUSED'): never {
  throw new HostPrinterCacheError(code);
}
function context(value: HostPrinterCacheContext): HostPrinterCacheContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) refuse();
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) refuse();
  for (const key of Reflect.ownKeys(value))
    if (
      typeof key !== 'string' ||
      !['principal', 'server'].includes(key) ||
      !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value')
    )
      refuse();
  const principal = Object.getOwnPropertyDescriptor(value, 'principal')?.value;
  const server = Object.getOwnPropertyDescriptor(value, 'server')?.value;
  if (!validPrinterCacheName(principal) || !validPrinterCacheName(server))
    refuse();
  return Object.freeze({ principal, server });
}

/**
 * Runtime state for one logical print client across disposable workers.
 * An exclusive connection lease prevents competing queue-name/config histories;
 * independent print clients can run concurrently. No filesystem or profile DB.
 * Only a trusted owner may choose the authenticated context or discard this client.
 */
export class HostPrinterClientCache {
  readonly #scope: HostPrinterCacheContext;
  readonly #policy: HostPrintersPolicy;
  readonly #rows = new Map<number, Row>();
  #current: Lease | undefined;
  #nextId = 1;
  #revision = 1n;
  #bytes = 0;
  #busy = false;
  #tainted = false;
  #closed = false;

  constructor(scope: HostPrinterCacheContext, policy: HostPrintersPolicy) {
    try {
      this.#scope = context(scope);
      this.#policy = resolveHostPrintersPolicy(policy);
      for (const binding of this.#policy.allow) {
        const id = this.#nextId++;
        this.#rows.set(id, {
          id,
          binding: binding.name,
          name: binding.name,
          config: Buffer.alloc(0),
          manual: false,
          deleted: false,
        });
      }
    } catch {
      throw new HostPrinterCacheError();
    }
  }
  #run<T>(task: () => T): T {
    if (this.#busy) refuse('HOST_PRINTER_CACHE_BUSY');
    this.#busy = true;
    try {
      return task();
    } catch (error) {
      let code: Failure = 'HOST_PRINTER_CACHE_REFUSED';
      try {
        if (error instanceof HostPrinterCacheError)
          code = failure(Object.getOwnPropertyDescriptor(error, 'code')?.value);
      } catch {
        /* No foreign diagnostic data. */
      }
      throw new HostPrinterCacheError(code);
    } finally {
      this.#busy = false;
    }
  }
  #check(scope: HostPrinterCacheContext): void {
    if (this.#closed) refuse('HOST_PRINTER_CACHE_UNAVAILABLE');
    const admitted = context(scope);
    if (
      admitted.principal !== this.#scope.principal ||
      admitted.server !== this.#scope.server
    )
      refuse();
  }
  #lease(token: HostPrinterCacheLease, ended = false): Lease {
    const lease = this.#current;
    if (!lease || lease.token !== token || (!ended && lease.ended)) refuse();
    return lease;
  }
  #activeRows(selected: ReadonlySet<string>): Row[] {
    return [...this.#rows.values()].filter(
      (row) => selected.has(row.binding) && !row.deleted,
    );
  }
  #uncertain(lease: Lease): void {
    this.#tainted = true;
    lease.ended = true;
    if (!lease.held) {
      lease.seed.fill(0);
      this.#current = undefined;
    }
  }
  begin(
    scope: HostPrinterCacheContext,
    selection: HostPrinterSelection,
  ): HostPrinterCacheLease {
    return this.#run(() => {
      this.#check(scope);
      if (this.#tainted) refuse('HOST_PRINTER_CACHE_UNAVAILABLE');
      if (this.#current) refuse('HOST_PRINTER_CACHE_BUSY');
      const encoded = encodeHostPrinterSelection(selection);
      let owned: HostPrinterSelection;
      try {
        owned = decodeHostPrinterSelection(encoded);
      } finally {
        encoded.fill(0);
      }
      if (
        owned.maxActiveJobs !== this.#policy.maxActiveJobs ||
        owned.maxJobBytes !== this.#policy.maxJobBytes ||
        owned.maxTotalBytes !== this.#policy.maxTotalBytes
      )
        refuse();
      const selected = new Set<string>();
      for (const printer of owned.printers) {
        const binding = this.#policy.allow.find(
          (item) => item.name === printer.name,
        );
        if (
          !binding ||
          binding.queue !== printer.queue ||
          binding.driver !== printer.driver
        )
          refuse();
        selected.add(binding.name);
      }
      const rows = this.#activeRows(selected);
      if (rows.length > 16) refuse('HOST_PRINTER_CACHE_LIMIT');
      const queues = rows.map((row) => ({
        id: row.id,
        binding: owned.printers.findIndex((item) => item.name === row.binding),
        manual: row.manual,
        name: row.name,
        config: row.config,
      }));
      const seed = encodeHostPrinterCacheSeed({
        revision: this.#revision,
        bindingCount: selected.size,
        queues,
      });
      const token = Object.freeze(Object.create(null)) as HostPrinterCacheLease;
      this.#current = {
        token,
        selected,
        ports: rows.map((row) => row.id),
        names: new Map(
          rows.map((row) => [printerCacheNameKey(row.name), row.id]),
        ),
        next: 1n,
        seed,
        issued: false,
        held: false,
        accepted: false,
        ended: false,
      };
      return token;
    });
  }
  /** One buffer loan. The adapter must join its write before releaseSeed, even after abort. */
  takeSeed(token: HostPrinterCacheLease): Buffer {
    return this.#run(() => {
      const lease = this.#lease(token);
      if (lease.issued) refuse();
      lease.issued = lease.held = true;
      return lease.seed;
    });
  }
  releaseSeed(token: HostPrinterCacheLease, accepted: boolean): void {
    this.#run(() => {
      const lease = this.#lease(token, true);
      if (!lease.held || typeof accepted !== 'boolean') refuse();
      lease.seed.fill(0);
      lease.seed = Buffer.alloc(0);
      lease.held = false;
      lease.accepted = accepted;
      if (!accepted) {
        this.#tainted = true;
        lease.ended = true;
      }
      if (lease.ended) this.#current = undefined;
    });
  }
  apply(
    token: HostPrinterCacheLease,
    sequence: bigint,
    packet: Buffer,
  ): bigint {
    return this.#run(() => {
      const lease = this.#lease(token);
      if (
        !lease.accepted ||
        lease.held ||
        typeof sequence !== 'bigint' ||
        sequence !== lease.next ||
        sequence < 1n ||
        sequence > maximumSequence ||
        this.#revision === maximumSequence
      )
        refuse();
      const event = decodeHostPrinterCacheEvent(packet);
      const key = printerCacheNameKey(event.name);
      let row = this.#rows.get(lease.names.get(key) ?? 0);
      let fresh = false;
      if (event.kind === 'add') {
        const source = this.#rows.get(lease.ports[event.port] ?? 0);
        if (!source) refuse();
        const binding = this.#policy.allow.find(
          (item) => item.name === source.binding,
        );
        if (!binding || event.driver !== binding.driver) refuse();
        const existing = [...this.#rows.values()].find(
          (item) => printerCacheNameKey(item.name) === key,
        );
        if (existing && existing.binding !== source.binding) refuse();
        row = existing;
        if (!row) {
          if (
            this.#rows.size >= hostPrinterCacheRecordLimit ||
            this.#nextId > 0xffffffff
          )
            refuse('HOST_PRINTER_CACHE_LIMIT');
          row = {
            id: this.#nextId,
            binding: source.binding,
            name: event.name,
            config: Buffer.alloc(0),
            manual: true,
            deleted: true,
          };
          fresh = true;
        }
      } else if (!row) {
        // An absent cache record needs no deletion; unselected owned names remain protected.
        if (
          event.kind !== 'erase' ||
          [...this.#rows.values()].some(
            (item) => printerCacheNameKey(item.name) === key,
          )
        )
          refuse();
      }
      if (row && (event.kind === 'add' || event.kind === 'update')) {
        if (row.deleted && this.#activeRows(lease.selected).length >= 16)
          refuse('HOST_PRINTER_CACHE_LIMIT');
        const futureBytes =
          this.#bytes - row.config.length + event.config.length;
        if (futureBytes > hostPrinterCacheByteLimit)
          refuse('HOST_PRINTER_CACHE_LIMIT');
        const owned = Buffer.from(event.config); // At most one extra 32-KiB staging BLOB.
        row.config.fill(0);
        row.config = owned;
        row.deleted = false;
        this.#bytes = futureBytes;
        if (fresh) {
          this.#rows.set(row.id, row);
          this.#nextId++;
        }
        lease.names.set(key, row.id);
      } else if (row && event.kind === 'rename') {
        const renamed = printerCacheNameKey(event.newName);
        if (
          [...this.#rows.values()].some(
            (item) =>
              item.id !== row.id && printerCacheNameKey(item.name) === renamed,
          )
        )
          refuse();
        lease.names.delete(key);
        row.name = event.newName;
        lease.names.set(renamed, row.id);
      } else if (row && event.kind === 'erase') {
        this.#bytes -= row.config.length;
        row.config.fill(0);
        row.config = Buffer.alloc(0);
        row.deleted = row.manual;
      }
      lease.next++;
      return ++this.#revision;
    });
  }
  /** Call only after the worker's final cache fence and private IO are joined. */
  finish(token: HostPrinterCacheLease, finalSequence: bigint): void {
    this.#run(() => {
      const lease = this.#lease(token);
      if (
        !lease.accepted ||
        lease.held ||
        typeof finalSequence !== 'bigint' ||
        finalSequence !== lease.next - 1n
      ) {
        this.#uncertain(lease);
        refuse('HOST_PRINTER_CACHE_UNAVAILABLE');
      }
      lease.seed.fill(0);
      this.#current = undefined;
      for (const [id, row] of this.#rows)
        if (row.manual && row.deleted) this.#rows.delete(id);
    });
  }
  /** Uncertain worker termination taints continuity. A live seed loan stays intact until joined. */
  abort(token: HostPrinterCacheLease): void {
    this.#run(() => {
      const lease = this.#lease(token);
      this.#uncertain(lease);
    });
  }
  reset(scope: HostPrinterCacheContext): void {
    this.#run(() => {
      this.#check(scope);
      if (this.#current) refuse('HOST_PRINTER_CACHE_BUSY');
      if (this.#revision === maximumSequence)
        refuse('HOST_PRINTER_CACHE_UNAVAILABLE');
      for (const [id, row] of this.#rows) {
        row.config.fill(0);
        row.config = Buffer.alloc(0);
        if (row.manual) this.#rows.delete(id);
        else {
          row.name = row.binding;
          row.deleted = false;
        }
      }
      this.#bytes = 0;
      this.#tainted = false;
      this.#revision++;
    });
  }
  dispose(): void {
    this.#run(() => {
      if (this.#current) refuse('HOST_PRINTER_CACHE_BUSY');
      for (const row of this.#rows.values()) row.config.fill(0);
      this.#rows.clear();
      this.#bytes = 0;
      this.#closed = true;
    });
  }
  stats(): Readonly<{
    records: number;
    bytes: number;
    leased: boolean;
    seedBytes: number;
    unavailable: boolean;
  }> {
    return Object.freeze({
      records: this.#rows.size,
      bytes: this.#bytes,
      leased: !!this.#current,
      seedBytes: this.#current?.seed.length ?? 0,
      unavailable: this.#tainted || this.#closed,
    });
  }
}
