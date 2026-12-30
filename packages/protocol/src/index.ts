export * from './media.js';
export * from './input.js';
export * from './cursor.js';
export * from './display.js';
export * from './touch.js';
export * from './audio.js';
export * from './opus.js';
export * from './audio-reset.js';
export * from './microphone.js';
export * from './microphone-opus.js';
export * from './clipboard.js';
export * from './clipboard-html.js';
export * from './clipboard-image.js';
export * from './clipboard-chunk.js';
export * from './files.js';
export * from './host-drives.js';
export * from './managed-drives.js';
export * from './host-ports.js';
export * from './device-inventory.js';
export * from './host-printers.js';
export * from './host-printer-resources.js';
export * from './host-printer-cache.js';
export * from './verified-peer.js';
import { isIPv6 } from 'node:net';
import { VERIFIED_PEER_BYTES } from './verified-peer.js';
import {
  MAX_CONFIGURE_BYTES,
  MAX_MANAGED_DRIVES,
  managedDriveDescriptors,
  type ManagedDriveDescriptor,
} from './managed-drives.js';
import {
  hostSerialDescriptors,
  hostParallelDescriptors,
  type HostSerialDescriptor,
  type HostParallelDescriptor,
} from './host-ports.js';
import {
  hostDriveDescriptors,
  type HostDriveDescriptor,
} from './host-drives.js';
import { FILE_METADATA_BYTES, FILE_MAX_RECORD_BYTES } from './files.js';
import { HOST_INVENTORY_MAX_BYTES } from './device-inventory.js';
import {
  HOST_PRINTER_CACHE_MAX_EVENT,
  HOST_PRINTER_CACHE_MAX_SETUP,
} from './host-printer-cache.js';
import { HOST_PRINTER_RESOURCE_SNAPSHOT_BYTES } from './host-printer-resources.js';
import {
  MICROPHONE_OPUS_MIN_BYTES,
  MICROPHONE_OPUS_MAX_BYTES,
} from './microphone-opus.js';
import {
  MICROPHONE_PCM_BYTES,
  MICROPHONE_RESULT_BYTES,
  MICROPHONE_STATE_BYTES,
} from './microphone.js';
import {
  AUDIO_RESET_REQUEST_BYTES,
  AUDIO_RESET_RESULT_BYTES,
} from './audio-reset.js';
import {
  OPUS_AUDIO_MIN_PACKET_BYTES,
  OPUS_AUDIO_MAX_PACKET_BYTES,
} from './opus.js';
import {
  PCM_AUDIO_CONFIG_BYTES,
  PCM_AUDIO_PACKET_BYTES,
  PCM_AUDIO_STATE_BYTES,
} from './audio.js';
import { TOUCH_INPUT_BYTES } from './touch.js';
import { DISPLAY_UPDATE_BYTES } from './display.js';
import { CURSOR_METADATA_BYTES, MAX_CURSOR_BYTES } from './cursor.js';
import {
  CLIPBOARD_METADATA_BYTES,
  CLIPBOARD_MAX_RECORD_BYTES,
} from './clipboard.js';
export const IPC_VERSION = 1;
export const HEADER_BYTES = 24;
export const MAX_CONTROL_BYTES = 4096;
export const MAX_JPEG_BYTES = 8 * 1024 * 1024;

export enum Kind {
  Hello = 1,
  HelloAck = 2,
  Heartbeat = 3,
  HeartbeatAck = 4,
  Shutdown = 5,
  ShutdownAck = 6,
  Error = 7,
  Configure = 8,
  ConfigureAck = 9,
  Secret = 10,
  SecretAck = 11,
  Connect = 12,
  ConnectAck = 13,
  State = 14,
  Certificate = 15,
  CertificateDecision = 16,
  CertificateDecisionAck = 17,
  Capture = 18,
  Frame = 19,
  CaptureAvc = 20,
  FrameAvc = 21,
  Input = 22,
  InputAck = 23,
  PipelineStats = 24,
  PipelineStatsAck = 25,
  CursorUpdate = 26,
  DisplayUpdate = 27,
  DisplayResize = 28,
  DisplayResizeResult = 29,
  InputText = 30,
  InputTouch = 31,
  TouchUpdate = 32,
  AudioConfig = 33,
  AudioPcm = 34,
  AudioState = 35,
  AudioOpus = 36, // Experimental private profile; public media remains gated.
  AudioReset = 37,
  AudioResetResult = 38,
  MicrophonePcm = 39,
  MicrophoneResult = 40,
  MicrophoneState = 41,
  MicrophoneReset = 42,
  MicrophoneResetResult = 43,
  MicrophoneOpus = 44,
  ClipboardState = 45,
  ClipboardCommand = 46,
  ClipboardResult = 47,
  FileCommand = 48,
  FileResult = 49,
  HostInventory = 50,
  HostInventoryResult = 51,
  PrinterCacheEvent = 52,
  PrinterCacheCommit = 53,
  PrinterCacheSetup = 54,
  PrinterCacheSetupResult = 55,
  PrinterCacheFence = 56,
  VerifiedPeer = 57,
  PrinterCachePrepare = 58,
  PrinterCachePrepareResult = 59,
  PrinterCacheDrain = 60,
  PrinterCacheDrainResult = 61,
  PrinterResourceSample = 62,
  PrinterResourceSnapshot = 63,
  PrinterSpoolPrepare = 64,
  PrinterJobReady = 65,
  ConnectWithPortAudit = 66,
  HostPortActivity = 67,
  ConnectWithPortAuditV2 = 68,
  HostPortActivityV2 = 69,
  MediaDirty = 70,
}

export interface Packet {
  kind: Kind;
  requestId: bigint;
  payload: Buffer;
}

export class ProtocolError extends Error {
  readonly code = 'IPC_PROTOCOL_ERROR';
  constructor() {
    super('Invalid worker IPC record');
  }
}

function payloadLimit(kind: number): number {
  switch (kind) {
    case Kind.Hello:
      return 8;
    case Kind.HelloAck:
      return MAX_CONTROL_BYTES;
    case Kind.Heartbeat:
    case Kind.HeartbeatAck:
    case Kind.Shutdown:
    case Kind.ShutdownAck:
    case Kind.ConfigureAck:
    case Kind.SecretAck:
    case Kind.Connect:
    case Kind.ConnectWithPortAudit:
    case Kind.ConnectWithPortAuditV2:
    case Kind.ConnectAck:
    case Kind.CertificateDecisionAck:
    case Kind.InputAck:
    case Kind.PipelineStats:
      return 0;
    case Kind.Error:
    case Kind.DisplayResize:
    case Kind.DisplayResizeResult:
      return 4;
    case Kind.AudioResetResult:
    case Kind.MicrophoneResetResult:
      return AUDIO_RESET_RESULT_BYTES;
    case Kind.MicrophoneResult:
      return MICROPHONE_RESULT_BYTES;
    case Kind.MicrophonePcm:
      return MICROPHONE_PCM_BYTES;
    case Kind.MicrophoneState:
      return MICROPHONE_STATE_BYTES;
    case Kind.DisplayUpdate:
      return DISPLAY_UPDATE_BYTES;
    case Kind.PipelineStatsAck:
      return 96;
    case Kind.CursorUpdate:
      return CURSOR_METADATA_BYTES + MAX_CURSOR_BYTES;
    case Kind.Configure:
      return MAX_CONFIGURE_BYTES;
    case Kind.Secret:
      return 8196;
    case Kind.State:
      return 8;
    case Kind.Certificate:
      return 42;
    case Kind.VerifiedPeer:
      return VERIFIED_PEER_BYTES;
    case Kind.CertificateDecision:
      return 41;
    case Kind.Capture:
    case Kind.MediaDirty:
      return 8;
    case Kind.Frame:
      return MAX_JPEG_BYTES + 24;
    case Kind.CaptureAvc:
    case Kind.Input:
      return 12;
    case Kind.AudioReset:
    case Kind.MicrophoneReset:
      return AUDIO_RESET_REQUEST_BYTES;
    case Kind.InputText:
      return 512;
    case Kind.InputTouch:
      return 24;
    case Kind.TouchUpdate:
      return 32;
    case Kind.AudioConfig:
      return PCM_AUDIO_CONFIG_BYTES;
    case Kind.AudioPcm:
      return PCM_AUDIO_PACKET_BYTES;
    case Kind.AudioState:
      return PCM_AUDIO_STATE_BYTES;
    case Kind.AudioOpus:
      return OPUS_AUDIO_MAX_PACKET_BYTES;
    case Kind.MicrophoneOpus:
      return MICROPHONE_OPUS_MAX_BYTES;
    case Kind.ClipboardState:
      return CLIPBOARD_METADATA_BYTES;
    case Kind.ClipboardCommand:
    case Kind.ClipboardResult:
      return CLIPBOARD_MAX_RECORD_BYTES;
    case Kind.FileCommand:
    case Kind.FileResult:
      return FILE_MAX_RECORD_BYTES;
    case Kind.HostInventory:
      return 8;
    case Kind.HostInventoryResult:
      return HOST_INVENTORY_MAX_BYTES;
    case Kind.PrinterCacheEvent:
      return HOST_PRINTER_CACHE_MAX_EVENT;
    case Kind.PrinterCacheSetup:
      return HOST_PRINTER_CACHE_MAX_SETUP;
    case Kind.PrinterCacheCommit:
    case Kind.PrinterCacheSetupResult:
    case Kind.PrinterCacheFence:
    case Kind.PrinterCachePrepareResult:
    case Kind.PrinterCacheDrainResult:
      return 16;
    case Kind.PrinterJobReady:
      return 24;
    case Kind.HostPortActivity:
      return 32;
    case Kind.HostPortActivityV2:
      return 40;
    case Kind.PrinterSpoolPrepare:
    case Kind.PrinterCachePrepare:
      return 8;
    case Kind.PrinterCacheDrain:
      return 0;
    case Kind.PrinterResourceSample:
      return 0;
    case Kind.PrinterResourceSnapshot:
      return HOST_PRINTER_RESOURCE_SNAPSHOT_BYTES;
    case Kind.FrameAvc:
      return MAX_JPEG_BYTES + 2059 + 28;
    default:
      throw new ProtocolError();
  }
}

export function decodeHeader(header: Buffer): {
  kind: Kind;
  requestId: bigint;
  length: number;
} {
  if (
    header.length !== HEADER_BYTES ||
    !header.subarray(0, 4).equals(Buffer.from('RWI1')) ||
    header.readUInt16BE(4) !== IPC_VERSION ||
    header.readUInt32BE(8) !== 0
  ) {
    throw new ProtocolError();
  }
  const kind = header.readUInt16BE(6);
  const length = header.readUInt32BE(20);
  if (
    length > payloadLimit(kind) ||
    ([
      Kind.PrinterCacheEvent,
      Kind.PrinterCacheCommit,
      Kind.PrinterCacheSetup,
      Kind.PrinterCacheSetupResult,
      Kind.PrinterSpoolPrepare,
      Kind.PrinterCachePrepare,
      Kind.PrinterCachePrepareResult,
      Kind.PrinterCacheDrain,
      Kind.PrinterCacheDrainResult,
      Kind.PrinterResourceSample,
      Kind.PrinterResourceSnapshot,
    ].includes(kind) &&
      header.readBigUInt64BE(12) === 0n) ||
    (kind === Kind.PrinterCacheEvent && length < 12) ||
    (kind === Kind.PrinterCacheSetup && length < 84) ||
    ((kind === Kind.HostInventory || kind === Kind.HostInventoryResult) &&
      header.readBigUInt64BE(12) === 0n) ||
    (kind === Kind.HostInventoryResult && length < 16) ||
    ((kind === Kind.FileCommand || kind === Kind.FileResult) &&
      (length < FILE_METADATA_BYTES || header.readBigUInt64BE(12) === 0n)) ||
    (kind === Kind.MicrophoneState && header.readBigUInt64BE(12) !== 0n) ||
    (kind === Kind.ClipboardState && header.readBigUInt64BE(12) !== 0n) ||
    (kind === Kind.PrinterJobReady && header.readBigUInt64BE(12) !== 0n) ||
    (kind === Kind.MediaDirty && header.readBigUInt64BE(12) !== 0n) ||
    ((kind === Kind.HostPortActivity || kind === Kind.HostPortActivityV2) &&
      header.readBigUInt64BE(12) !== 0n) ||
    ((kind === Kind.ConnectWithPortAudit ||
      kind === Kind.ConnectWithPortAuditV2) &&
      header.readBigUInt64BE(12) === 0n) ||
    (kind === Kind.VerifiedPeer && header.readBigUInt64BE(12) !== 0n) ||
    ((kind === Kind.ClipboardCommand || kind === Kind.ClipboardResult) &&
      (length < CLIPBOARD_METADATA_BYTES ||
        header.readBigUInt64BE(12) === 0n)) ||
    (![
      Kind.HelloAck,
      Kind.Configure,
      Kind.Secret,
      Kind.Frame,
      Kind.FrameAvc,
      Kind.CursorUpdate,
      Kind.InputText,
      Kind.InputTouch,
      Kind.AudioOpus,
      Kind.MicrophoneOpus,
      Kind.ClipboardCommand,
      Kind.ClipboardResult,
      Kind.FileCommand,
      Kind.FileResult,
      Kind.HostInventoryResult,
      Kind.PrinterCacheEvent,
      Kind.PrinterCacheSetup,
    ].includes(kind) &&
      length !== payloadLimit(kind)) ||
    (kind === Kind.Frame && length < 24) ||
    (kind === Kind.FrameAvc && length < 28) ||
    (kind === Kind.CursorUpdate && length < CURSOR_METADATA_BYTES) ||
    (kind === Kind.InputText && (length === 0 || length % 2 !== 0)) ||
    (kind === Kind.InputTouch &&
      length !== TOUCH_INPUT_BYTES &&
      length !== 24) ||
    (kind === Kind.AudioOpus &&
      (length < OPUS_AUDIO_MIN_PACKET_BYTES ||
        header.readBigUInt64BE(12) !== 0n)) ||
    (kind === Kind.MicrophoneOpus && length < MICROPHONE_OPUS_MIN_BYTES) ||
    ((kind === Kind.AudioReset ||
      kind === Kind.AudioResetResult ||
      kind === Kind.MicrophonePcm ||
      kind === Kind.MicrophoneResult ||
      kind === Kind.MicrophoneReset ||
      kind === Kind.MicrophoneResetResult ||
      kind === Kind.MicrophoneOpus) &&
      header.readBigUInt64BE(12) === 0n)
  ) {
    throw new ProtocolError();
  }
  return { kind, requestId: header.readBigUInt64BE(12), length };
}

export function encodePacket(packet: Packet): Buffer {
  if (packet.requestId < 0n || packet.requestId > 0xffffffffffffffffn)
    throw new ProtocolError();
  const header = Buffer.alloc(HEADER_BYTES);
  header.write('RWI1');
  header.writeUInt16BE(IPC_VERSION, 4);
  header.writeUInt16BE(packet.kind, 6);
  header.writeBigUInt64BE(packet.requestId, 12);
  header.writeUInt32BE(packet.payload.length, 20);
  decodeHeader(header);
  return Buffer.concat([header, packet.payload]);
}

/** Incremental framed-stream parser; allocates payload only after validating the header. */
export class PacketDecoder {
  private header = Buffer.alloc(HEADER_BYTES);
  private headerUsed = 0;
  private body: Buffer | undefined;
  private bodyUsed = 0;
  private current: ReturnType<typeof decodeHeader> | undefined;
  private failed = false;

  push(chunk: Buffer, onPacket: (packet: Packet) => void): void {
    if (this.failed) throw new ProtocolError();
    let offset = 0;
    try {
      while (offset < chunk.length) {
        if (!this.current) {
          const copied = Math.min(
            HEADER_BYTES - this.headerUsed,
            chunk.length - offset,
          );
          chunk.copy(this.header, this.headerUsed, offset, offset + copied);
          this.headerUsed += copied;
          offset += copied;
          if (this.headerUsed !== HEADER_BYTES) continue;
          this.current = decodeHeader(this.header);
          this.body = Buffer.alloc(this.current.length);
        }
        const current = this.current;
        const body = this.body!;
        const copied = Math.min(
          body.length - this.bodyUsed,
          chunk.length - offset,
        );
        chunk.copy(body, this.bodyUsed, offset, offset + copied);
        this.bodyUsed += copied;
        offset += copied;
        if (this.bodyUsed === body.length) {
          this.current = undefined;
          this.body = undefined;
          this.headerUsed = 0;
          this.bodyUsed = 0;
          onPacket({
            kind: current.kind,
            requestId: current.requestId,
            payload: body,
          });
        }
      }
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }

  finish(): void {
    if (this.failed || this.headerUsed !== 0 || this.current)
      throw new ProtocolError();
  }
}

export function helloPayload(): Buffer {
  const payload = Buffer.alloc(8);
  payload.writeUInt16BE(IPC_VERSION, 0);
  payload.writeUInt16BE(IPC_VERSION, 2);
  return payload;
}

export interface WorkerBuild {
  protocolVersion: number;
  capabilities: {
    lifecycle: boolean;
    rdp: boolean;
    connectCore: boolean;
    jpegCapture: boolean;
    h264Capture: boolean;
    basicInput: boolean;
    unicodeInput: boolean;
    pipelineStats: boolean;
    cursor: boolean;
    videoQuality: boolean;
    mediaDirtyNotify?: true;
    displayControl: boolean;
    touchInput: boolean;
    pcmOutput: boolean;
    opusOutput: boolean;
    audioReset: boolean;
    pcmInput: boolean;
    microphoneReset: boolean;
    opusInput: boolean;
    audioBuffer200: boolean;
    clipboardText: boolean;
    clipboardRevoke: boolean;
    clipboardHtml?: true;
    clipboardImage?: true;
    fileService?: true;
    managedDrives?: true;
    hostDrives?: true;
    xrdpLegacyDelete?: true;
    hostDeviceInventory?: true;
    verifiedPeer?: true;
    printerCacheControl?: true;
    browserSpool?: true;
    hostPorts?: true;
    hostParallel?: true;
    hostPortActivity?: true;
    hostPortActivityV2?: true;
    rdpProxy?: true;
    rdpProxyIpv6?: true;
    rdpProxyAuth?: true;
    rdpGateway?: true;
    rdpRestrictedAdmin?: true;
    rdpTlsSecurityLevel?: true;
    rdpServerName?: true;
    certificateValidity?: true;
    freeRdpLogging?: true;
    performanceSettings: boolean;
    ipSettings: boolean;
    processResourceBatch?: true;
    penInput: false;
  };
  bridgeVersion: string;
  gitCommit: string;
  freeRdpVersion: string | null;
  targetFreeRdpVersion: string;
  os: string;
  arch: string;
  transport: string;
}

export function decodeBuild(payload: Buffer): WorkerBuild {
  if (payload.length < 4 || payload.readUInt16BE(0) !== IPC_VERSION)
    throw new ProtocolError();
  const capabilities = payload.readUInt16BE(2);
  if (
    (capabilities & ~65535) !== 0 ||
    !(capabilities & 1) ||
    ((capabilities & 65528) !== 0 && (capabilities & 4) === 0) ||
    ((capabilities & 16384) !== 0 && (capabilities & 12288) === 0) ||
    ((capabilities & 3072) !== 0 && (capabilities & 32) === 0)
  )
    throw new ProtocolError();
  let offset = 4;
  const string = (): string => {
    if (offset + 2 > payload.length) throw new ProtocolError();
    const length = payload.readUInt16BE(offset);
    offset += 2;
    if (offset + length > payload.length || length > 256)
      throw new ProtocolError();
    const result = new TextDecoder('utf-8', { fatal: true }).decode(
      payload.subarray(offset, offset + length),
    );
    offset += length;
    return result;
  };
  const bridgeVersion = string();
  const gitCommit = string();
  const freeRdpVersion = string() || null;
  const targetFreeRdpVersion = string();
  const os = string();
  const arch = string();
  const transport = string();
  // Optional fixed schema-1 extension; old peers have no trailing bytes.
  let extensions = 0;
  let extensions2 = 0;
  if (offset !== payload.length) {
    if (
      payload.length - offset < 8 ||
      payload.readUInt16BE(offset) !== 1 ||
      payload.readUInt16BE(offset + 2) !== 0
    )
      throw new ProtocolError();
    extensions = payload.readUInt32BE(offset + 4);
    if (
      (extensions & ~2147483647) !== 0 ||
      ((extensions & 1073741824) !== 0 && !(capabilities & 4)) ||
      ((extensions & 536870912) !== 0 && !(capabilities & 4)) ||
      ((extensions & 268435456) !== 0 && !(capabilities & 4)) ||
      ((extensions & 134217728) !== 0 && !(capabilities & 4)) ||
      ((extensions & 16777216) !== 0 && !(capabilities & 4)) ||
      ((extensions & 33554432) !== 0 && !(capabilities & 4)) ||
      ((extensions & 67108864) !== 0 && !(capabilities & 4)) ||
      ((extensions & 8388608) !== 0 && !(extensions & 2097152)) ||
      ((extensions & 4194304) !== 0 && !(extensions & 2097152)) ||
      ((extensions & 2097152) !== 0 && !(capabilities & 4)) ||
      ((extensions & 1048576) !== 0 && !(extensions & 524288)) ||
      ((extensions & 524288) !== 0 && !(extensions & 131072)) ||
      ((extensions & 262144) !== 0 && !(extensions & 131072)) ||
      ((extensions & 131072) !== 0 &&
        (!(extensions & 2048) || !(extensions & 8192))) ||
      ((extensions & 65536) !== 0 &&
        (!(extensions & 32768) || !(extensions & 1024))) ||
      ((extensions & 32768) !== 0 &&
        (!(extensions & 16384) || !(capabilities & 4))) ||
      ((extensions & 16384) !== 0 && !(capabilities & 4)) ||
      ((extensions & 8192) !== 0 && !['windows', 'linux'].includes(os)) ||
      ((extensions & 4096) !== 0 && !(extensions & 2048)) ||
      ((extensions & 2048) !== 0 &&
        (!(extensions & 1024) ||
          !(capabilities & 4) ||
          !['windows', 'linux'].includes(os))) ||
      ((extensions & 1024) !== 0 && !['windows', 'linux'].includes(os)) ||
      ((extensions & 1) !== 0 && !(capabilities & 32768)) ||
      ((extensions & 2) !== 0 && (!(extensions & 1) || !(capabilities & 4))) ||
      ((extensions & 4) !== 0 && !(capabilities & 4096)) ||
      ((extensions & 8) !== 0 && !(capabilities & 4)) ||
      ((extensions & 16) !== 0 && !(extensions & 8)) ||
      ((extensions & 32) !== 0 &&
        (!(capabilities & 4) || !(capabilities & 256))) ||
      ((extensions & 64) !== 0 && !(capabilities & 4)) ||
      ((extensions & 128) !== 0 && os !== 'windows') ||
      ((extensions & 256) !== 0 &&
        ((extensions & 24) !== 24 || !(capabilities & 4))) ||
      ((extensions & 512) !== 0 &&
        ((extensions & 24) !== 24 || !(capabilities & 4)))
    )
      throw new ProtocolError();
    offset += 8;
    // Optional fixed schema-2 extension carries feature bits beyond the
    // exhausted 32-bit schema-1 extension mask.
    if (offset !== payload.length) {
      if (
        payload.length - offset !== 8 ||
        payload.readUInt16BE(offset) !== 2 ||
        payload.readUInt16BE(offset + 2) !== 0
      )
        throw new ProtocolError();
      extensions2 = payload.readUInt32BE(offset + 4);
      if (
        (extensions2 & ~1) !== 0 ||
        ((extensions2 & 1) !== 0 &&
          (!(capabilities & 4) || !(extensions & 2048)))
      )
        throw new ProtocolError();
      offset += 8;
    }
  }
  if (
    offset !== payload.length ||
    (Boolean(capabilities & 6) && !freeRdpVersion)
  )
    throw new ProtocolError();
  return {
    protocolVersion: IPC_VERSION,
    capabilities: {
      lifecycle: true,
      rdp: Boolean(capabilities & 2),
      connectCore: Boolean(capabilities & 4),
      jpegCapture: Boolean(capabilities & 8),
      h264Capture: Boolean(capabilities & 16),
      basicInput: Boolean(capabilities & 32),
      unicodeInput: Boolean(capabilities & 1024),
      pipelineStats: Boolean(capabilities & 64),
      cursor: Boolean(capabilities & 128),
      videoQuality: Boolean(capabilities & 256),
      ...((extensions & 1073741824) !== 0
        ? { mediaDirtyNotify: true as const }
        : {}),
      displayControl: Boolean(capabilities & 512),
      touchInput: Boolean(capabilities & 2048),
      pcmOutput: Boolean(capabilities & 4096),
      opusOutput: Boolean(capabilities & 8192),
      audioReset: Boolean(capabilities & 16384),
      pcmInput: Boolean(capabilities & 32768),
      microphoneReset: Boolean(extensions & 1),
      opusInput: Boolean(extensions & 2),
      audioBuffer200: Boolean(extensions & 4),
      clipboardText: Boolean(extensions & 8),
      clipboardRevoke: Boolean(extensions & 16),
      ...((extensions & 256) !== 0 ? { clipboardHtml: true as const } : {}),
      ...((extensions & 512) !== 0 ? { clipboardImage: true as const } : {}),
      ...((extensions & 1024) !== 0 ? { fileService: true as const } : {}),
      ...((extensions & 2048) !== 0 ? { managedDrives: true as const } : {}),
      ...((extensions2 & 1) !== 0 ? { hostDrives: true as const } : {}),
      ...((extensions & 4096) !== 0 ? { xrdpLegacyDelete: true as const } : {}),
      ...((extensions & 16384) !== 0 ? { verifiedPeer: true as const } : {}),
      ...((extensions & 65536) !== 0 ? { browserSpool: true as const } : {}),
      ...((extensions & 131072) !== 0 ? { hostPorts: true as const } : {}),
      ...((extensions & 262144) !== 0 ? { hostParallel: true as const } : {}),
      ...((extensions & 2097152) !== 0 ? { rdpProxy: true as const } : {}),
      ...((extensions & 4194304) !== 0 ? { rdpProxyIpv6: true as const } : {}),
      ...((extensions & 8388608) !== 0 ? { rdpProxyAuth: true as const } : {}),
      ...((extensions & 268435456) !== 0 ? { rdpGateway: true as const } : {}),
      ...((extensions & 536870912) !== 0
        ? { rdpRestrictedAdmin: true as const }
        : {}),
      ...((extensions & 16777216) !== 0
        ? { rdpTlsSecurityLevel: true as const }
        : {}),
      ...((extensions & 33554432) !== 0
        ? { rdpServerName: true as const }
        : {}),
      ...((extensions & 67108864) !== 0
        ? { certificateValidity: true as const }
        : {}),
      ...((extensions & 134217728) !== 0
        ? { freeRdpLogging: true as const }
        : {}),
      ...((extensions & 1048576) !== 0
        ? { hostPortActivityV2: true as const }
        : {}),
      ...((extensions & 524288) !== 0
        ? { hostPortActivity: true as const }
        : {}),
      ...((extensions & 32768) !== 0
        ? { printerCacheControl: true as const }
        : {}),
      ...((extensions & 8192) !== 0
        ? { hostDeviceInventory: true as const }
        : {}),
      performanceSettings: Boolean(extensions & 32),
      ipSettings: Boolean(extensions & 64),
      ...((extensions & 128) !== 0
        ? { processResourceBatch: true as const }
        : {}),
      penInput: false,
    },
    bridgeVersion,
    gitCommit,
    freeRdpVersion,
    targetFreeRdpVersion,
    os,
    arch,
    transport,
  };
}

export type SessionState =
  | 'created'
  | 'starting'
  | 'connecting'
  | 'awaiting-user'
  | 'connected'
  | 'reconnecting'
  | 'closing'
  | 'closed'
  | 'failed';

export interface BridgeFailure {
  code: string;
  message: string;
  retryable: boolean;
}
export interface PipelineStats {
  rdpChecks: number;
  paints: number;
  encodedFrames: number;
  encodeMeanUs: number;
  encodeP95Us: number;
  encodeMaxUs: number;
  maxReadBatch: number;
  maxReadBatchUs: number;
  paintToSendFrames: number;
  paintToSendMeanUs: number;
  paintToSendP95Us: number;
  paintToSendMaxUs: number;
}
export function decodePipelineStats(payload: Buffer): PipelineStats {
  if (payload.length !== 96) throw new ProtocolError();
  const values = Array.from({ length: 12 }, (_, i) =>
    Number(payload.readBigUInt64BE(i * 8)),
  );
  if (values.some((value) => !Number.isSafeInteger(value)))
    throw new ProtocolError();
  const [
    rdpChecks,
    paints,
    encodedFrames,
    encodeMeanUs,
    encodeP95Us,
    encodeMaxUs,
    maxReadBatch,
    maxReadBatchUs,
    paintToSendFrames,
    paintToSendMeanUs,
    paintToSendP95Us,
    paintToSendMaxUs,
  ] = values as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (
    encodeMeanUs > encodeMaxUs ||
    encodeP95Us > encodeMaxUs ||
    maxReadBatch > rdpChecks ||
    paintToSendFrames > encodedFrames ||
    paintToSendMeanUs > paintToSendMaxUs ||
    paintToSendP95Us > paintToSendMaxUs ||
    (paintToSendFrames === 0 &&
      (paintToSendMeanUs !== 0 ||
        paintToSendP95Us !== 0 ||
        paintToSendMaxUs !== 0))
  )
    throw new ProtocolError();
  return {
    rdpChecks,
    paints,
    encodedFrames,
    encodeMeanUs,
    encodeP95Us,
    encodeMaxUs,
    maxReadBatch,
    maxReadBatchUs,
    paintToSendFrames,
    paintToSendMeanUs,
    paintToSendP95Us,
    paintToSendMaxUs,
  };
}

export interface DeviceCapability {
  name: string;
  supported: boolean;
  origins: Array<'bridge-host' | 'browser-virtual' | 'companion'>;
  requires: string[];
  policy: 'disabled-by-default' | 'enabled';
}

export function validRdpProxyHost(host: string): boolean {
  if (typeof host === 'string' && host.includes(':'))
    return /^[0-9a-f:.]+$/i.test(host) && !/[\r\n]/.test(host) && isIPv6(host);
  return (
    typeof host === 'string' &&
    host.length <= 253 &&
    host
      .split('.')
      .every(
        (label) =>
          /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label) &&
          !/[\r\n]/.test(label),
      )
  );
}

export interface ConnectionSettings {
  proxy?: { type: 'http' | 'socks5'; host: string; port: number; auth?: true };
  restrictedAdmin?: 'password' | 'nt-hash';
  gateway?: {
    host: string;
    port: number;
    transport: 'auto' | 'http' | 'rpc';
    mode: 'same' | 'separate' | 'access-token';
    username?: string;
    domain?: string;
  };
  tlsSecurityLevel?: number;
  serverName?: string;
  drives?: ManagedDriveDescriptor[];
  hostDrives?: readonly HostDriveDescriptor[];
  serial?: HostSerialDescriptor[];
  parallel?: HostParallelDescriptor[];
  host: string;
  username: string;
  domain: string;
  port: number;
  width: number;
  height: number;
  colorDepth: number;
  security: 0 | 1 | 2;
  certificatePolicy: 0 | 1;
  minimumTls: 2 | 3;
  connectMs: number;
  tcpAckMs: number;
  dynamicResolution?: boolean;
  touch?: boolean;
  pcmOutput?: boolean;
  opusOutput?: boolean;
  pcmInput?: boolean;
  opusInput?: boolean;
  audioBuffer200?: boolean;
  clipboard?: {
    toServer: boolean;
    fromServer: boolean;
    maximum: number;
    html?: boolean;
    image?: boolean;
  };
  performance?: { mask: number; values: number };
  ip?: { mask: number; preferIPv6: number; forceIpVersion: number };
  videoQuality?: {
    h264Fps: number;
    jpegFps: number;
    jpegQuality: number;
    targetBitrate: number;
    maxBitrate: number;
  };
  diagnostics?: {
    freeRdpLogLevel?:
      | 'OFF'
      | 'FATAL'
      | 'ERROR'
      | 'WARN'
      | 'INFO'
      | 'DEBUG'
      | 'TRACE';
    freeRdpLogFilters?: string[];
  };
}
const freeRdpLogLevelValues = {
  TRACE: 0,
  DEBUG: 1,
  INFO: 2,
  WARN: 3,
  ERROR: 4,
  FATAL: 5,
  OFF: 6,
} as const;
const freeRdpLogFilterPattern =
  /^[A-Za-z0-9_*-]+(?:\.[A-Za-z0-9_*-]+)*:(?:OFF|FATAL|ERROR|WARN|INFO|DEBUG|TRACE)$/;
/** Versioned non-secret connection settings. Passwords use a separate message class. */
export function encodeConnectionSettings(c: ConnectionSettings): Buffer {
  const connectionBytes = (
    value: unknown,
    maximum: number,
    allowEmpty = false,
  ): Buffer => {
    if (typeof value !== 'string' || (!allowEmpty && !value.length))
      throw new ProtocolError();
    const bytes = Buffer.from(value, 'utf8');
    if (
      bytes.length > maximum ||
      value.includes('\0') ||
      new TextDecoder('utf-8', { fatal: true }).decode(bytes) !== value
    )
      throw new ProtocolError();
    return bytes;
  };
  const gateway = c.gateway;
  if (gateway !== undefined) {
    if (
      !gateway ||
      typeof gateway !== 'object' ||
      Array.isArray(gateway) ||
      c.proxy !== undefined ||
      c.restrictedAdmin !== undefined ||
      Object.keys(gateway).some(
        (key) =>
          !['host', 'port', 'transport', 'mode', 'username', 'domain'].includes(
            key,
          ),
      ) ||
      !validRdpProxyHost(gateway.host) ||
      !Number.isInteger(gateway.port) ||
      gateway.port < 1 ||
      gateway.port > 65535 ||
      !['auto', 'http', 'rpc'].includes(gateway.transport) ||
      !['same', 'separate', 'access-token'].includes(gateway.mode)
    )
      throw new ProtocolError();
    if (gateway.mode === 'separate') {
      connectionBytes(gateway.username, 256);
      if (gateway.domain !== undefined)
        connectionBytes(gateway.domain, 256, true);
    } else if (gateway.username !== undefined || gateway.domain !== undefined)
      throw new ProtocolError();
    if (typeof c.username !== 'string' || !c.username.length)
      throw new ProtocolError();
  }
  const restrictedAdmin = c.restrictedAdmin;
  if (restrictedAdmin !== undefined) {
    if (
      !['password', 'nt-hash'].includes(restrictedAdmin) ||
      gateway !== undefined ||
      c.proxy !== undefined ||
      typeof c.username !== 'string' ||
      !c.username.length ||
      c.security === 2
    )
      throw new ProtocolError();
  }
  let diagnostics = c.diagnostics;
  if (diagnostics !== undefined) {
    if (
      !diagnostics ||
      typeof diagnostics !== 'object' ||
      Array.isArray(diagnostics) ||
      Object.keys(diagnostics).some(
        (key) => !['freeRdpLogLevel', 'freeRdpLogFilters'].includes(key),
      ) ||
      (diagnostics.freeRdpLogLevel !== undefined &&
        !(diagnostics.freeRdpLogLevel in freeRdpLogLevelValues)) ||
      (diagnostics.freeRdpLogFilters !== undefined &&
        (!Array.isArray(diagnostics.freeRdpLogFilters) ||
          diagnostics.freeRdpLogFilters.length > 16 ||
          diagnostics.freeRdpLogFilters.some(
            (filter) =>
              typeof filter !== 'string' ||
              filter.length > 256 ||
              !freeRdpLogFilterPattern.test(filter),
          )))
    )
      throw new ProtocolError();
    if (
      diagnostics.freeRdpLogLevel === undefined &&
      (!diagnostics.freeRdpLogFilters ||
        diagnostics.freeRdpLogFilters.length === 0)
    )
      diagnostics = undefined;
  }
  if (
    (c.dynamicResolution !== undefined &&
      typeof c.dynamicResolution !== 'boolean') ||
    (c.touch !== undefined && typeof c.touch !== 'boolean') ||
    (c.pcmOutput !== undefined && typeof c.pcmOutput !== 'boolean') ||
    (c.opusOutput !== undefined && typeof c.opusOutput !== 'boolean') ||
    (c.pcmInput !== undefined && typeof c.pcmInput !== 'boolean') ||
    (c.opusInput !== undefined && typeof c.opusInput !== 'boolean') ||
    (c.audioBuffer200 !== undefined && typeof c.audioBuffer200 !== 'boolean') ||
    (c.audioBuffer200 === true && !c.pcmOutput && !c.opusOutput) ||
    (c.pcmOutput === true && c.opusOutput === true) ||
    (c.pcmInput === true && c.opusInput === true)
  )
    throw new ProtocolError();
  if (
    c.clipboard &&
    (typeof c.clipboard !== 'object' ||
      typeof c.clipboard.toServer !== 'boolean' ||
      typeof c.clipboard.fromServer !== 'boolean' ||
      (!c.clipboard.toServer && !c.clipboard.fromServer) ||
      !Number.isInteger(c.clipboard.maximum) ||
      c.clipboard.maximum < 1 ||
      c.clipboard.maximum > 16777216 ||
      (c.clipboard.html !== undefined &&
        typeof c.clipboard.html !== 'boolean') ||
      (c.clipboard.image !== undefined &&
        typeof c.clipboard.image !== 'boolean'))
  )
    throw new ProtocolError();
  if (c.clipboard !== undefined && !c.clipboard) throw new ProtocolError();
  if (
    c.performance !== undefined &&
    (!c.performance ||
      typeof c.performance !== 'object' ||
      Array.isArray(c.performance) ||
      !Number.isInteger(c.performance.mask) ||
      c.performance.mask < 0 ||
      c.performance.mask > 63 ||
      !Number.isInteger(c.performance.values) ||
      c.performance.values < 0 ||
      c.performance.values > 63 ||
      (c.performance.values & ~c.performance.mask) !== 0)
  )
    throw new ProtocolError();
  if (
    c.ip !== undefined &&
    (!c.ip ||
      typeof c.ip !== 'object' ||
      Array.isArray(c.ip) ||
      !Number.isInteger(c.ip.mask) ||
      c.ip.mask < 0 ||
      c.ip.mask > 3 ||
      ![0, 1].includes(c.ip.preferIPv6) ||
      ![0, 4, 6].includes(c.ip.forceIpVersion) ||
      (!(c.ip.mask & 1) && c.ip.preferIPv6 !== 0) ||
      (!(c.ip.mask & 2) && c.ip.forceIpVersion !== 0))
  )
    throw new ProtocolError();
  if (
    (c.tlsSecurityLevel !== undefined &&
      (!Number.isInteger(c.tlsSecurityLevel) ||
        c.tlsSecurityLevel < 0 ||
        c.tlsSecurityLevel > 5)) ||
    (c.serverName !== undefined &&
      (typeof c.serverName !== 'string' ||
        c.serverName.length > 253 ||
        !validRdpProxyHost(c.serverName)))
  )
    throw new ProtocolError();
  const hostDrives =
    c.hostDrives === undefined ? undefined : hostDriveDescriptors(c.hostDrives);
  const schema =
    hostDrives !== undefined
      ? 24
      : restrictedAdmin !== undefined
        ? 22
        : gateway
          ? 21
          : diagnostics
            ? 20
            : c.tlsSecurityLevel !== undefined || c.serverName !== undefined
              ? 19
              : c.proxy !== undefined
                ? c.proxy.auth
                  ? 18
                  : 17
                : c.serial !== undefined || c.parallel !== undefined
                  ? 16
                  : c.drives !== undefined
                    ? 15
                    : c.clipboard?.image === true
                      ? 14
                      : c.clipboard?.html === true
                        ? 13
                        : c.ip !== undefined
                          ? 12
                          : c.performance !== undefined
                            ? 11
                            : c.clipboard
                              ? 10
                              : c.audioBuffer200
                                ? 9
                                : c.opusInput
                                  ? 8
                                  : c.pcmInput
                                    ? 7
                                    : c.opusOutput
                                      ? 6
                                      : c.pcmOutput
                                        ? 5
                                        : c.touch
                                          ? 4
                                          : c.dynamicResolution
                                            ? 3
                                            : c.videoQuality
                                              ? 2
                                              : 1;
  const parts: Buffer[] = [Buffer.from([0, schema])];
  let encodedManagedDrives: ManagedDriveDescriptor[] = [];
  for (const [value, maximum] of [
    [c.host, 253],
    [c.username, 256],
    [c.domain, 256],
  ] as const) {
    const bytes = Buffer.from(value, 'utf8');
    if (
      bytes.length > maximum ||
      value.includes('\0') ||
      new TextDecoder('utf-8', { fatal: true }).decode(bytes) !== value
    )
      throw new ProtocolError();
    const length = Buffer.alloc(2);
    length.writeUInt16BE(bytes.length);
    parts.push(length, bytes);
  }
  if (
    !c.host ||
    /[\s\u0000-\u001f]/u.test(c.host) ||
    !Number.isInteger(c.port) ||
    c.port < 1 ||
    c.port > 65535 ||
    !Number.isInteger(c.width) ||
    c.width < 1 ||
    c.width > 7680 ||
    !Number.isInteger(c.height) ||
    c.height < 1 ||
    c.height > 4320 ||
    ![16, 24, 32].includes(c.colorDepth) ||
    ![0, 1, 2].includes(c.security) ||
    ![0, 1].includes(c.certificatePolicy) ||
    ![2, 3].includes(c.minimumTls) ||
    !Number.isInteger(c.connectMs) ||
    c.connectMs < 100 ||
    c.connectMs > 120000 ||
    !Number.isInteger(c.tcpAckMs) ||
    c.tcpAckMs < 100 ||
    c.tcpAckMs > 120000
  )
    throw new ProtocolError();
  const fixed = Buffer.alloc(20);
  fixed.writeUInt16BE(c.port, 0);
  fixed.writeUInt16BE(c.width, 2);
  fixed.writeUInt16BE(c.height, 4);
  fixed.writeUInt16BE(c.colorDepth, 6);
  fixed[8] = c.security;
  fixed[9] = c.certificatePolicy;
  fixed[10] = c.minimumTls;
  fixed.writeUInt32BE(c.connectMs, 12);
  fixed.writeUInt32BE(c.tcpAckMs, 16);
  parts.push(fixed);
  if (c.videoQuality || schema >= 3) {
    const q = c.videoQuality ?? {
      h264Fps: 30,
      jpegFps: 20,
      jpegQuality: 80,
      targetBitrate: 4000000,
      maxBitrate: 4000000,
    };
    if (
      !Number.isInteger(q.h264Fps) ||
      q.h264Fps < 1 ||
      q.h264Fps > 30 ||
      !Number.isInteger(q.jpegFps) ||
      q.jpegFps < 1 ||
      q.jpegFps > 20 ||
      !Number.isInteger(q.jpegQuality) ||
      q.jpegQuality < 1 ||
      q.jpegQuality > 100 ||
      !Number.isInteger(q.targetBitrate) ||
      q.targetBitrate < 100000 ||
      q.targetBitrate > 20000000 ||
      !Number.isInteger(q.maxBitrate) ||
      q.maxBitrate < q.targetBitrate ||
      q.maxBitrate > 20000000
    )
      throw new ProtocolError();
    const media = Buffer.alloc(12);
    media[0] = q.h264Fps;
    media[1] = q.jpegFps;
    media[2] = q.jpegQuality;
    media.writeUInt32BE(q.targetBitrate, 4);
    media.writeUInt32BE(q.maxBitrate, 8);
    parts.push(media);
  }
  if (schema >= 3) {
    const flags = Buffer.alloc(4);
    flags.writeUInt32BE(
      (c.dynamicResolution ? 1 : 0) |
        (c.touch ? 2 : 0) |
        (c.pcmOutput ? 4 : 0) |
        (c.opusOutput ? 8 : 0) |
        (c.pcmInput ? 16 : 0) |
        (c.opusInput ? 32 : 0) |
        (c.audioBuffer200 ? 64 : 0) |
        (c.clipboard?.toServer ? 128 : 0) |
        (c.clipboard?.fromServer ? 256 : 0) |
        (c.clipboard?.html ? 512 : 0) |
        (c.clipboard?.image ? 1024 : 0),
    );
    parts.push(flags);
  }
  if (schema >= 10) {
    const maximum = Buffer.alloc(4);
    maximum.writeUInt32BE(c.clipboard?.maximum ?? 0);
    parts.push(maximum);
  }
  if (schema >= 11)
    parts.push(
      Buffer.from([c.performance?.mask ?? 0, c.performance?.values ?? 0]),
    );
  if (schema >= 12)
    parts.push(
      Buffer.from([
        c.ip?.mask ?? 0,
        c.ip?.preferIPv6 ?? 0,
        c.ip?.forceIpVersion ?? 0,
      ]),
    );
  if (schema >= 15) {
    const drives =
      schema >= 16 && c.drives === undefined
        ? []
        : managedDriveDescriptors(c.drives);
    encodedManagedDrives = drives;
    const count = Buffer.alloc(2);
    count.writeUInt16BE(drives.length);
    parts.push(count);
    for (const drive of drives) {
      for (const text of [drive.name, drive.subdir]) {
        const data = Buffer.from(text, 'utf8'),
          length = Buffer.alloc(2);
        length.writeUInt16BE(data.length);
        parts.push(length, data);
      }
      parts.push(Buffer.from([drive.readOnly ? 1 : 0, 0]));
    }
  }
  if (schema >= 16) {
    const serial =
      c.serial === undefined || (Array.isArray(c.serial) && !c.serial.length)
        ? []
        : hostSerialDescriptors(c.serial);
    const parallel =
      c.parallel === undefined ||
      (Array.isArray(c.parallel) && !c.parallel.length)
        ? []
        : hostParallelDescriptors(c.parallel);
    if (schema === 16 && !serial.length && !parallel.length)
      throw new ProtocolError();
    const serialCount = Buffer.alloc(2);
    serialCount.writeUInt16BE(serial.length);
    parts.push(serialCount);
    for (const port of serial) {
      for (const text of [port.name, port.path, port.driver ?? '']) {
        const data = Buffer.from(text, 'utf8'),
          length = Buffer.alloc(2);
        length.writeUInt16BE(data.length);
        parts.push(length, data);
      }
      parts.push(Buffer.from([port.permissive ? 1 : 0, 0]));
    }
    const parallelCount = Buffer.alloc(2);
    parallelCount.writeUInt16BE(parallel.length);
    parts.push(parallelCount);
    for (const port of parallel) {
      for (const text of [port.name, port.path]) {
        const data = Buffer.from(text, 'utf8'),
          length = Buffer.alloc(2);
        length.writeUInt16BE(data.length);
        parts.push(length, data);
      }
      parts.push(Buffer.from([0, 0]));
    }
  }
  if (schema >= 17) {
    if (c.proxy !== undefined) {
      const { type, port, host } = c.proxy;
      if (
        !validRdpProxyHost(host) ||
        !validRdpProxyHost(c.host) ||
        (type !== 'http' && type !== 'socks5') ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        Object.keys(c.proxy).some(
          (key) => !['type', 'port', 'host', 'auth'].includes(key),
        ) ||
        (c.proxy.auth !== undefined && c.proxy.auth !== true)
      )
        throw new ProtocolError();
      const route = Buffer.alloc(6);
      route[0] = type === 'http' ? 1 : 2;
      route[1] = c.proxy.auth === true ? 1 : 0;
      route.writeUInt16BE(port, 2);
      route.writeUInt16BE(host.length, 4);
      parts.push(route, Buffer.from(host, 'ascii'));
    } else {
      if (
        schema !== 19 &&
        schema !== 20 &&
        schema !== 21 &&
        schema !== 22 &&
        schema !== 24
      )
        throw new ProtocolError();
      parts.push(Buffer.alloc(6)); // Direct route: type/auth 0, port/host 0.
    }
  }
  if (schema >= 19) {
    parts.push(Buffer.from([c.tlsSecurityLevel ?? 2]));
    const serverName = Buffer.from(c.serverName ?? '', 'utf8');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(serverName.length);
    parts.push(length, serverName);
  }
  if (schema >= 20) {
    const selected = diagnostics ?? {};
    parts.push(
      Buffer.from([freeRdpLogLevelValues[selected.freeRdpLogLevel ?? 'OFF']]),
    );
    const filters = selected.freeRdpLogFilters ?? [];
    const count = Buffer.alloc(2);
    count.writeUInt16BE(filters.length);
    parts.push(count);
    for (const filter of filters) {
      const data = Buffer.from(filter, 'ascii');
      const length = Buffer.alloc(2);
      length.writeUInt16BE(data.length);
      parts.push(length, data);
    }
  }
  const encodeGateway = (
    selected: NonNullable<ConnectionSettings['gateway']>,
  ) => {
    parts.push(
      Buffer.from([
        selected.mode === 'same' ? 0 : selected.mode === 'separate' ? 1 : 2,
        selected.transport === 'auto'
          ? 0
          : selected.transport === 'http'
            ? 1
            : 2,
      ]),
    );
    const port = Buffer.alloc(2);
    port.writeUInt16BE(selected.port);
    parts.push(port);
    for (const [value, maximum, allowEmpty] of [
      [selected.host, 253, false],
      [
        selected.mode === 'separate' ? selected.username : '',
        256,
        selected.mode !== 'separate',
      ],
      [selected.mode === 'separate' ? (selected.domain ?? '') : '', 256, true],
    ] as const) {
      const data = connectionBytes(value, maximum, allowEmpty);
      const length = Buffer.alloc(2);
      length.writeUInt16BE(data.length);
      parts.push(length, data);
    }
  };
  if (schema === 21 && gateway) encodeGateway(gateway);
  if (schema === 22)
    parts.push(Buffer.from([restrictedAdmin === 'nt-hash' ? 2 : 1]));
  if (schema === 24 && hostDrives) {
    if (encodedManagedDrives.length + hostDrives.length > MAX_MANAGED_DRIVES)
      throw new ProtocolError();
    const driveKeys = new Set<string>();
    for (const drive of [...encodedManagedDrives, ...hostDrives]) {
      const key = drive.name.slice(0, 7).toUpperCase();
      if (driveKeys.has(key)) throw new ProtocolError();
      driveKeys.add(key);
    }
    parts.push(Buffer.from([gateway ? 1 : 0]));
    if (gateway) encodeGateway(gateway);
    parts.push(
      Buffer.from([
        restrictedAdmin === 'nt-hash'
          ? 2
          : restrictedAdmin === 'password'
            ? 1
            : 0,
      ]),
    );
    parts.push(Buffer.alloc(2)); // USB descriptor count: zero in this build.
    const driveCount = Buffer.alloc(2);
    driveCount.writeUInt16BE(hostDrives.length);
    parts.push(driveCount);
    for (const drive of hostDrives) {
      const name = Buffer.from(drive.name, 'ascii');
      const nameLength = Buffer.alloc(2);
      nameLength.writeUInt16BE(name.length);
      parts.push(nameLength, name);
      const path = Buffer.from(drive.path, 'utf8');
      const pathLength = Buffer.alloc(2);
      pathLength.writeUInt16BE(path.length);
      parts.push(pathLength, path);
      parts.push(Buffer.from([drive.readOnly ? 1 : 0, 0]));
    }
  }
  const result = Buffer.concat(parts);
  if (result.length > (schema >= 15 ? MAX_CONFIGURE_BYTES : 2048))
    throw new ProtocolError();
  return result;
}

export type NativeConnectionState = {
  nativeError: number;
  state: 'connecting' | 'awaiting-user' | 'connected' | 'closed' | 'failed';
  error:
    | 'NONE'
    | 'RDP_CONNECT_FAILED'
    | 'RDP_AUTHENTICATION_FAILED'
    | 'RDP_CERTIFICATE_REJECTED'
    | 'RDP_CONNECT_TIMEOUT'
    | 'RDP_PROTOCOL_ERROR'
    | 'RDP_CONNECT_CANCELLED'
    | 'RDP_DISCONNECTED';
};
export function decodeConnectionState(payload: Buffer): NativeConnectionState {
  const states = [
    'connecting',
    'awaiting-user',
    'connected',
    'closed',
    'failed',
  ] as const;
  const errors = [
    'NONE',
    'RDP_CONNECT_FAILED',
    'RDP_AUTHENTICATION_FAILED',
    'RDP_CERTIFICATE_REJECTED',
    'RDP_CONNECT_TIMEOUT',
    'RDP_PROTOCOL_ERROR',
    'RDP_CONNECT_CANCELLED',
    'RDP_DISCONNECTED',
  ] as const;
  if (payload.length !== 8) throw new ProtocolError();
  const state = states[payload.readUInt16BE(0) - 1];
  const error = errors[payload.readUInt16BE(2)];
  if (!state || !error || (state === 'failed') !== (error !== 'NONE'))
    throw new ProtocolError();
  return { state, error, nativeError: payload.readUInt32BE(4) };
}
export function decodeMediaDirty(payload: Buffer): bigint {
  if (payload.length !== 8) throw new ProtocolError();
  const revision = payload.readBigUInt64BE(0);
  if (revision === 0n) throw new ProtocolError();
  return revision;
}
export interface CertificatePrompt {
  challenge: string;
  fingerprint: string;
  untrusted: boolean;
  hostnameMismatch: boolean;
}
export function decodeCertificatePrompt(payload: Buffer): CertificatePrompt {
  if (
    payload.length !== 42 ||
    payload.readBigUInt64BE(0) === 0n ||
    payload.readUInt16BE(8) === 0 ||
    (payload.readUInt16BE(8) & ~3) !== 0
  )
    throw new ProtocolError();
  return {
    challenge: payload.readBigUInt64BE(0).toString(),
    fingerprint: 'sha256:' + payload.subarray(10).toString('hex'),
    untrusted: Boolean(payload.readUInt16BE(8) & 1),
    hostnameMismatch: Boolean(payload.readUInt16BE(8) & 2),
  };
}
export function encodeCertificateDecision(
  prompt: CertificatePrompt,
  accept: boolean,
): Buffer {
  if (
    !/^[1-9][0-9]{0,19}$/.test(prompt.challenge) ||
    !/^sha256:[0-9a-f]{64}$/.test(prompt.fingerprint) ||
    typeof accept !== 'boolean'
  )
    throw new ProtocolError();
  const challenge = BigInt(prompt.challenge);
  if (challenge > 0xffffffffffffffffn) throw new ProtocolError();
  const bytes = Buffer.alloc(41);
  bytes.writeBigUInt64BE(challenge);
  Buffer.from(prompt.fingerprint.slice(7), 'hex').copy(bytes, 8);
  bytes[40] = accept ? 1 : 0;
  return bytes;
}

export interface PortActivity {
  readonly opened: number;
  readonly used: number;
  readonly retiredOnIoError: number;
  readonly closed: number;
  readonly cancelledIo?: number;
}

export function decodeHostPortActivity(bytes: Buffer, version: 1 | 2 = 1) {
  const width = version === 2 ? 20 : 16;
  if (bytes.length !== 2 * width) throw new ProtocolError();
  const read = (offset: number): PortActivity => {
    const opened = bytes.readUInt32BE(offset);
    const used = bytes.readUInt32BE(offset + 4);
    const retiredOnIoError = bytes.readUInt32BE(offset + 8);
    const closed = bytes.readUInt32BE(offset + 12);
    const cancelledIo =
      version === 2 ? bytes.readUInt32BE(offset + 16) : undefined;
    if (
      closed !== opened ||
      used > opened ||
      retiredOnIoError > opened ||
      (cancelledIo !== undefined && cancelledIo > retiredOnIoError)
    )
      throw new ProtocolError();
    return Object.freeze({
      opened,
      used,
      retiredOnIoError,
      closed,
      ...(cancelledIo === undefined ? {} : { cancelledIo }),
    });
  };
  return Object.freeze({ serial: read(0), parallel: read(width) });
}

export function decodePrinterJobReady(bytes: Buffer) {
  if (
    bytes.length !== 24 ||
    bytes.readUInt16BE() !== 1 ||
    bytes.readUInt16BE(2) !== 0
  )
    throw new ProtocolError();
  const sequence = bytes.readUInt32BE(4);
  const nativeId = bytes.readBigUInt64BE(8);
  const size = bytes.readBigUInt64BE(16);
  if (!sequence || sequence > 64 || !nativeId || size > 1073741824n)
    throw new ProtocolError();
  return Object.freeze({ sequence, nativeId, size: Number(size) });
}
