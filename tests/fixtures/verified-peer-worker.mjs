// Synthetic private IPC only. No TLS verification, network, RDP or device access.
import {
  Kind,
  PacketDecoder,
  encodePacket,
  encodeVerifiedRdpPeer,
} from '../../packages/protocol/dist/index.js';
const mode = process.argv[2];
if (
  ![
    'pki',
    'session',
    'wrong-port',
    'wrong-fingerprint',
    'wrong-flags',
    'unapproved',
    'duplicate',
    'preconnect',
    'late',
    'connected-without',
    'legacy-clean',
    'legacy-event',
    'invalid-schema',
    'wrong-request',
    'strict-prompt',
    'refused-then-peer',
    'pki-while-prompt',
    'approved-but-pki',
    'closing-late',
    'closing-session',
    'closing-terminal',
    'port-audit',
    'port-audit-v2',
    'port-duplicate',
    'port-wrong-class',
    'port-unrequested',
    'port-legacy',
  ].includes(mode)
)
  process.exit(2);
const fingerprint =
  'sha256:' +
  Array.from({ length: 32 }, (_, n) => n.toString(16).padStart(2, '0')).join(
    '',
  );
const decoder = new PacketDecoder();
function send(kind, id, payload = Buffer.alloc(0), mutate) {
  const bytes = encodePacket({ kind, requestId: id, payload });
  mutate?.(bytes);
  if (process.stdout.writableLength + bytes.length > 65536) process.exit(2);
  process.stdout.write(bytes, () => bytes.fill(0));
}
function state(value, error = 0) {
  const body = Buffer.alloc(8);
  body.writeUInt16BE(value);
  body.writeUInt16BE(error, 2);
  send(Kind.State, 0n, body);
}
function report() {
  const parts = [Buffer.from('00010005', 'hex')];
  for (const text of [
    '0.7.0',
    'synthetic-peer',
    '3.32.1',
    '3.32.1',
    mode.startsWith('port-') ? 'linux' : 'fake',
    'x64',
    'framed-pipes',
  ]) {
    const bytes = Buffer.from(text),
      size = Buffer.alloc(2);
    size.writeUInt16BE(bytes.length);
    parts.push(size, bytes);
  }
  if (mode.startsWith('port-'))
    parts.push(
      Buffer.from(
        mode === 'port-legacy'
          ? '0001000000022c00'
          : mode === 'port-audit-v2'
            ? '00010000001a2c00'
            : '00010000000a2c00',
        'hex',
      ),
    );
  else if (!mode.startsWith('legacy-'))
    parts.push(Buffer.from('0001000000004000', 'hex'));
  return Buffer.concat(parts);
}
function prompt() {
  state(2);
  const body = Buffer.alloc(42);
  body.writeBigUInt64BE(1n);
  body.writeUInt16BE(3, 8);
  Buffer.from(fingerprint.slice(7), 'hex').copy(body, 10);
  send(Kind.Certificate, 0n, body);
}
function peer(session = false) {
  const value = {
    port: mode === 'wrong-port' ? 3390 : 3389,
    fingerprint:
      mode === 'wrong-fingerprint' ? 'sha256:' + 'ff'.repeat(32) : fingerprint,
    untrusted: session,
    hostnameMismatch: session && mode !== 'wrong-flags',
  };
  const body = encodeVerifiedRdpPeer(value);
  if (mode === 'invalid-schema') body[1] = 2;
  send(
    Kind.VerifiedPeer,
    0n,
    body,
    mode === 'wrong-request'
      ? (bytes) => bytes.writeBigUInt64BE(1n, 12)
      : undefined,
  );
}
process.stdin.on('data', (bytes) => {
  try {
    decoder.push(bytes, (packet) => {
      try {
        if (packet.kind === Kind.Hello) {
          send(Kind.HelloAck, packet.requestId, report());
          if (mode === 'preconnect') peer();
        } else if (packet.kind === Kind.Configure)
          send(Kind.ConfigureAck, packet.requestId);
        else if (packet.kind === Kind.Secret)
          send(Kind.SecretAck, packet.requestId);
        else if (packet.kind === Kind.Heartbeat)
          send(Kind.HeartbeatAck, packet.requestId);
        else if (
          mode.startsWith('port-') &&
          (packet.kind === Kind.Connect ||
            packet.kind === Kind.ConnectWithPortAudit ||
            packet.kind === Kind.ConnectWithPortAuditV2)
        ) {
          const expectsAudit = !['port-legacy', 'port-unrequested'].includes(
            mode,
          );
          const version2 = mode === 'port-audit-v2';
          if (
            packet.kind !==
            (version2
              ? Kind.ConnectWithPortAuditV2
              : expectsAudit
                ? Kind.ConnectWithPortAudit
                : Kind.Connect)
          )
            process.exit(2);
          send(Kind.ConnectAck, packet.requestId);
          state(1);
          if (mode !== 'port-legacy') {
            const activity = Buffer.alloc(version2 ? 40 : 32);
            const offset = mode === 'port-wrong-class' ? 16 : 0;
            activity.writeUInt32BE(1, offset);
            activity.writeUInt32BE(1, offset + 4);
            activity.writeUInt32BE(1, offset + 12);
            if (version2) {
              activity.writeUInt32BE(1, 8);
              activity.writeUInt32BE(1, 16);
            }
            send(
              version2 ? Kind.HostPortActivityV2 : Kind.HostPortActivity,
              0n,
              activity,
            );
            if (mode === 'port-duplicate')
              send(Kind.HostPortActivity, 0n, activity);
          }
          state(4);
        } else if (packet.kind === Kind.Connect) {
          send(Kind.ConnectAck, packet.requestId);
          state(1);
          if (
            [
              'session',
              'wrong-fingerprint',
              'wrong-flags',
              'strict-prompt',
              'refused-then-peer',
              'pki-while-prompt',
              'approved-but-pki',
              'closing-session',
            ].includes(mode)
          ) {
            prompt();
            if (mode === 'pki-while-prompt') peer();
          } else if (mode === 'legacy-clean' || mode === 'connected-without')
            state(3);
          else if (mode === 'late') {
            state(4);
            peer();
          } else if (mode === 'closing-late' || mode === 'closing-terminal') {
          } else {
            peer(mode === 'unapproved');
            if (mode === 'duplicate') peer();
            else state(3);
          }
        } else if (packet.kind === Kind.CertificateDecision) {
          send(Kind.CertificateDecisionAck, packet.requestId);
          if (mode !== 'closing-session') {
            peer(mode !== 'approved-but-pki');
            if (mode === 'session') state(3);
          }
        } else if (packet.kind === Kind.Shutdown) {
          if (mode === 'closing-terminal') {
            state(4);
            peer();
          }
          if (mode === 'closing-late' || mode === 'closing-session')
            peer(mode === 'closing-session');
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
