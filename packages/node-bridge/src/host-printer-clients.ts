import { createHash } from 'node:crypto';
import type { HostPrinterSelection } from '@freerdp-bridge/protocol';
import {
  HostPrinterCacheError,
  HostPrinterClientCache,
  type HostPrinterCacheContext,
} from './host-printer-cache.js';
import {
  resolveHostPrintersPolicy,
  type HostPrintersOptions,
  type HostPrintersPolicy,
} from './host-printers.js';
import { PrinterCacheProtocolOwner } from './printer-cache-protocol.js';
import {
  PrinterCacheTransport,
  type PrinterCachePrivateIo,
} from './printer-cache-transport.js';
import { verifiedWorkerScope } from './worker-peer-scope.js';
import {
  ownedPrinterCacheIo,
  type BoundPrinterCacheSession,
} from './printer-cache-io.js';

export const hostPrinterClientLimit = 16;
let contextClients = 0;
const claimedWorkers = new WeakSet<object>();
declare const clientBrand: unique symbol;
export type HostPrinterClient = { readonly [clientBrand]: true };
type Entry = {
  context: HostPrinterCacheContext;
  cache: HostPrinterClientCache;
  active: boolean;
};
function principalKey(principal: string): string {
  if (
    typeof principal !== 'string' ||
    !principal.length ||
    principal.length > 256
  )
    throw new HostPrinterCacheError();
  return createHash('sha256')
    .update(JSON.stringify(['bridge.print-principal.v1', principal]))
    .digest('hex');
}
function maximum(options: { maxClients?: number }): number {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(options))
  )
    throw new HostPrinterCacheError();
  for (const key of Reflect.ownKeys(options))
    if (
      key !== 'maxClients' ||
      !Object.hasOwn(
        Object.getOwnPropertyDescriptor(options, key) ?? {},
        'value',
      )
    )
      throw new HostPrinterCacheError();
  const value = options.maxClients ?? hostPrinterClientLimit;
  if (!Number.isInteger(value) || value < 1 || value > hostPrinterClientLimit)
    throw new HostPrinterCacheError();
  return value;
}
/** Internal trusted supervisor owner. No browser IDs, automatic eviction or disk
 * profiles. Opaque client handles require explicit close/reset. At most sixteen
 * clients across all instances in this Node supervisor module context reserve up to 64 MiB of
 * committed BLOBs; seed/setup/IO storage has its separate existing bounds.
 */
export class HostPrinterClientRegistry {
  readonly #policy: HostPrintersPolicy;
  readonly #maximum: number;
  readonly #entries = new Map<HostPrinterClient, Entry>();
  readonly #scopedClients = new Map<string, HostPrinterClient>();
  #closed = false;
  #busy = false;
  constructor(
    policy: HostPrintersOptions,
    options: { maxClients?: number } = {},
  ) {
    try {
      this.#maximum = maximum(options);
      this.#policy = resolveHostPrintersPolicy(policy);
    } catch {
      throw new HostPrinterCacheError();
    }
  }
  #run<T>(action: () => T): T {
    if (this.#busy) throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
    this.#busy = true;
    try {
      return action();
    } catch (error) {
      let code:
        | 'HOST_PRINTER_CACHE_REFUSED'
        | 'HOST_PRINTER_CACHE_BUSY'
        | 'HOST_PRINTER_CACHE_LIMIT'
        | 'HOST_PRINTER_CACHE_UNAVAILABLE' = 'HOST_PRINTER_CACHE_REFUSED';
      try {
        if (error instanceof HostPrinterCacheError) {
          const value = Object.getOwnPropertyDescriptor(error, 'code')?.value;
          if (
            value === 'HOST_PRINTER_CACHE_BUSY' ||
            value === 'HOST_PRINTER_CACHE_LIMIT' ||
            value === 'HOST_PRINTER_CACHE_UNAVAILABLE'
          )
            code = value;
        }
      } catch {
        /* Never expose a foreign error/trap diagnostic. */
      }
      throw new HostPrinterCacheError(code);
    } finally {
      this.#busy = false;
    }
  }
  #open(): void {
    if (this.#closed)
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
  }
  #entry(client: HostPrinterClient, principal: string): Entry {
    this.#open();
    const entry = this.#entries.get(client);
    if (!entry || entry.context.principal !== principalKey(principal))
      throw new HostPrinterCacheError();
    return entry;
  }
  #create(owner: string, server: string): HostPrinterClient {
    if (
      this.#entries.size >= this.#maximum ||
      contextClients >= hostPrinterClientLimit
    )
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_LIMIT');
    const context = Object.freeze({ principal: owner, server });
    const cache = new HostPrinterClientCache(context, this.#policy);
    const client = Object.freeze(Object.create(null)) as HostPrinterClient;
    this.#entries.set(client, { context, cache, active: false });
    contextClients++;
    return client;
  }
  create(principal: string, worker: object): HostPrinterClient {
    return this.#run(() => {
      this.#open();
      const owner = principalKey(principal),
        server = verifiedWorkerScope(worker);
      if (!server)
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
      return this.#create(owner, server);
    });
  }
  /** Reuse one in-memory client for the exact principal and verified server scope. */
  forWorker(principal: string, worker: object): HostPrinterClient {
    return this.#run(() => {
      this.#open();
      const owner = principalKey(principal),
        server = verifiedWorkerScope(worker);
      if (!server)
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
      const key = createHash('sha256')
        .update(JSON.stringify(['bridge.print-client.v1', owner, server]))
        .digest('hex');
      const existing = this.#scopedClients.get(key);
      if (existing) {
        this.#entry(existing, principal);
        return existing;
      }
      const client = this.#create(owner, server);
      this.#scopedClients.set(key, client);
      return client;
    });
  }
  /** IO is supplied by the trusted private transport owner, not HTTP input.
   * Its contract still requires actual child/reader/writer joins before exited.
   */
  begin(
    client: HostPrinterClient,
    principal: string,
    worker: object,
    selection: HostPrinterSelection,
    setupId: bigint,
    io: PrinterCachePrivateIo,
  ): PrinterCacheTransport {
    return this.#run(() => {
      const entry = this.#entry(client, principal),
        server = verifiedWorkerScope(worker);
      if (!server)
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
      if (server !== entry.context.server) throw new HostPrinterCacheError();
      if (entry.active || claimedWorkers.has(worker))
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
      const owner = new PrinterCacheProtocolOwner(
        entry.cache,
        entry.context,
        selection,
        setupId,
      );
      // Selection validation can call foreign traps. Do not expose a seed if
      // those reenter the worker lifecycle and retire its verified identity.
      const scopeLost = verifiedWorkerScope(worker) !== server;
      if (scopeLost || claimedWorkers.has(worker)) {
        owner.abort();
        owner.workerExited(-1);
        throw new HostPrinterCacheError(
          scopeLost
            ? 'HOST_PRINTER_CACHE_UNAVAILABLE'
            : 'HOST_PRINTER_CACHE_BUSY',
        );
      }
      const transport = new PrinterCacheTransport(owner, io, () => {
        entry.active = false;
      });
      claimedWorkers.add(worker);
      entry.active = true;
      return transport;
    });
  }
  /** The production dispatcher supplies its own carrier, request sequence and
   * child/write retirement; callers cannot substitute another worker's IO.
   */
  attach(
    client: HostPrinterClient,
    principal: string,
    worker: object,
    selection: HostPrinterSelection,
  ): BoundPrinterCacheSession {
    const channel = ownedPrinterCacheIo(worker);
    if (!channel)
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
    let setupId: bigint;
    try {
      setupId = channel.setupId();
    } catch {
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
    }
    const transport = this.begin(
      client,
      principal,
      worker,
      selection,
      setupId,
      channel,
    );
    try {
      return channel.attach(transport);
    } catch {
      transport.abort();
      transport.exited(-1); // attach refused before issuing any IO.
      channel.abort();
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
    }
  }
  reset(client: HostPrinterClient, principal: string): void {
    this.#run(() => {
      const entry = this.#entry(client, principal);
      if (entry.active)
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
      entry.cache.reset(entry.context);
    });
  }
  close(client: HostPrinterClient, principal: string): void {
    this.#run(() => {
      const entry = this.#entry(client, principal);
      if (entry.active)
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
      entry.cache.dispose();
      this.#entries.delete(client);
      for (const [key, scoped] of this.#scopedClients)
        if (scoped === client) this.#scopedClients.delete(key);
      contextClients--;
    });
  }
  inspect(
    client: HostPrinterClient,
    principal: string,
  ): Readonly<
    ReturnType<HostPrinterClientCache['stats']> & { active: boolean }
  > {
    return this.#run(() => {
      const entry = this.#entry(client, principal);
      return Object.freeze({ ...entry.cache.stats(), active: entry.active });
    });
  }
  stats(): Readonly<{
    clients: number;
    active: number;
    records: number;
    bytes: number;
    seedBytes: number;
    closed: boolean;
  }> {
    let active = 0,
      records = 0,
      bytes = 0,
      seedBytes = 0;
    for (const entry of this.#entries.values()) {
      const stats = entry.cache.stats();
      active += entry.active ? 1 : 0;
      records += stats.records;
      bytes += stats.bytes;
      seedBytes += stats.seedBytes;
    }
    return Object.freeze({
      clients: this.#entries.size,
      active,
      records,
      bytes,
      seedBytes,
      closed: this.#closed,
    });
  }
  dispose(): void {
    this.#run(() => {
      if (this.#closed) return;
      if ([...this.#entries.values()].some((entry) => entry.active))
        throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
      for (const entry of this.#entries.values()) entry.cache.dispose();
      contextClients -= this.#entries.size;
      this.#entries.clear();
      this.#scopedClients.clear();
      this.#closed = true;
    });
  }
}
