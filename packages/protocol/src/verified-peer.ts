import { ProtocolError } from './index.js';

export const VERIFIED_PEER_BYTES = 40;
/** Private worker observation. The supervisor must validate provenance/lifecycle. */
export interface VerifiedRdpPeer {
  readonly port: number;
  readonly fingerprint: string;
  readonly untrusted: boolean;
  readonly hostnameMismatch: boolean;
}
export function decodeVerifiedRdpPeer(bytes: Buffer): VerifiedRdpPeer {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length !== VERIFIED_PEER_BYTES ||
    bytes.readUInt16BE(0) !== 1 ||
    bytes.readUInt16BE(2) > 3 ||
    bytes.readUInt16BE(4) === 0 ||
    bytes.readUInt16BE(6) !== 0
  )
    throw new ProtocolError();
  return Object.freeze({
    port: bytes.readUInt16BE(4),
    fingerprint: 'sha256:' + bytes.subarray(8).toString('hex'),
    untrusted: Boolean(bytes.readUInt16BE(2) & 1),
    hostnameMismatch: Boolean(bytes.readUInt16BE(2) & 2),
  });
}
export function encodeVerifiedRdpPeer(peer: VerifiedRdpPeer): Buffer {
  if (!peer || typeof peer !== 'object' || Array.isArray(peer))
    throw new ProtocolError();
  const prototype = Object.getPrototypeOf(peer);
  if (prototype !== null && prototype !== Object.prototype)
    throw new ProtocolError();
  const keys = Reflect.ownKeys(peer);
  if (keys.length !== 4) throw new ProtocolError();
  for (const key of keys)
    if (
      typeof key !== 'string' ||
      !['port', 'fingerprint', 'untrusted', 'hostnameMismatch'].includes(key) ||
      !Object.hasOwn(Object.getOwnPropertyDescriptor(peer, key) ?? {}, 'value')
    )
      throw new ProtocolError();
  if (
    !Number.isInteger(peer.port) ||
    peer.port < 1 ||
    peer.port > 65535 ||
    typeof peer.fingerprint !== 'string' ||
    peer.fingerprint.length !== 71 ||
    !/^sha256:[0-9a-f]{64}$/.test(peer.fingerprint) ||
    typeof peer.untrusted !== 'boolean' ||
    typeof peer.hostnameMismatch !== 'boolean'
  )
    throw new ProtocolError();
  const bytes = Buffer.alloc(VERIFIED_PEER_BYTES);
  bytes.writeUInt16BE(1);
  bytes.writeUInt16BE(
    (peer.untrusted ? 1 : 0) | (peer.hostnameMismatch ? 2 : 0),
    2,
  );
  bytes.writeUInt16BE(peer.port, 4);
  Buffer.from(peer.fingerprint.slice(7), 'hex').copy(bytes, 8);
  return bytes;
}
