import {
  Kind,
  decodeHostPrinterCacheReceipt,
  decodeHostPrinterCacheSeed,
  encodeHostPrinterCacheReceipt,
  encodeHostPrinterCacheSetup,
  HOST_PRINTER_CACHE_MAX_EVENT,
  type HostPrinterSelection,
  type Packet,
} from '@freerdp-bridge/protocol';
import {
  HostPrinterCacheError,
  HostPrinterClientCache,
  type HostPrinterCacheContext,
  type HostPrinterCacheLease,
} from './host-printer-cache.js';

const maximum = 0xffffffffffffffffn;
/**
 * Private worker/client owner. No IO or worker activation here. One consumer
 * preserves record order. The adapter pauses cache delivery when canReceive is
 * false and joins every write before reporting completion or process exit.
 */
export class PrinterCacheProtocolOwner {
  readonly #cache: HostPrinterClientCache;
  readonly #lease: HostPrinterCacheLease;
  readonly #setupId: bigint;
  #setup: Buffer;
  #revision: bigint;
  #seen = 0n;
  #writeJoined = false;
  #setupIssued = false;
  #setupReply: boolean | undefined;
  #seedReturned = false;
  #ready = false;
  #failed = false;
  #closed = false;
  #ownerEnded = false;
  #fenced = false;
  readonly #commits = new Map<bigint, Buffer>();

  constructor(
    cache: HostPrinterClientCache,
    context: HostPrinterCacheContext,
    selection: HostPrinterSelection,
    setupId: bigint,
  ) {
    if (typeof setupId !== 'bigint' || setupId < 1n || setupId > maximum)
      throw new HostPrinterCacheError();
    this.#cache = cache;
    this.#setupId = setupId;
    this.#lease = cache.begin(context, selection);
    let taken = false;
    try {
      const seed = cache.takeSeed(this.#lease);
      taken = true;
      this.#revision = decodeHostPrinterCacheSeed(seed).revision;
      this.#setup = encodeHostPrinterCacheSetup(selection, seed);
    } catch {
      cache.abort(this.#lease);
      if (taken) cache.releaseSeed(this.#lease, false);
      throw new HostPrinterCacheError();
    }
  }
  setupPacket(): Packet {
    if (this.#closed || this.#setupIssued || this.#writeJoined || this.#failed)
      throw new HostPrinterCacheError();
    this.#setupIssued = true;
    return {
      kind: Kind.PrinterCacheSetup,
      requestId: this.#setupId,
      payload: this.#setup,
    };
  }
  #fail(): void {
    this.#failed = true;
    this.#ready = false;
    // Before handoff there is no external borrower to join.
    if (!this.#setupIssued && !this.#writeJoined) {
      this.#writeJoined = true;
      this.#setup.fill(0);
      this.#setup = Buffer.alloc(0);
    }
    if (!this.#ownerEnded) {
      this.#cache.abort(this.#lease);
      this.#ownerEnded = true;
    }
    this.#settleSeed();
  }
  #settleSeed(): void {
    if (
      !this.#writeJoined ||
      this.#seedReturned ||
      (this.#setupReply === undefined && !this.#failed)
    )
      return;
    this.#cache.releaseSeed(
      this.#lease,
      !this.#failed && this.#setupReply === true,
    );
    this.#seedReturned = true;
    if (this.#setupReply === false) this.#ownerEnded = true;
    this.#ready = !this.#closed && !this.#failed && this.#setupReply === true;
  }
  /** The setup packet/outer frame write has returned; no borrower may still use it. */
  setupWriteJoined(success: boolean): void {
    if (!this.#setupIssued || this.#writeJoined || typeof success !== 'boolean')
      throw new HostPrinterCacheError();
    this.#writeJoined = true;
    this.#setup.fill(0);
    this.#setup = Buffer.alloc(0);
    if (!success) this.#fail();
    else this.#settleSeed();
  }
  get canReceive(): boolean {
    return this.#ready && !this.#fenced && this.#commits.size < 16;
  }
  /** Taint continuity now; borrowed writes still require their normal joins. */
  abort(): void {
    if (!this.#closed) this.#fail();
  }
  receive(packet: Packet): Packet | undefined {
    // Busy is flow control, not consumption: leave the caller's bounded packet
    // intact so its adapter can resume it after a commit write joins.
    if (
      packet.kind === Kind.PrinterCacheEvent &&
      !this.#failed &&
      !this.#fenced &&
      ((this.#ready && this.#commits.size === 16) ||
        (this.#setupReply === true && !this.#seedReturned))
    )
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
    const wipe =
      packet.kind === Kind.PrinterCacheEvent &&
      Buffer.isBuffer(packet.payload) &&
      packet.payload.length <= HOST_PRINTER_CACHE_MAX_EVENT;
    try {
      if (this.#closed || !Buffer.isBuffer(packet.payload))
        throw new HostPrinterCacheError();
      if (packet.kind === Kind.PrinterCacheSetupResult) {
        if (
          !this.#setupIssued ||
          this.#setupReply !== undefined ||
          packet.requestId !== this.#setupId ||
          this.#failed
        )
          throw new HostPrinterCacheError();
        const receipt = decodeHostPrinterCacheReceipt(packet.payload);
        if (
          receipt.status === 0
            ? receipt.revision !== this.#revision
            : receipt.revision !== 0n
        )
          throw new HostPrinterCacheError();
        this.#setupReply = receipt.status === 0;
        if (!this.#setupReply) this.#fail();
        else this.#settleSeed();
        return;
      }
      if (packet.kind === Kind.PrinterCacheEvent) {
        if (
          (!this.#ready && !this.#failed) ||
          this.#fenced ||
          !this.#seedReturned ||
          packet.requestId !== this.#seen + 1n ||
          packet.requestId > maximum ||
          this.#commits.size === 16
        )
          throw new HostPrinterCacheError();
        this.#seen = packet.requestId;
        let accepted = !this.#failed;
        if (accepted) {
          try {
            this.#revision = this.#cache.apply(
              this.#lease,
              packet.requestId,
              packet.payload,
            );
          } catch {
            accepted = false;
            this.#fail();
          }
        }
        const payload = encodeHostPrinterCacheReceipt(
          accepted ? 0 : 1,
          this.#revision,
        );
        this.#commits.set(packet.requestId, payload);
        return {
          kind: Kind.PrinterCacheCommit,
          requestId: packet.requestId,
          payload,
        };
      }
      if (packet.kind === Kind.PrinterCacheFence) {
        if (!this.#ready || this.#fenced || packet.requestId !== this.#seen)
          throw new HostPrinterCacheError();
        const receipt = decodeHostPrinterCacheReceipt(packet.payload, 1);
        if (receipt.status !== 0 || receipt.revision !== this.#revision)
          throw new HostPrinterCacheError();
        this.#fenced = true;
        return;
      }
      throw new HostPrinterCacheError();
    } catch {
      this.#fail();
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
    } finally {
      if (wipe) packet.payload.fill(0);
    }
  }
  /** Each returned commit is a buffer loan until its complete outer write joins. */
  commitWriteJoined(sequence: bigint, success: boolean): void {
    const payload = this.#commits.get(sequence);
    if (!payload || typeof success !== 'boolean')
      throw new HostPrinterCacheError();
    payload.fill(0);
    this.#commits.delete(sequence);
    if (!success) this.#fail();
  }
  /** Call only after actual child exit and all private reader/writer callbacks join. */
  workerExited(exitCode: number): boolean {
    if (this.#closed) return !this.#failed;
    this.#closed = true;
    if (
      exitCode !== 0 ||
      !this.#writeJoined ||
      !this.#seedReturned ||
      !this.#fenced ||
      this.#commits.size ||
      this.#failed
    ) {
      this.#fail();
      return false;
    }
    try {
      this.#cache.finish(this.#lease, this.#seen);
      this.#ownerEnded = true;
      this.#ready = false;
      return true;
    } catch {
      this.#fail();
      return false;
    }
  }
  stats(): Readonly<{
    ready: boolean;
    failed: boolean;
    closed: boolean;
    pendingWrites: number;
    fenced: boolean;
  }> {
    return Object.freeze({
      ready: this.#ready,
      failed: this.#failed,
      closed: this.#closed,
      pendingWrites: this.#commits.size,
      fenced: this.#fenced,
    });
  }
}
