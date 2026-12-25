import { Kind, type Packet } from '@freerdp-bridge/protocol';
import { HostPrinterCacheError } from './host-printer-cache.js';
import { PrinterCacheProtocolOwner } from './printer-cache-protocol.js';

export interface PrinterCachePrivateIo {
  /** One bounded reader; validates the private header before body allocation. */
  read(): Promise<Packet>;
  /** Serialized complete record write; resolves/rejects only after its borrow joins. */
  write(packet: Packet): Promise<void>;
}
/** Internal pull adapter for the existing private IO owner, not a worker launcher.
 * One consumer awaits each next() before pulling another record. The IO owner
 * bounds/cancels every read/write and serializes writes with ordinary control.
 */
export class PrinterCacheTransport {
  readonly #owner: PrinterCacheProtocolOwner;
  readonly #io: PrinterCachePrivateIo;
  readonly #onRetired: (() => void) | undefined;
  #exitReported = false;
  #busy = false;
  #started = false;
  #failed = false;
  #closed = false;
  constructor(
    owner: PrinterCacheProtocolOwner,
    io: PrinterCachePrivateIo,
    onRetired?: () => void,
  ) {
    this.#owner = owner;
    this.#io = io;
    this.#onRetired = onRetired;
  }
  #enter(): void {
    if (this.#busy) throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
    if (this.#failed || this.#closed)
      throw new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
    this.#busy = true;
  }
  #fail(): HostPrinterCacheError {
    this.#failed = true;
    this.#owner.abort();
    return new HostPrinterCacheError('HOST_PRINTER_CACHE_UNAVAILABLE');
  }
  async start(): Promise<void> {
    this.#enter();
    let reply: Packet | undefined;
    try {
      if (this.#started) throw new HostPrinterCacheError();
      this.#started = true;
      const setup = this.#owner.setupPacket();
      let sent = false;
      try {
        await this.#io.write(setup);
        sent = true;
      } finally {
        this.#owner.setupWriteJoined(sent);
      }
      if (this.#failed) throw new HostPrinterCacheError();
      reply = await this.#io.read();
      if (this.#failed) throw new HostPrinterCacheError();
      if (reply.kind !== Kind.PrinterCacheSetupResult)
        throw new HostPrinterCacheError();
      this.#owner.receive(reply);
      if (!this.#owner.stats().ready) throw new HostPrinterCacheError();
    } catch {
      throw this.#fail();
    } finally {
      reply?.payload.fill(0);
      this.#busy = false;
    }
  }
  /** Handles cache records; returns unrelated control to the session dispatcher. */
  async next(): Promise<Packet | undefined> {
    this.#enter();
    let packet: Packet | undefined;
    let handedOff = false;
    try {
      if (!this.#started) throw new HostPrinterCacheError();
      packet = await this.#io.read();
      if (this.#failed) throw new HostPrinterCacheError();
      if (
        ![
          Kind.PrinterCacheEvent,
          Kind.PrinterCacheFence,
          Kind.PrinterCacheSetupResult,
        ].includes(packet.kind)
      ) {
        handedOff = true;
        return packet;
      }
      const commit = this.#owner.receive(packet);
      if (commit) {
        let sent = false;
        try {
          await this.#io.write(commit);
          sent = true;
        } finally {
          this.#owner.commitWriteJoined(commit.requestId, sent);
        }
      }
      if (this.#owner.stats().failed) throw new HostPrinterCacheError();
      return undefined;
    } catch {
      throw this.#fail();
    } finally {
      if (!handedOff) packet?.payload.fill(0);
      this.#busy = false;
    }
  }
  /** Cancellation never frees an outstanding borrowed record before IO joins. */
  abort(): void {
    if (!this.#closed) this.#fail();
  }
  /** After actual process exit and all external reader/writer callbacks join. */
  exited(code: number): boolean {
    if (this.#busy) throw new HostPrinterCacheError('HOST_PRINTER_CACHE_BUSY');
    this.#closed = true;
    const result = this.#owner.workerExited(code);
    if (!this.#exitReported) {
      this.#exitReported = true;
      this.#onRetired?.();
    }
    return result;
  }
}
