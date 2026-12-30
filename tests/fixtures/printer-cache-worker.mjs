// Synthetic worker IPC only: no TLS, RDP, SDK or OS printer access.
import {
  Kind,
  PacketDecoder,
  encodePacket,
  decodeFileRecord,
  encodeFileRecord,
  encodeVerifiedRdpPeer,
  decodeHostPrinterCacheSetup,
  decodeHostPrinterCacheReceipt,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import { printerCacheEvent } from './host-printer-cache.mjs';
import assert from 'node:assert/strict';
import { unlinkSync } from 'node:fs';
const mode = process.argv[2];
if (
  ![
    'spool',
    'no-spool',
    'burst',
    'verify-seed',
    'no-fence',
    'wrong-fence',
    'nonzero',
    'crash',
    'unsolicited',
    'after-fence',
  ].includes(mode)
)
  process.exit(2);
const spool = mode === 'spool';
const fileService = spool || mode === 'no-spool';
let initialized = false,
  prepared = false,
  opened = false,
  sample = 0n;
const decoder = new PacketDecoder();
let setup = false,
  revision = 1n,
  commits = 0;
const heartbeat = [];
function send(kind, id, payload = Buffer.alloc(0)) {
  const bytes = encodePacket({ kind, requestId: id, payload });
  if (process.stdout.writableLength + bytes.length > 650000) process.exit(2);
  process.stdout.write(bytes, () => bytes.fill(0));
}
function report() {
  const parts = [Buffer.from('00010005', 'hex')];
  for (const text of [
    '0.7.0',
    'synthetic-cache',
    '3.32.1',
    '3.32.1',
    fileService ? 'linux' : 'fake',
    'x64',
    'framed-pipes',
  ]) {
    const bytes = Buffer.from(text),
      size = Buffer.alloc(2);
    size.writeUInt16BE(bytes.length);
    parts.push(size, bytes);
  }
  parts.push(
    Buffer.from(
      spool
        ? '000100000001c400'
        : mode === 'no-spool'
          ? '000100000000c400'
          : '0001000000004000',
      'hex',
    ),
  );
  return Buffer.concat(parts);
}
function fence(status = 0) {
  send(
    Kind.PrinterCacheFence,
    BigInt(commits),
    encodeHostPrinterCacheReceipt(status, revision),
  );
}
process.stdin.on('data', (bytes) => {
  try {
    decoder.push(bytes, (packet) => {
      try {
        if (packet.kind === Kind.Hello)
          send(Kind.HelloAck, packet.requestId, report());
        else if (fileService && packet.kind === Kind.FileCommand) {
          const request = decodeFileRecord(packet.payload, false);
          const result = { ...request, argument: 0n, value: 0n };
          if (request.operation === 'initialize') {
            assert(!initialized && !prepared);
            initialized = true;
            result.id = 0n;
          } else if (!spool) process.exit(2);
          else {
            assert(setup && request.id === 17n);
            if (request.operation === 'open-spool') {
              assert(!opened);
              opened = true;
              result.value = 4n;
            } else if (request.operation === 'read') {
              assert(opened && request.argument === 0n);
              result.data = Buffer.of(0xff, 0, 1, 7);
              result.value = 4n;
            } else {
              assert(opened && request.operation === 'close-download');
              opened = false;
            }
          }
          send(
            Kind.FileResult,
            packet.requestId,
            encodeFileRecord(result, true),
          );
        } else if (spool && packet.kind === Kind.PrinterSpoolPrepare) {
          assert(initialized && !prepared);
          prepared = true;
          send(
            Kind.PrinterCachePrepareResult,
            packet.requestId,
            encodeHostPrinterCacheReceipt(0, 0n),
          );
        } else if (spool && packet.kind === Kind.PrinterResourceSample) {
          const bytes = Buffer.alloc(52);
          bytes.writeBigUInt64BE(++sample);
          send(Kind.PrinterResourceSnapshot, packet.requestId, bytes);
        } else if (spool && packet.kind === Kind.PrinterCacheDrain) {
          assert(setup && !opened && sample > 0n);
          send(
            Kind.PrinterCacheDrainResult,
            packet.requestId,
            encodeHostPrinterCacheReceipt(0, 0n),
          );
          fence();
        } else if (packet.kind === Kind.Configure)
          send(Kind.ConfigureAck, packet.requestId);
        else if (packet.kind === Kind.Secret)
          send(Kind.SecretAck, packet.requestId);
        else if (packet.kind === Kind.Connect) {
          if (spool) {
            assert(prepared);
            send(Kind.State, 0n, Buffer.from('0001000000000000', 'hex'));
          }
          send(Kind.ConnectAck, packet.requestId);
          send(
            Kind.VerifiedPeer,
            0n,
            encodeVerifiedRdpPeer({
              port: 3389,
              fingerprint: 'sha256:' + '12'.repeat(32),
              untrusted: false,
              hostnameMismatch: false,
            }),
          );
          const state = Buffer.alloc(8);
          state.writeUInt16BE(3);
          if (!spool) send(Kind.State, 0n, state);
          if (mode === 'unsolicited')
            send(
              Kind.PrinterCacheSetupResult,
              1n,
              encodeHostPrinterCacheReceipt(0, 1n),
            );
        } else if (packet.kind === Kind.PrinterCacheSetup) {
          assert.equal(setup, false);
          setup = true;
          const seed = decodeHostPrinterCacheSetup(packet.payload).seed;
          revision = seed.revision;
          if (mode === 'verify-seed') {
            assert.equal(seed.queues.length, 16);
            for (const [n, q] of seed.queues.entries()) {
              assert.equal(q.config.length, 32768);
              assert(q.config.every((v) => v === n + 1));
            }
            assert(packet.payload.length > 524288);
          }
          send(
            Kind.PrinterCacheSetupResult,
            packet.requestId,
            encodeHostPrinterCacheReceipt(0, revision),
          );
          if (spool) {
            const { selection } = decodeHostPrinterCacheSetup(packet.payload);
            assert.equal(selection.printers.length, 1);
            assert.equal(selection.printers[0].queue, 'browser-spool');
            send(Kind.State, 0n, Buffer.from('0003000000000000', 'hex'));
            send(
              Kind.PrinterJobReady,
              0n,
              Buffer.from(
                '000100000000000100000000000000110000000000000004',
                'hex',
              ),
            );
          }
          if (mode === 'burst')
            for (const [n, q] of seed.queues.entries())
              send(
                Kind.PrinterCacheEvent,
                BigInt(n + 1),
                printerCacheEvent('update', {
                  name: q.name,
                  config: Buffer.alloc(32768, n + 1),
                }),
              );
          if (mode === 'crash') process.exit(2);
          if (mode === 'after-fence') {
            fence();
            send(
              Kind.PrinterCacheEvent,
              1n,
              printerCacheEvent('update', { name: seed.queues[0].name }),
            );
          }
        } else if (packet.kind === Kind.PrinterCacheCommit) {
          const receipt = decodeHostPrinterCacheReceipt(packet.payload, 1);
          assert.equal(packet.requestId, BigInt(commits + 1));
          assert.equal(receipt.status, 0);
          assert.equal(receipt.revision, revision + 1n);
          commits++;
          revision = receipt.revision;
          if (commits === 16)
            for (const id of heartbeat.splice(0)) send(Kind.HeartbeatAck, id);
        } else if (packet.kind === Kind.Heartbeat) {
          if (mode === 'burst' && setup && commits !== 16) {
            if (heartbeat.length >= 2) process.exit(2);
            heartbeat.push(packet.requestId);
          } else send(Kind.HeartbeatAck, packet.requestId);
        } else if (packet.kind === Kind.Shutdown) {
          if (fileService) {
            if (spool) assert(!opened && sample > 0n);
            else assert(initialized && !prepared);
            unlinkSync('.rdp-worker-owned');
          }
          if (!spool && setup && !['no-fence', 'after-fence'].includes(mode))
            fence(mode === 'wrong-fence' ? 1 : 0);
          if (mode === 'nonzero') process.exitCode = 2;
          send(Kind.ShutdownAck, packet.requestId);
          process.stdin.destroy();
        } else process.exit(2);
      } finally {
        packet.payload.fill(0);
      }
    });
  } catch {
    process.exit(2);
  }
});
