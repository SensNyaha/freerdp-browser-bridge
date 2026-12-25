import {
  Kind,
  HOST_PRINTER_CACHE_MAX_EVENT,
  type Packet,
} from '@freerdp-bridge/protocol';
import { HostPrinterCacheError } from './host-printer-cache.js';
import type {
  PrinterCachePrivateIo,
  PrinterCacheTransport,
} from './printer-cache-transport.js';

type Hooks = {
  setupId(): bigint;
  write(packet: Packet): Promise<void>;
  fail(): void;
  timeoutMs(): number;
};
type Reader = {
  resolve(packet: Packet): void;
  reject(error: HostPrinterCacheError): void;
  timer: NodeJS.Timeout | undefined;
};
export interface BoundPrinterCacheSession {
  readonly ready: Promise<void>;
  /** True only after a clean fence, successful child exit and joined IO. */
  readonly settled: Promise<boolean>;
  abort(): void;
}
const owners = new WeakMap<object, WorkerPrinterCacheIo>();
const unavailable = () =>
  new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');

/** Private worker dispatcher lane. No second reader on stdout/RWS1, no media
 * packets here. Queue: 16 events + one setup reply + one final fence. In
 * addition the pull transport owns at most one delivered record/write loan.
 */
export class WorkerPrinterCacheIo implements PrinterCachePrivateIo {
  readonly #hooks: Hooks;
  readonly #queue: Packet[] = [];
  #reader: Reader | undefined;
  #transport: PrinterCacheTransport | undefined;
  #pump: Promise<void> | undefined;
  #writer: Promise<void> | undefined;
  #cancelled = false;
  #ended = false;
  #fenceDelivered = false;
  #joined = false;
  #readyState = false;
  #readyResolve!: () => void;
  #readyReject!: (error: HostPrinterCacheError) => void;
  #settledResolve!: (clean: boolean) => void;
  #settledReject!: (error: HostPrinterCacheError) => void;
  readonly #ready: Promise<void>;
  readonly #settled: Promise<boolean>;
  readonly #drained: Promise<void>;
  #drainedResolve!: () => void;
  #drainedReject!: (error: HostPrinterCacheError) => void;
  constructor(worker: object, hooks: Hooks) {
    if (owners.has(worker)) throw new HostPrinterCacheError();
    this.#hooks = hooks;
    this.#ready = new Promise((resolve, reject) => {
      this.#readyResolve = resolve;
      this.#readyReject = reject;
    });
    this.#settled = new Promise((resolve, reject) => {
      this.#settledResolve = resolve;
      this.#settledReject = reject;
    });
    this.#drained = new Promise((resolve, reject) => {
      this.#drainedResolve = resolve;
      this.#drainedReject = reject;
    });
    // The owning dispatcher observes failure even before a caller awaits it.
    void this.#ready.catch(() => {});
    void this.#settled.catch(() => {});
    void this.#drained.catch(() => {});
    owners.set(worker, this);
  }
  setupId(): bigint {
    if (this.#transport || this.#cancelled || this.#ended) throw unavailable();
    return this.#hooks.setupId();
  }
  attach(transport: PrinterCacheTransport): BoundPrinterCacheSession {
    if (this.#transport || this.#cancelled || this.#ended) throw unavailable();
    this.#transport = transport;
    this.#pump = this.#run(transport);
    return Object.freeze({
      ready: this.#ready,
      settled: this.#settled,
      abort: () => this.abort(),
    });
  }
  async #run(transport: PrinterCacheTransport): Promise<void> {
    try {
      await transport.start();
      if (this.#cancelled) throw unavailable();
      this.#readyState = true;
      this.#readyResolve();
      while (!this.#fenceDelivered && !this.#cancelled) {
        const other = await transport.next();
        if (other) {
          other.payload.fill(0);
          throw unavailable();
        }
      }
      if (this.#queue.length) throw unavailable();
      this.#drainedResolve();
    } catch {
      this.abort();
    }
  }
  /** Called only by the owned global decoder; copies before borrowing chunks
   * expire and wipes even refused records. No payload reaches public events.
   */
  receive(packet: Packet): boolean {
    if (
      ![
        Kind.PrinterCacheSetupResult,
        Kind.PrinterCacheEvent,
        Kind.PrinterCacheFence,
      ].includes(packet.kind)
    )
      return false;
    try {
      if (!this.#transport || this.#ended || this.#fenceDelivered)
        throw unavailable();
      // Cancellation drains only already class-bounded records until close.
      if (this.#cancelled) return true;
      const event = packet.kind === Kind.PrinterCacheEvent;
      if (
        !Buffer.isBuffer(packet.payload) ||
        (event
          ? packet.payload.length < 12 ||
            packet.payload.length > HOST_PRINTER_CACHE_MAX_EVENT
          : packet.payload.length !== 16) ||
        this.#queue.filter((entry) => entry.kind === packet.kind).length >=
          (event ? 16 : 1)
      )
        throw unavailable();
      const owned = { ...packet, payload: Buffer.from(packet.payload) };
      if (this.#reader) {
        const reader = this.#reader;
        this.#reader = undefined;
        clearTimeout(reader.timer);
        this.#fenceDelivered = owned.kind === Kind.PrinterCacheFence;
        reader.resolve(owned);
      } else this.#queue.push(owned);
      return true;
    } catch {
      this.abort();
      throw unavailable();
    } finally {
      if (Buffer.isBuffer(packet.payload)) packet.payload.fill(0);
    }
  }
  read(): Promise<Packet> {
    if (!this.#transport || this.#cancelled || this.#reader)
      return Promise.reject(unavailable());
    const packet = this.#queue.shift();
    if (packet) {
      this.#fenceDelivered = packet.kind === Kind.PrinterCacheFence;
      return Promise.resolve(packet);
    }
    if (this.#ended || this.#fenceDelivered)
      return Promise.reject(unavailable());
    return new Promise((resolve, reject) => {
      const timer = this.#readyState
        ? undefined
        : setTimeout(() => this.abort(), this.#hooks.timeoutMs());
      this.#reader = { resolve, reject, timer };
    });
  }
  async write(packet: Packet): Promise<void> {
    if (
      !this.#transport ||
      this.#cancelled ||
      this.#ended ||
      this.#writer ||
      ![Kind.PrinterCacheSetup, Kind.PrinterCacheCommit].includes(packet.kind)
    )
      throw unavailable();
    // Do not complete a failed write on timeout: its raw carrier callback must
    // still join before the transport can wipe its loan or retire the cache.
    const timer = setTimeout(() => this.abort(), this.#hooks.timeoutMs());
    const writer = Promise.resolve().then(() => {
      if (this.#cancelled) throw unavailable();
      return this.#hooks.write(packet);
    });
    this.#writer = writer;
    try {
      await writer;
      if (this.#cancelled) throw unavailable();
    } catch {
      this.abort();
      throw unavailable();
    } finally {
      clearTimeout(timer);
      this.#writer = undefined;
    }
  }
  abort(): void {
    if (this.#cancelled || this.#joined) return;
    this.cancel();
    this.#hooks.fail();
  }
  /** Worker failure cancels pulls immediately but never releases active IO. */
  cancel(): void {
    if (this.#cancelled || this.#joined) return;
    this.#cancelled = true;
    this.#transport?.abort();
    this.#readyReject(unavailable());
    this.#drainedReject(unavailable());
    for (const packet of this.#queue) packet.payload.fill(0);
    this.#queue.length = 0;
    if (this.#reader) {
      clearTimeout(this.#reader.timer);
      this.#reader.reject(unavailable());
      this.#reader = undefined;
    }
  }
  end(): void {
    this.#ended = true;
    if (this.#reader) {
      clearTimeout(this.#reader.timer);
      this.#reader.reject(unavailable());
      this.#reader = undefined;
    }
  }
  /** A native prepared session drains while the global reader still accepts
   * commits; only then may its owner send ordinary worker Shutdown. */
  async drain(): Promise<void> {
    if (this.#transport) await this.#drained;
  }
  /** Only after actual child close and successful carrier/cleanup joins. */
  async retire(exitCode: number): Promise<void> {
    if (this.#joined) return;
    this.end();
    await this.#pump;
    await this.#writer?.catch(() => {});
    if (this.#queue.length) this.cancel();
    const clean = this.#transport?.exited(exitCode) ?? false;
    this.#joined = true;
    this.#settledResolve(clean);
  }
  /** Uncertain carrier retirement cannot authorize releasing a client slot. */
  unjoined(): void {
    this.cancel();
    this.#settledReject(unavailable());
  }
  stats(): Readonly<{
    queuedRecords: number;
    queuedBytes: number;
    writing: boolean;
    ready: boolean;
    joined: boolean;
  }> {
    return Object.freeze({
      queuedRecords: this.#queue.length,
      queuedBytes: this.#queue.reduce((sum, p) => sum + p.payload.length, 0),
      writing: this.#writer !== undefined,
      ready: this.#readyState,
      joined: this.#joined,
    });
  }
}
export const ownedPrinterCacheIo = (
  worker: object,
): WorkerPrinterCacheIo | undefined => owners.get(worker);
