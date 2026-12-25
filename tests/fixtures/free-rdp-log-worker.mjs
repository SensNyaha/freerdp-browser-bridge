// Synthetic private IPC peer for bounded FreeRDP log forwarding tests.
import {
  Kind,
  PacketDecoder,
  encodePacket,
} from '../../packages/protocol/dist/index.js';
const mode = process.argv[2];
if (!['logs', 'legacy'].includes(mode)) process.exit(2);
const decoder = new PacketDecoder();
function send(kind, id, payload = Buffer.alloc(0)) {
  const bytes = encodePacket({ kind, requestId: id, payload });
  if (process.stdout.writableLength + bytes.length > 65536) process.exit(2);
  process.stdout.write(bytes, () => bytes.fill(0));
}
function report() {
  const parts = [Buffer.from('00010005', 'hex')];
  for (const text of [
    '0.7.0',
    'synthetic-log',
    '3.32.1',
    '3.32.1',
    'windows',
    'x64',
    'framed-pipes',
  ]) {
    const bytes = Buffer.from(text),
      size = Buffer.alloc(2);
    size.writeUInt16BE(bytes.length);
    parts.push(size, bytes);
  }
  if (mode === 'logs') parts.push(Buffer.from('0001000008000000', 'hex'));
  return Buffer.concat(parts);
}
function state(value) {
  const body = Buffer.alloc(8);
  body.writeUInt16BE(value);
  send(Kind.State, 0n, body);
}
function emitLogs() {
  const err = process.stderr;
  err.write('unframed-SENTINEL-ignored\n');
  err.write('BRIDGE_LOG:INFO:first line\r\n');
  err.write('BRIDGE_LOG:WARN:' + 'x'.repeat(512) + '\n');
  err.write('BRIDGE_LOG:ERROR:' + 'y'.repeat(513) + '\n');
  err.write('BRIDGE_LOG:DEBUG:' + 'z'.repeat(800) + '\n');
  err.write('BRIDGE_LOG:TRACE:after overlong\n');
  err.write('BRIDGE_LOG:BOGUS:ignored level\n');
  err.write(Buffer.from('BRIDGE_LOG:INFO:bad\x01control\n', 'latin1'));
  err.write(Buffer.from('BRIDGE_LOG:INFO:caf\u00e9\n', 'utf8'));
  err.write('BRIDGE_LOG:INFO:throw sink\n');
  err.write('BRIDGE_LOG:INFO:split ');
  setTimeout(() => {
    err.write('across chunks\n');
    err.write('BRIDGE_LOG:FATAL:final\n');
  }, 5);
}
process.stdin.on('data', (bytes) => {
  try {
    decoder.push(bytes, (packet) => {
      try {
        if (packet.kind === Kind.Hello) {
          send(Kind.HelloAck, packet.requestId, report());
          if (mode === 'logs') emitLogs();
        } else if (packet.kind === Kind.Configure) {
          const schema = packet.payload.readUInt16BE(0);
          if (mode === 'logs' ? schema !== 20 : schema > 19) process.exit(2);
          send(Kind.ConfigureAck, packet.requestId);
        } else if (packet.kind === Kind.Secret) {
          send(Kind.SecretAck, packet.requestId);
        } else if (packet.kind === Kind.Connect) {
          send(Kind.ConnectAck, packet.requestId);
          state(3);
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
