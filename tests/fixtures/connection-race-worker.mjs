// Synthetic private IPC peer for the single-connect reservation test. No RDP.
import { appendFileSync } from 'node:fs';
import {
  Kind,
  PacketDecoder,
  encodePacket,
} from '../../packages/protocol/dist/index.js';
const log = process.argv[2];
if (!log) process.exit(2);
const decoder = new PacketDecoder();
let configured = false;
function send(kind, requestId, payload = Buffer.alloc(0)) {
  const bytes = encodePacket({ kind, requestId, payload });
  if (process.stdout.writableLength + bytes.length > 65536) process.exit(2);
  process.stdout.write(bytes, () => bytes.fill(0));
}
function report() {
  const parts = [Buffer.from('00010005', 'hex')];
  for (const text of [
    '0.8.0',
    'synthetic-connect-race',
    '3.32.1',
    '3.32.1',
    'fake',
    'x64',
    'framed-pipes',
  ]) {
    const bytes = Buffer.from(text);
    const size = Buffer.alloc(2);
    size.writeUInt16BE(bytes.length);
    parts.push(size, bytes);
  }
  // Optional capability suffix: schema 1 with only the connect core in the
  // legacy report path, matching the minimal verified-peer fixture layout.
  parts.push(Buffer.from('0001000000004000', 'hex'));
  return Buffer.concat(parts);
}
process.stdin.on('data', (bytes) => {
  try {
    decoder.push(bytes, (packet) => {
      try {
        if (packet.kind === Kind.Hello) {
          send(Kind.HelloAck, packet.requestId, report());
        } else if (packet.kind === Kind.Configure) {
          appendFileSync(log, 'configure\n');
          if (configured) process.exit(2);
          configured = true;
          setTimeout(() => send(Kind.ConfigureAck, packet.requestId), 100);
        } else if (packet.kind === Kind.Secret) {
          appendFileSync(log, 'secret\n');
          send(Kind.SecretAck, packet.requestId);
        } else if (packet.kind === Kind.Connect) {
          send(Kind.ConnectAck, packet.requestId);
          send(Kind.State, 0n, Buffer.from([0, 4, 0, 0, 0, 0, 0, 0]));
        } else if (packet.kind === Kind.Heartbeat) {
          send(Kind.HeartbeatAck, packet.requestId);
        } else if (packet.kind === Kind.Shutdown) {
          send(Kind.ShutdownAck, packet.requestId);
          process.stdin.destroy();
        } else {
          process.exit(2);
        }
      } finally {
        packet.payload.fill(0);
      }
    });
  } catch {
    process.exit(2);
  }
});
process.stdin.on('end', () => process.exit(0));
