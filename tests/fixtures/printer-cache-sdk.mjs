import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import {
  Kind,
  decodeHeader,
  encodePacket,
  decodeHostPrinterCacheSetup,
  HOST_PRINTER_CACHE_MAX_SETUP,
} from '../../packages/protocol/dist/index.js';
import { PrinterCacheProtocolOwner } from '../../packages/node-bridge/dist/printer-cache-protocol.js';
import { PrinterCacheTransport } from '../../packages/node-bridge/dist/printer-cache-transport.js';
import {
  SeqpacketOwner,
  loadPacketAddon,
} from '../../packages/node-bridge/dist/seqpacket-owner.js';

const refused = () => new Error('OWNED_PRINTER_CACHE_IO_FAILED');
/** One pulled frame and one joined writer; no application, network or OS printing. */
export async function cacheSdkPeer(
  binary,
  cache,
  scope,
  selection,
  cwd,
  onSetup = () => {},
  carrier = 'framed-pipes',
) {
  const owner = new PrinterCacheProtocolOwner(cache, scope, selection, 1n);
  const env = Object.fromEntries(
    [
      'SystemRoot',
      'WINDIR',
      'PATH',
      'HOME',
      'TMP',
      'TEMP',
      'LD_LIBRARY_PATH',
      'ASAN_OPTIONS',
      'UBSAN_OPTIONS',
      'ASAN_SYMBOLIZER_PATH',
    ].flatMap((key) =>
      process.env[key] === undefined ? [] : [[key, process.env[key]]],
    ),
  );
  let child, closed, packetOwner, input, output, outputClosed;
  try {
    if (!['framed-pipes', 'unix-seqpacket-rws1'].includes(carrier))
      throw refused();
    if (carrier === 'unix-seqpacket-rws1') {
      packetOwner = await SeqpacketOwner.open(
        loadPacketAddon(join(dirname(binary), 'rdp-ipc.node')),
        {
          maxRecords: 1,
          maxBytes: HOST_PRINTER_CACHE_MAX_SETUP + 24,
        },
      );
      packetOwner.on('error', () => {});
    }
    child = spawn(
      binary,
      [
        '--owned-printer-cache-sdk',
        ...(packetOwner ? ['--ipc-seqpacket-fd=3'] : []),
      ],
      {
        cwd,
        env,
        windowsHide: true,
        stdio: packetOwner
          ? ['pipe', 'pipe', 'pipe', packetOwner.childFd()]
          : ['pipe', 'pipe', 'pipe'],
      },
    );
    closed = new Promise((done) => {
      child.once('error', () => {});
      child.once('close', (code, signal) => done(signal ? -1 : (code ?? -1)));
    });
    child.stdin.on('error', () => {});
    child.stdout.on('error', () => {});
    input = packetOwner ?? child.stdin;
    output = child.stdout;
    if (packetOwner) {
      packetOwner.closeChild();
      let ended = false;
      output = new Readable({
        highWaterMark: 16384,
        read() {
          packetOwner.resume();
        },
        destroy(error, done) {
          packetOwner.destroy();
          let chunk;
          while ((chunk = this.read()) !== null) chunk.fill(0);
          packetOwner.retired.then(
            () => done(error),
            () => done(refused()),
          );
        },
      });
      output.on('error', () => {});
      outputClosed = new Promise((done) => output.once('close', done));
      packetOwner.on('data', (chunk) => {
        if (output.destroyed) {
          chunk.fill(0);
          return;
        }
        if (!output.push(chunk)) packetOwner.pause();
      });
      packetOwner.on('end', () => {
        ended = true;
        output.push(null);
      });
      packetOwner.on('error', () => output.destroy(refused()));
      packetOwner.on('close', () => {
        if (!ended) output.destroy();
      });
    }
  } catch {
    owner.abort();
    packetOwner?.destroy();
    child?.stdin.destroy();
    child?.stdout.destroy();
    if (child && child.exitCode === null && child.signalCode === null)
      child.kill();
    if (closed) await closed;
    if (packetOwner) await packetOwner.retired;
    owner.workerExited(-1);
    throw refused();
  }
  let stderr = 0,
    reading = false,
    writing = false;
  child.stderr.on('data', (bytes) => {
    stderr += bytes.length;
    bytes.fill(0);
    if (stderr > 65536) child.kill();
  });
  async function waitReadable() {
    await new Promise((done, reject) => {
      const timer = setTimeout(() => finish(false), 8000);
      const ready = () => finish(true),
        ended = () => finish(false);
      function finish(ok) {
        clearTimeout(timer);
        output.off('readable', ready);
        output.off('end', ended);
        output.off('close', ended);
        output.off('error', ended);
        if (ok) done();
        else reject(refused());
      }
      output.once('readable', ready);
      output.once('end', ended);
      output.once('close', ended);
      output.once('error', ended);
    });
  }
  async function exact(size) {
    const bytes = Buffer.alloc(size);
    let offset = 0;
    try {
      while (offset < size) {
        // Drain available fragments before waiting: waiting for the whole body
        // with buffered bytes can repeatedly wake `readable` and starve libuv.
        const part = output.read(
          Math.min(size - offset, output.readableLength || 16384),
        );
        if (part) {
          part.copy(bytes, offset);
          offset += part.length;
          part.fill(0);
          continue;
        }
        if (output.readableEnded || output.destroyed) throw refused();
        await waitReadable();
      }
      return bytes;
    } catch {
      bytes.fill(0);
      throw refused();
    }
  }
  const io = {
    async read() {
      if (reading) throw refused();
      reading = true;
      try {
        const header = await exact(24);
        let record;
        try {
          record = decodeHeader(header);
        } finally {
          header.fill(0);
        }
        if (
          ![
            Kind.PrinterCacheEvent,
            Kind.PrinterCacheSetupResult,
            Kind.PrinterCacheFence,
            Kind.HeartbeatAck,
            Kind.ShutdownAck,
          ].includes(record.kind)
        )
          throw refused();
        return {
          kind: record.kind,
          requestId: record.requestId,
          payload: await exact(record.length),
        };
      } finally {
        reading = false;
      }
    },
    async write(packet) {
      if (writing) throw refused();
      writing = true;
      let frame;
      try {
        if (packet.kind === Kind.PrinterCacheSetup)
          onSetup(decodeHostPrinterCacheSetup(packet.payload).seed);
        frame = encodePacket(packet);
        await new Promise((done, reject) => {
          let joined = false;
          const timer = setTimeout(() => input.destroy(refused()), 8000);
          function finish(error) {
            if (joined) return;
            joined = true;
            clearTimeout(timer);
            if (error) reject(refused());
            else done();
          }
          try {
            input.write(frame, finish);
          } catch {
            finish(true);
          }
        });
      } finally {
        frame?.fill(0);
        writing = false;
      }
    },
  };
  const transport = new PrinterCacheTransport(owner, io);
  async function retirePacketIo() {
    if (!packetOwner) return;
    packetOwner.destroy();
    output.destroy();
    await packetOwner.retired;
    await outputClosed;
  }
  let disposed = false;
  return {
    child,
    io,
    transport,
    closed,
    packetOwner,
    async finish() {
      await io.write({
        kind: Kind.Shutdown,
        requestId: 120n,
        payload: Buffer.alloc(0),
      });
      let acknowledged = false;
      for (let n = 0; n < 3; n++) {
        const packet = await transport.next();
        if (packet?.kind === Kind.ShutdownAck && packet.requestId === 120n) {
          acknowledged = true;
          break;
        }
        if (packet !== undefined) throw refused();
      }
      if (!acknowledged) throw refused();
      child.stdin.end();
      const code = await closed;
      await retirePacketIo();
      if (!transport.exited(code)) throw refused();
      disposed = true;
      return code;
    },
    async dispose() {
      if (disposed) return;
      transport.abort();
      child.stdin.destroy();
      child.stdout.destroy();
      output.destroy();
      packetOwner?.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill();
      const code = await closed;
      await retirePacketIo();
      transport.exited(code);
      disposed = true;
    },
  };
}
