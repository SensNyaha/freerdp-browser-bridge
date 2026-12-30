import { EventEmitter } from 'node:events';
import {
  ManagedFiles,
  FileError,
  resolveManagedFilesPolicy,
  type ManagedFilesOptions,
  type PrintDownload,
  type ManagedFilesPolicy,
} from './managed-files.js';
import type { NativeFileCommand } from './index.js';
import type {
  FreeRdpLogEntry,
  SessionFreeRdpLogEntry,
} from './free-rdp-log.js';
import type { FileRecord } from '@freerdp-bridge/protocol';
import { MicrophoneOwnership } from './microphone-ownership.js';
import {
  ClipboardOwnership,
  type ClipboardGrant,
} from './clipboard-ownership.js';
import type {
  ClipboardReadResult,
  ClipboardHtmlReadResult,
  ClipboardImageReadResult,
} from './index.js';
import {
  wipeClipboardHtml,
  wipeClipboardImage,
} from './clipboard-ownership.js';
import type {
  MicrophoneIngress,
  MicrophoneAdmission,
} from './microphone-ingress.js';
import { createHash, randomBytes } from 'node:crypto';
import {
  SessionAudioSource,
  type SessionAudioEvent,
  type SessionAudioSnapshot,
} from './session-audio.js';
import type { AudioResetResult } from '@freerdp-bridge/protocol';
import {
  CertificateTrustError,
  certificateTrustKey,
  validTrustedFingerprint,
  type CertificateTrustStore,
  type CertificateTrustTarget,
} from './certificate-trust.js';
import { HostPrinterClientRegistry } from './host-printer-clients.js';
import type { BoundPrinterCacheSession } from './printer-cache-io.js';
import {
  resolveHostPrintersPolicy,
  resolveBrowserSpoolPolicy,
  type BrowserSpoolOptions,
  selectHostPrinters,
  validateHostPrinterResourceDiagnostics,
  type HostPrinterResourceDiagnostics,
  type HostPrintersOptions,
  type HostPrintersPolicy,
} from './host-printers.js';
import {
  resolveHostSerialPolicy,
  resolveHostParallelPolicy,
  selectHostSerial,
  selectHostParallel,
  type HostSerialOptions,
  type HostParallelOptions,
} from './host-ports.js';
import {
  resolveHostDrivesPolicy,
  selectHostDrives,
  type HostDriveOptions,
} from './host-drives.js';
import {
  validateCursorState,
  validateDisplayState,
  validInputText,
  validTouchInput,
  validateTouchState,
  encodeAudioReset,
  encodeMicrophoneState,
  validateMicrophoneStateProgress,
  validateClipboardState,
  type PortActivity,
} from '@freerdp-bridge/protocol';
import {
  ConfigError,
  HostPortPolicyError,
  validateSshJumpPolicy,
  validateSessionConfig,
  resolveVideoQuality,
  type SessionConfigPolicy,
  type SshJumpPolicy,
  type VideoQuality,
  type SessionCreate,
} from '@freerdp-bridge/config';
import type {
  BridgeFailure,
  SessionState,
  CertificatePrompt,
  CapturedFrame,
  CaptureOptions,
  MediaCodec,
  InputEvent,
  CursorState,
  DisplayState,
  DisplayResizeResult,
  TouchState,
  MicrophoneState,
  MicrophonePcmPacket,
  MicrophoneOpusPacket,
  MicrophoneResult,
  MicrophoneResetResult,
  ClipboardState,
  ClipboardStatus,
  ClipboardHtmlItem,
  ClipboardImageItem,
} from '@freerdp-bridge/protocol';

const failures = {
  FILES_NOT_IMPLEMENTED: [
    501,
    'Managed files are unavailable in this backend',
    false,
  ],
  FILES_NOT_CONNECTED: [409, 'Managed files require a connected session', true],
  FILE_NOT_FOUND: [404, 'File was not found', false],
  FILE_INVALID: [400, 'File request is invalid', false],
  FILE_QUOTA_EXCEEDED: [413, 'Session file quota exceeded', false],
  FILE_DISK_FULL: [507, 'File storage is full', true],
  FILE_EXISTS: [409, 'A file with this name already exists', false],
  FILE_BUSY: [429, 'A file operation is already active', true],
  FILE_DENIED: [403, 'File operation is denied', false],
  FILE_TIMEOUT: [408, 'File transfer deadline exceeded', true],
  FILE_FAILED: [502, 'File operation failed', false],
  FILE_NOT_EMPTY: [409, 'Directory is not empty', false],
  FILE_SIZE_MISMATCH: [
    400,
    'File length does not match its declaration',
    false,
  ],
  FILE_UNAVAILABLE: [409, 'File transfer is no longer active', false],
  FILE_CONTENT_TYPE: [
    415,
    'File transfers require unencoded application/octet-stream',
    false,
  ],
  CLIPBOARD_NOT_IMPLEMENTED: [
    501,
    'Clipboard is unavailable in this backend',
    false,
  ],
  CLIPBOARD_FAILED: [502, 'Clipboard ownership failed', false],
  INPUT_TOUCH_UNAVAILABLE: [409, 'Touch input is unavailable or paused', true],
  INPUT_TOUCH_INVALID_TRANSITION: [
    409,
    'Touch contact transition is invalid',
    false,
  ],
  INPUT_INVALID: [400, 'Input record is invalid', false],
  DISPLAY_NOT_IMPLEMENTED: [
    501,
    'Display Control is unavailable in this build',
    false,
  ],
  DISPLAY_NOT_CONNECTED: [
    409,
    'Display Control requires a connected session',
    true,
  ],
  DISPLAY_INVALID_REQUEST: [
    400,
    'Display layout is invalid or unsupported',
    false,
  ],
  DISPLAY_FAILED: [502, 'Display Control operation failed', true],
  INPUT_DISPLAY_TRANSITION: [
    409,
    'Input is paused during a display transition',
    true,
  ],
  INPUT_NOT_IMPLEMENTED: [501, 'Input is unavailable in this build', false],
  INPUT_NOT_CONNECTED: [409, 'Remote input requires a connected session', true],
  INPUT_FAILED: [502, 'Remote input delivery failed', false],
  INPUT_QUEUE_FULL: [429, 'Remote input queue is full', false],
  MEDIA_NOT_IMPLEMENTED: [501, 'Requested media codec is unavailable', false],
  MEDIA_FAILED: [502, 'Media frame is unavailable', true],
  RDP_CONNECT_FAILED: [502, 'Remote connection failed', true],
  RDP_AUTHENTICATION_FAILED: [502, 'Remote authentication failed', false],
  RDP_SECURITY_MODE_REQUIRED: [
    502,
    'Remote server requires another security mode',
    false,
  ],
  RDP_CERTIFICATE_REJECTED: [502, 'Remote certificate was rejected', false],
  RDP_CERTIFICATE_CHANGED: [
    502,
    'Remote certificate differs from trusted fingerprint',
    false,
  ],
  CERTIFICATE_TRUST_REFUSED: [
    409,
    'Certificate trust cannot be persisted',
    false,
  ],
  CERTIFICATE_TRUST_FAILED: [500, 'Certificate trust storage failed', false],
  RDP_CONNECT_TIMEOUT: [504, 'Remote connection deadline exceeded', true],
  RDP_PROTOCOL_ERROR: [502, 'Remote protocol operation failed', false],
  RDP_CONNECT_CANCELLED: [502, 'Remote connection was cancelled', true],
  RDP_DISCONNECTED: [502, 'Remote session disconnected', true],
  RDP_SERVER_TIMEOUT: [504, 'Remote server ended the session on timeout', true],
  RDP_SERVER_LOGOFF: [502, 'Remote server logged off the session', true],
  RDP_SERVER_REJECTED: [502, 'Remote server refused the session', false],
  RDP_SERVER_FAILURE: [
    502,
    'Remote server ended the session unexpectedly',
    true,
  ],
  RDP_LICENSE_FAILURE: [502, 'Remote licensing failed', true],
  RDP_SESSION_REPLACED: [
    502,
    'Remote session was replaced by another connection',
    true,
  ],
  RDP_SERVER_DISCONNECT: [
    502,
    'Remote server ended the session by request',
    true,
  ],
  RDP_SETTING_NOT_IMPLEMENTED: [
    501,
    'Requested connection setting is not implemented',
    false,
  ],
  CERTIFICATE_PROMPT_STALE: [
    409,
    'Certificate prompt is stale or unavailable',
    false,
  ],
  AUTH_REQUIRED: [401, 'Authentication is required', false],
  INVALID_SESSION_CONFIG: [
    400,
    'Session configuration is invalid or disallowed by policy',
    false,
  ],
  SESSION_NOT_FOUND: [404, 'Session was not found', false],
  SESSION_LIMIT: [429, 'Session admission limit reached', true],
  CREATE_RATE_LIMIT: [429, 'Session creation rate limit reached', true],
  TOKEN_LIMIT: [429, 'Outstanding attach token limit reached', true],
  ATTACH_INVALID: [401, 'Attach credential is invalid or expired', false],
  ATTACHMENT_CONFLICT: [409, 'This session channel is already attached', true],
  SESSION_NOT_ATTACHABLE: [409, 'Session is closing or terminal', false],
  RDP_NOT_IMPLEMENTED: [
    501,
    'Native RDP connection is not implemented in this build',
    false,
  ],
  SERVER_CLOSING: [503, 'Bridge is shutting down', true],
  WORKER_START_FAILED: [500, 'Session worker failed to start', true],
  WORKER_START_TIMEOUT: [504, 'Session worker startup deadline exceeded', true],
  WORKER_FAILED: [500, 'Session worker failed', true],
  WORKER_MEMORY_LIMIT: [503, 'Session worker memory policy exceeded', false],
  WORKER_CPU_LIMIT: [503, 'Session worker CPU policy exceeded', false],
  WORKER_RESOURCE_UNAVAILABLE: [
    503,
    'Session worker resource measurement is unavailable',
    true,
  ],
  WORKER_INVALID_STATE: [
    500,
    'Session worker emitted an invalid state transition',
    false,
  ],
  INTERNAL_ERROR: [500, 'Bridge operation failed', true],
} as const;
export type SessionErrorCode = keyof typeof failures;
export class SessionError extends Error {
  readonly statusCode: number;
  readonly failure: BridgeFailure;
  constructor(readonly code: SessionErrorCode) {
    const [status, message, retryable] = failures[code];
    super(message);
    this.statusCode = status;
    this.failure = { code, message, retryable };
  }
}
export function publicSessionError(error: unknown): SessionError {
  if (error instanceof SessionError) return error;
  if (error instanceof FileError) return new SessionError(error.code);
  if (error instanceof ConfigError)
    return new SessionError('INVALID_SESSION_CONFIG');
  return new SessionError('INTERNAL_ERROR');
}
export interface Principal {
  id: string;
}
export type SessionChannel = 'control' | 'media';
/** Private notice supplied by a trusted native worker. */
export type NativePrintJob = Readonly<{
  sequence: number;
  nativeId: bigint;
  size: number;
}>;
export type PrintJob = Readonly<{ jobId: string; size: number }>;
export interface HostPrinterCacheBinding {
  readonly spool?: true;
  attach(worker: object): BoundPrinterCacheSession;
}
/** Scalar server admission authority; never a physical capture/permission assertion. */
export interface SessionMicrophoneSnapshot {
  state?: MicrophoneState;
  granted: boolean;
  retiring: boolean;
}
export interface SessionClipboardSnapshot {
  state?: ClipboardState;
  granted: boolean;
  retiring: boolean;
}
export interface SessionSnapshot {
  sessionId: string;
  state: SessionState;
  createdAt: number;
  updatedAt: number;
  hostPrinterResources?: HostPrinterResourceDiagnostics;
  error?: BridgeFailure;
}
export interface SessionEvent {
  type:
    | 'session.state'
    | 'session.error'
    | 'certificate.prompt'
    | 'display.info'
    | 'display.resize'
    | 'touch.info'
    | 'cursor.state'
    | 'host-printer.resources'
    | 'printer.job.ready';
  printJob?: PrintJob;
  session: SessionSnapshot;
  certificate?: CertificatePrompt;
  cursor?: CursorState;
  display?: DisplayState;
  touch?: TouchState;
  hostPrinterResources?: HostPrinterResourceDiagnostics;
  resizing?: boolean;
}
export interface DisplayResizeRequest {
  width: number;
  height: number;
  deviceScale: number;
}
export interface CertificateResponse {
  challenge: string;
  fingerprint: string;
  accept: boolean;
  remember?: boolean;
}
type ReconnectPolicy = { maxAttempts: number; delayMs: number };
type ReconnectState = {
  config: SessionCreate;
  password?: Buffer;
  proxyUsername?: Buffer;
  proxyPassword?: Buffer;
  limits: Readonly<SessionWorkerLimits>;
  maxAttempts: number;
  delayMs: number;
  attempts: number;
  timer?: NodeJS.Timeout;
  cancelDelay?: () => void;
  retiring?: { worker: SessionWorker; promise: Promise<boolean> };
  retiredWorker?: SessionWorker;
  cancelled: boolean;
};
const freeRdpLogLevels = new Set<string>([
  'FATAL',
  'ERROR',
  'WARN',
  'INFO',
  'DEBUG',
  'TRACE',
]);
const reconnectableFailures = new Set<SessionErrorCode>([
  'RDP_DISCONNECTED',
  'RDP_CONNECT_FAILED',
  'RDP_CONNECT_TIMEOUT',
  'RDP_SERVER_TIMEOUT',
  'RDP_SERVER_DISCONNECT',
  'RDP_SERVER_FAILURE',
  'WORKER_FAILED',
  'WORKER_START_FAILED',
  'WORKER_START_TIMEOUT',
]);
function resolveIdleSessionTimeout(
  value: NonNullable<SessionCreate['timeouts']>['idleSessionMs'],
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value < 1000 || value > 86_400_000)
    throw new ConfigError();
  return value;
}
function resolveReconnectPolicy(
  value: SessionCreate['reconnect'],
): ReconnectPolicy | undefined {
  if (!value || value.enabled !== true) return undefined;
  const maxAttempts = value.maxAttempts ?? 3;
  const delayMs = value.delayMs ?? 1000;
  if (
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 0 ||
    maxAttempts > 10 ||
    !Number.isInteger(delayMs) ||
    delayMs < 0 ||
    delayMs > 60000
  )
    throw new ConfigError();
  return { maxAttempts, delayMs };
}
function reconnectHasStatefulChannels(config: SessionCreate): boolean {
  const redirection = config.redirection;
  return Boolean(
    redirection?.drives?.length ||
      redirection?.thinclientDrives?.length ||
      redirection?.printers?.length ||
      redirection?.smartcards?.length ||
      redirection?.serial?.length ||
      redirection?.parallel?.length ||
      redirection?.usb?.length ||
      redirection?.camera?.enabled ||
      redirection?.webauthn?.enabled ||
      config.remoteApp?.enabled ||
      (config.clipboard && config.clipboard.mode !== 'off') ||
      (config.media?.audioOutput && config.media.audioOutput !== 'off') ||
      (config.media?.microphone && config.media.microphone !== 'off'),
  );
}
/** Trusted backend boundary. Stage 3 supplies native config/state IPC; tests use explicit fakes. */
export interface SessionWorker {
  /** Exclusive session-manager use when a host file reservation is supplied. */
  fileCommand?(command: NativeFileCommand): Promise<FileRecord>;
  /** Installs the private printer-cache owner before the worker starts. */
  bindHostPrinterCache?(binding: HostPrinterCacheBinding): void;
  bindHostPorts?(binding: {
    serial: readonly import('./host-ports.js').SelectedHostSerial[];
    parallel: readonly import('./host-ports.js').SelectedHostParallel[];
    activity?: (summary: {
      serial: PortActivity;
      parallel: PortActivity;
    }) => void;
  }): void;
  bindHostDrives?(binding: {
    drives: readonly import('./host-drives.js').SelectedHostDrive[];
  }): void;
  /** True when the backend refuses expired/not-yet-valid certificates before prompting. */
  readonly certificateValidity?: boolean;
  start(
    config: SessionCreate,
    signal: AbortSignal,
    policy?: SessionConfigPolicy,
  ): Promise<void>;
  close(): Promise<void>;
  /** A returned promise resolves after forced termination/resource retirement. */
  terminate(): void | Promise<void>;
  onState(listener: (state: SessionState) => void): () => void;
  onFailure(listener: (code?: SessionErrorCode) => void): () => void;
  onCertificate?(listener: (prompt: CertificatePrompt) => void): () => void;
  readonly mediaDirtyNotify?: boolean;
  onMediaDirty?(listener: (revision: bigint) => void): () => void;
  onCursor?(listener: (cursor: CursorState) => void): () => void;
  onDisplay?(listener: (display: DisplayState) => void): () => void;
  onTouch?(listener: (touch: TouchState) => void): () => void;
  onPrinterJob?(listener: (job: NativePrintJob) => void): () => void;
  onHostPrinterResources?(
    listener: (diagnostics: HostPrinterResourceDiagnostics) => void,
  ): () => void;
  onFreeRdpLog?(listener: (entry: FreeRdpLogEntry) => void): () => void;
  onAudio?(listener: (event: SessionAudioEvent) => void): () => void;
  resetAudio?(expectedEpoch: bigint): Promise<AudioResetResult>;
  onMicrophone?(listener: (state: MicrophoneState) => void): () => void;
  onClipboard?(listener: (state: ClipboardState) => void): () => void;
  readClipboardText?(revision: bigint): Promise<ClipboardReadResult>;
  writeClipboardText?(text: Buffer): Promise<ClipboardStatus>;
  readClipboardHtml?(revision: bigint): Promise<ClipboardHtmlReadResult>;
  writeClipboardHtml?(item: ClipboardHtmlItem): Promise<ClipboardStatus>;
  readClipboardImage?(revision: bigint): Promise<ClipboardImageReadResult>;
  writeClipboardImage?(item: ClipboardImageItem): Promise<ClipboardStatus>;
  revokeClipboardText?(): Promise<ClipboardStatus>;
  sendMicrophone?(packet: MicrophonePcmPacket): Promise<MicrophoneResult>;
  sendMicrophoneOpus?(packet: MicrophoneOpusPacket): Promise<MicrophoneResult>;
  resetMicrophone?(epoch: bigint): Promise<MicrophoneResetResult>;
  resizeDisplay?(width: number, height: number): Promise<DisplayResizeResult>;
  decideCertificate?(prompt: CertificatePrompt, accept: boolean): Promise<void>;
  captureFrame?(
    sinceRevision: bigint,
    options?: CaptureOptions,
  ): Promise<CapturedFrame | undefined>;
  supportsCodec?(codec: MediaCodec): boolean | undefined;
  sendInput?(event: InputEvent): Promise<void>;
}
export interface HostPortPolicyAuditEvent {
  readonly type: 'host-port.policy';
  readonly device: 'serial' | 'parallel';
  readonly outcome: 'allow' | 'deny';
}

export interface HostPortActivityAuditEvent extends PortActivity {
  readonly type: 'host-port.activity';
  readonly device: 'serial' | 'parallel';
}

export interface HostPortActivityUnavailableAuditEvent {
  readonly type: 'host-port.activity-unavailable';
  readonly device: 'serial' | 'parallel';
}

export type HostPortAuditEvent =
  | HostPortPolicyAuditEvent
  | HostPortActivityAuditEvent
  | HostPortActivityUnavailableAuditEvent;

export interface SessionManagerOptions {
  /** Trusted host opt-in; session/browser input cannot enlarge these limits. */
  files?: ManagedFilesOptions;
  /** Trusted bridge-host queue bindings; names in session requests only select these. */
  hostPrinters?: HostPrintersOptions;
  /** Trusted bridge-host serial port bindings; session requests select aliases only. */
  hostSerial?: HostSerialOptions;
  /** Trusted bridge-host parallel port bindings; session requests select aliases only. */
  hostParallel?: HostParallelOptions;
  /** Trusted bridge-host drive/volume bindings; session requests select aliases only. */
  hostDrives?: HostDriveOptions;
  /** Trusted host sink for port policy decisions and worker activity totals. */
  hostPortAudit?: (event: HostPortAuditEvent) => void | Promise<void>;
  /** Trusted host sink for bounded native-redacted worker logs tagged by session ID. */
  onFreeRdpLog?: (entry: SessionFreeRdpLogEntry) => void;
  /** One explicitly configured virtual printer. No host queue is opened. */
  browserSpool?: BrowserSpoolOptions;
  /** Trusted host opt-in for explicit certificate persistence/removal. */
  certificateTrust?: CertificateTrustStore;
  /** Explicit privileged opt-in for restricted-admin / pass-the-hash target auth. */
  restrictedAdmin?: boolean;
  /** Explicit host transport policy for Node-managed SSH jump tunneling. */
  sshJump?: SshJumpPolicy;
  workerFactory?: (limits: Readonly<SessionWorkerLimits>) => SessionWorker;
  maxSessions?: number;
  maxPerPrincipal?: number;
  maxRetained?: number;
  retentionMs?: number;
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  terminationTimeoutMs?: number;
  tokenTtlMs?: number;
  maxTokensPerSession?: number;
  createBurst?: number;
  rateWindowMs?: number;
  maxRateKeys?: number;
  now?: () => number;
}
/** Nonsecret immutable reservations supplied before backend construction. */
export interface SessionWorkerLimits {
  readonly files?: ManagedFilesPolicy;
  readonly clipboardItemBytes?: number;
  readonly clipboardHtml?: true;
  readonly clipboardImage?: true;
}
type Token = { channel: SessionChannel; expiresAt: number };
type Entry = {
  hostPrintersEnabled?: true;
  printJobs?: Map<string, NativePrintJob>;
  printDownload?: PrintDownload;
  files?: ManagedFiles;
  clipboardPolicy?: {
    toServer: boolean;
    fromServer: boolean;
    maximum: number;
    html?: true;
    image?: true;
  };
  clipboard?: ClipboardState;
  clipboardOwnership?: ClipboardOwnership;
  clipboardGrant?: { control: symbol; grant: ClipboardGrant };
  clipboardRetirement?: { control: symbol; promise: Promise<boolean> };
  clipboardListener?: {
    control: symbol;
    sink: (snapshot: SessionClipboardSnapshot) => void;
  };
  videoQuality: VideoQuality;
  dynamicResolution: boolean;
  touchEnabled: boolean;
  audioEnabled: boolean;
  audio?: SessionAudioSource;
  audioListener?: { lease: symbol; sink: (event: SessionAudioEvent) => void };
  mediaDirtyListener?: { lease: symbol; sink: (revision: bigint) => void };
  audioReset?: symbol;
  microphoneEnabled: boolean;
  microphoneCodec?: 'pcm' | 'opus';
  microphone?: MicrophoneState;
  microphoneOwnership?: MicrophoneOwnership;
  microphoneSink?: (state: MicrophoneState) => void;
  microphoneGrant?: {
    control: symbol;
    media: symbol;
    ingress: MicrophoneIngress;
  };
  microphoneRetirement?: { media: symbol; promise: Promise<boolean> };
  microphoneListener?: {
    lease: symbol;
    sink: (snapshot: SessionMicrophoneSnapshot) => void;
  };
  touch?: TouchState;
  display?: DisplayState;
  resize?: symbol;
  cursor?: CursorState;
  certificate?: CertificatePrompt;
  trustKey?: string;
  certificateBusy?: boolean;
  certificateLookup?: symbol;
  reconnect?: ReconnectState;
  idleSessionMs?: number;
  idleTimer?: NodeJS.Timeout;
  workerEpoch: number;
  owner: string;
  snapshot: SessionSnapshot;
  worker: SessionWorker;
  abort: AbortController;
  startupExpiresNs?: bigint;
  unsubscribers: Array<() => void>;
  tokens: Map<string, Token>;
  attachments: Map<SessionChannel, symbol>;
  released: boolean;
  inputTail: Promise<void>;
  inputPending: number;
  cleanup?: Promise<void>;
  finishHostPortAudit?: () => void;
};
function clipboardSnapshot(
  entry: Entry,
  control: symbol,
): SessionClipboardSnapshot {
  return {
    ...(entry.clipboard ? { state: { ...entry.clipboard } } : {}),
    granted: Boolean(
      entry.clipboardGrant?.control === control &&
        entry.attachments.get('control') === control &&
        !entry.released &&
        entry.snapshot.state === 'connected' &&
        entry.clipboardOwnership?.status === 'active',
    ),
    retiring: entry.clipboardOwnership?.status === 'retiring',
  };
}
function microphoneSnapshot(
  entry: Entry,
  lease: symbol,
): SessionMicrophoneSnapshot {
  const grant = entry.microphoneGrant;
  return {
    ...(entry.microphone ? { state: { ...entry.microphone } } : {}),
    granted: Boolean(
      grant &&
        grant.media === lease &&
        entry.attachments.get('media') === lease &&
        entry.attachments.get('control') === grant.control &&
        !entry.released &&
        entry.snapshot.state === 'connected',
    ),
    retiring: entry.microphoneOwnership?.status === 'retiring',
  };
}
const transitions: Record<SessionState, readonly SessionState[]> = {
  created: ['starting', 'closing', 'failed'],
  starting: [
    'connecting',
    'awaiting-user',
    'connected',
    'reconnecting',
    'closing',
    'closed',
    'failed',
  ],
  connecting: [
    'awaiting-user',
    'connected',
    'reconnecting',
    'closing',
    'closed',
    'failed',
  ],
  'awaiting-user': [
    'connecting',
    'connected',
    'reconnecting',
    'closing',
    'closed',
    'failed',
  ],
  connected: ['awaiting-user', 'reconnecting', 'closing', 'closed', 'failed'],
  reconnecting: [
    'connecting',
    'awaiting-user',
    'connected',
    'closing',
    'closed',
    'failed',
  ],
  closing: ['closed', 'failed'],
  closed: [],
  failed: [],
};
const terminal = (state: SessionState) =>
  state === 'closed' || state === 'failed';
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export class SessionManager extends EventEmitter<{ event: [SessionEvent] }> {
  private readonly entries = new Map<string, Entry>();
  private readonly ownedWorkers = new WeakSet<SessionWorker>();
  private readonly rates = new Map<string, { count: number; until: number }>();
  private readonly options: Required<
    Omit<
      SessionManagerOptions,
      | 'workerFactory'
      | 'files'
      | 'hostPrinters'
      | 'hostSerial'
      | 'hostParallel'
      | 'hostDrives'
      | 'hostPortAudit'
      | 'onFreeRdpLog'
      | 'browserSpool'
      | 'certificateTrust'
      | 'restrictedAdmin'
      | 'sshJump'
    >
  >;
  private readonly factory: SessionManagerOptions['workerFactory'];
  private readonly hostPortAudit: SessionManagerOptions['hostPortAudit'];
  private readonly freeRdpLog: SessionManagerOptions['onFreeRdpLog'];
  private readonly certificateTrust: CertificateTrustStore | undefined;
  private readonly restrictedAdminPolicy: boolean | undefined;
  private readonly sshJumpPolicy: SshJumpPolicy | undefined;
  private readonly filesPolicy: ManagedFilesPolicy | undefined;
  private readonly spoolPolicy?: HostPrintersPolicy;
  private readonly spoolClients?: HostPrinterClientRegistry;
  private readonly spoolFiles?: ManagedFilesPolicy;
  private readonly hostPrinterPolicy: HostPrintersPolicy | undefined;
  private readonly hostPrinterClients: HostPrinterClientRegistry | undefined;
  private readonly hostSerialPolicy:
    | readonly import('@freerdp-bridge/protocol').HostSerialDescriptor[]
    | undefined;
  private readonly hostParallelPolicy:
    | readonly import('@freerdp-bridge/protocol').HostParallelDescriptor[]
    | undefined;
  private readonly hostDrivePolicy:
    | readonly import('@freerdp-bridge/protocol').HostDriveDescriptor[]
    | undefined;
  private readonly sweep: NodeJS.Timeout;
  private stopping = false;
  private shutdownPromise: Promise<void> | undefined;
  readonly totals = { created: 0, failed: 0, rejected: 0 };

  constructor(options: SessionManagerOptions = {}) {
    super();
    this.factory = options.workerFactory;
    this.hostPortAudit = options.hostPortAudit;
    if (
      this.hostPortAudit !== undefined &&
      typeof this.hostPortAudit !== 'function'
    )
      throw new TypeError('Invalid host port audit sink');
    this.freeRdpLog = options.onFreeRdpLog;
    if (this.freeRdpLog !== undefined && typeof this.freeRdpLog !== 'function')
      throw new TypeError('Invalid FreeRDP log sink');
    const trust = options.certificateTrust;
    if (
      trust !== undefined &&
      (!trust ||
        typeof trust !== 'object' ||
        Array.isArray(trust) ||
        typeof trust.read !== 'function' ||
        typeof trust.remember !== 'function' ||
        typeof trust.forget !== 'function')
    )
      throw new TypeError('Invalid certificate trust store');
    this.certificateTrust = trust;
    if (
      options.restrictedAdmin !== undefined &&
      typeof options.restrictedAdmin !== 'boolean'
    )
      throw new TypeError('Invalid restricted admin policy');
    this.restrictedAdminPolicy = options.restrictedAdmin;
    if (options.sshJump !== undefined) {
      try {
        this.sshJumpPolicy = validateSshJumpPolicy(options.sshJump);
      } catch {
        throw new TypeError('Invalid SSH jump policy');
      }
    } else this.sshJumpPolicy = undefined;
    this.filesPolicy =
      options.files === undefined
        ? undefined
        : resolveManagedFilesPolicy(options.files);
    if (options.browserSpool !== undefined) {
      this.spoolPolicy = resolveBrowserSpoolPolicy(options.browserSpool);
      this.spoolClients = new HostPrinterClientRegistry(this.spoolPolicy);
      this.spoolFiles =
        this.filesPolicy ??
        resolveManagedFilesPolicy({
          maxTotalBytes: this.spoolPolicy.maxTotalBytes,
          maxFileBytes: this.spoolPolicy.maxJobBytes,
          maxEntries: 64,
        });
    }
    this.hostPrinterPolicy =
      options.hostPrinters === undefined
        ? undefined
        : resolveHostPrintersPolicy(options.hostPrinters);
    this.hostPrinterClients =
      options.hostPrinters === undefined
        ? undefined
        : new HostPrinterClientRegistry(options.hostPrinters);
    this.hostSerialPolicy =
      options.hostSerial === undefined
        ? undefined
        : resolveHostSerialPolicy(options.hostSerial);
    this.hostParallelPolicy =
      options.hostParallel === undefined
        ? undefined
        : resolveHostParallelPolicy(options.hostParallel);
    this.hostDrivePolicy =
      options.hostDrives === undefined
        ? undefined
        : resolveHostDrivesPolicy(options.hostDrives);
    this.options = {
      maxSessions: options.maxSessions ?? 32,
      maxPerPrincipal: options.maxPerPrincipal ?? 4,
      maxRetained: options.maxRetained ?? 64,
      retentionMs: options.retentionMs ?? 300000,
      startupTimeoutMs: options.startupTimeoutMs ?? 10000,
      shutdownTimeoutMs: options.shutdownTimeoutMs ?? 2000,
      terminationTimeoutMs: options.terminationTimeoutMs ?? 2000,
      tokenTtlMs: options.tokenTtlMs ?? 60000,
      maxTokensPerSession: options.maxTokensPerSession ?? 4,
      createBurst: options.createBurst ?? 5,
      rateWindowMs: options.rateWindowMs ?? 60000,
      maxRateKeys: options.maxRateKeys ?? 1024,
      now: options.now ?? Date.now,
    };
    for (const [key, value] of Object.entries(this.options)) {
      if (
        key !== 'now' &&
        (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
      )
        throw new Error('Invalid session manager options');
    }
    // Larger delays are coerced to 1 ms by Node instead of honoring the host budget.
    for (const value of [
      this.options.startupTimeoutMs,
      this.options.shutdownTimeoutMs,
      this.options.terminationTimeoutMs,
    ])
      if (value > 2_147_483_647)
        throw new Error('Invalid session manager options');
    if (
      this.options.maxTokensPerSession < 2 ||
      this.options.tokenTtlMs > 300000
    )
      throw new Error('Invalid attach token policy');
    this.sweep = setInterval(() => this.prune(), 1000);
    this.sweep.unref();
  }

  async trustedFingerprint(
    target: CertificateTrustTarget,
  ): Promise<string | undefined> {
    let key: string;
    try {
      key = certificateTrustKey(target);
    } catch (error) {
      if (error instanceof CertificateTrustError)
        throw new SessionError('INVALID_SESSION_CONFIG');
      throw error;
    }
    if (!this.certificateTrust) return undefined;
    try {
      const stored = await this.certificateTrust.read(key);
      if (stored === undefined) return undefined;
      if (!validTrustedFingerprint(stored))
        throw new SessionError('CERTIFICATE_TRUST_FAILED');
      return stored;
    } catch (error) {
      if (error instanceof SessionError) throw error;
      throw new SessionError('CERTIFICATE_TRUST_FAILED');
    }
  }
  async forgetTrustedFingerprint(
    target: CertificateTrustTarget,
  ): Promise<boolean> {
    let key: string;
    try {
      key = certificateTrustKey(target);
    } catch (error) {
      if (error instanceof CertificateTrustError)
        throw new SessionError('INVALID_SESSION_CONFIG');
      throw error;
    }
    if (!this.certificateTrust) return false;
    try {
      const removed = await this.certificateTrust.forget(key);
      return typeof removed === 'boolean' ? removed : true;
    } catch {
      throw new SessionError('CERTIFICATE_TRUST_FAILED');
    }
  }

  private owner(principal: Principal): string {
    if (
      !principal ||
      typeof principal.id !== 'string' ||
      !principal.id ||
      principal.id.length > 256
    )
      throw new SessionError('AUTH_REQUIRED');
    return principal.id;
  }
  private entry(id: string, principal: Principal): Entry {
    const owner = this.owner(principal);
    const entry = this.entries.get(id);
    if (!entry || entry.owner !== owner)
      throw new SessionError('SESSION_NOT_FOUND');
    return entry;
  }
  private rate(key: string): void {
    const now = this.options.now();
    for (const [id, value] of this.rates)
      if (value.until <= now) this.rates.delete(id);
    const value = this.rates.get(key);
    if (value && value.count >= this.options.createBurst)
      throw new SessionError('CREATE_RATE_LIMIT');
    if (!value && this.rates.size >= this.options.maxRateKeys)
      throw new SessionError('CREATE_RATE_LIMIT');
    if (value) value.count++;
    else
      this.rates.set(key, { count: 1, until: now + this.options.rateWindowMs });
  }

  private auditPortPolicy(
    device: HostPortPolicyAuditEvent['device'],
    outcome: HostPortPolicyAuditEvent['outcome'],
  ): void {
    this.auditPort({ type: 'host-port.policy', device, outcome });
  }

  private auditPort(event: HostPortAuditEvent): void {
    if (!this.hostPortAudit) return;
    try {
      const result = this.hostPortAudit(Object.freeze(event));
      if (result) void Promise.resolve(result).catch(() => {});
    } catch {
      // A host sink failure cannot change the policy result or expose its error.
    }
  }

  private sessionConfigPolicy(): SessionConfigPolicy | undefined {
    const policy: SessionConfigPolicy = {
      ...(this.hostPrinterPolicy
        ? {
            hostPrinterNames: this.hostPrinterPolicy.allow.map(
              (binding) => binding.name,
            ),
          }
        : {}),
      ...(this.hostSerialPolicy
        ? {
            hostSerialNames: this.hostSerialPolicy.map(
              (binding) => binding.name,
            ),
          }
        : {}),
      ...(this.hostParallelPolicy
        ? {
            hostParallelNames: this.hostParallelPolicy.map(
              (binding) => binding.name,
            ),
          }
        : {}),
      ...(this.hostDrivePolicy
        ? {
            hostDriveNames: this.hostDrivePolicy.map((binding) => binding.name),
          }
        : {}),
      ...(this.restrictedAdminPolicy !== undefined
        ? { restrictedAdmin: this.restrictedAdminPolicy }
        : {}),
      ...(this.sshJumpPolicy !== undefined
        ? { sshJump: this.sshJumpPolicy }
        : {}),
    };
    return Object.keys(policy).length ? policy : undefined;
  }

  create(
    value: unknown,
    principal: Principal,
    remoteAddress: string,
  ): SessionSnapshot {
    try {
      if (this.stopping) throw new SessionError('SERVER_CLOSING');
      const owner = this.owner(principal);
      if (!remoteAddress || remoteAddress.length > 128)
        throw new SessionError('AUTH_REQUIRED');
      this.rate('principal:' + owner);
      this.rate('ip:' + remoteAddress);
      const config = validateSessionConfig(value, this.sessionConfigPolicy());
      const reconnectPolicy = resolveReconnectPolicy(config.reconnect);
      delete config.reconnect;
      const idleSessionMs = resolveIdleSessionTimeout(
        config.timeouts?.idleSessionMs,
      );
      if (config.timeouts) {
        delete config.timeouts.idleSessionMs;
        if (Object.keys(config.timeouts).length === 0) delete config.timeouts;
      }
      if (config.redirection?.serial?.length)
        this.auditPortPolicy('serial', 'allow');
      if (config.redirection?.parallel?.length)
        this.auditPortPolicy('parallel', 'allow');
      const printers = config.redirection?.printers;
      const spool = printers?.find((item) => item.mode === 'spool');
      if (
        spool &&
        (!this.spoolPolicy ||
          printers?.length !== 1 ||
          (!this.filesPolicy &&
            (config.redirection?.drives?.length ||
              config.redirection?.thinclientDrives?.length)))
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      const filesPolicy = spool ? this.spoolFiles : this.filesPolicy;
      // Reuse only the validated private descriptor encoding. Backend selection
      // travels separately in the prepare command, never in the queue name.
      const printerSelection =
        spool && this.spoolPolicy
          ? selectHostPrinters(
              {
                ...config,
                redirection: {
                  printers: [
                    {
                      ...spool,
                      mode: 'host',
                      name: spool.name ?? this.spoolPolicy.allow[0]!.name,
                    },
                  ],
                },
              },
              this.spoolPolicy,
            )
          : selectHostPrinters(config, this.hostPrinterPolicy);
      const serialSelection = selectHostSerial(config, this.hostSerialPolicy);
      const parallelSelection = selectHostParallel(
        config,
        this.hostParallelPolicy,
      );
      const hostDriveSelection = selectHostDrives(config, this.hostDrivePolicy);
      if (
        reconnectPolicy &&
        (config.gateway?.enabled === true ||
          config.auth.mode === 'restricted-admin' ||
          config.auth.passwordHash !== undefined ||
          filesPolicy !== undefined ||
          spool !== undefined ||
          printerSelection !== undefined ||
          Boolean(serialSelection?.length) ||
          Boolean(parallelSelection?.length) ||
          Boolean(hostDriveSelection?.length) ||
          reconnectHasStatefulChannels(config))
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (!this.factory) throw new SessionError('RDP_NOT_IMPLEMENTED');
      this.prune();
      const active = [...this.entries.values()].filter(
        (entry) => !entry.released,
      );
      if (
        active.length >= this.options.maxSessions ||
        active.filter((entry) => entry.owner === owner).length >=
          this.options.maxPerPrincipal
      )
        throw new SessionError('SESSION_LIMIT');
      const now = this.options.now();
      const limits = Object.freeze({
        ...(filesPolicy ? { files: filesPolicy } : {}),
        ...(config.clipboard && config.clipboard.mode !== 'off'
          ? {
              clipboardItemBytes: config.clipboard.maxItemBytes ?? 1048576,
              ...(config.clipboard.html
                ? { clipboardHtml: true as const }
                : {}),
              ...(config.clipboard.images
                ? { clipboardImage: true as const }
                : {}),
            }
          : {}),
      });
      const worker = this.factory(limits);
      if (
        !worker ||
        typeof worker !== 'object' ||
        this.ownedWorkers.has(worker)
      )
        throw new SessionError('WORKER_START_FAILED');
      if (printerSelection) {
        const registry = spool ? this.spoolClients : this.hostPrinterClients;
        if (
          !registry ||
          typeof worker.bindHostPrinterCache !== 'function' ||
          (spool
            ? typeof worker.onPrinterJob !== 'function' ||
              typeof worker.fileCommand !== 'function'
            : typeof worker.onHostPrinterResources !== 'function')
        ) {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* A never-started worker has no session authority to retain. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
        const binding: HostPrinterCacheBinding = Object.freeze({
          ...(spool ? { spool: true as const } : {}),
          attach: (ownedWorker: object) => {
            const client = registry.forWorker(owner, ownedWorker);
            return registry.attach(
              client,
              owner,
              ownedWorker,
              printerSelection,
            );
          },
        });
        try {
          worker.bindHostPrinterCache(binding);
        } catch {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* Preserve the fixed refusal if an unstarted backend also faults. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
      }
      let finishHostPortAudit: (() => void) | undefined;
      if (serialSelection?.length || parallelSelection?.length) {
        if (typeof worker.bindHostPorts !== 'function') {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* A never-started worker has no session authority to retain. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
        const pendingAudit = new Set<'serial' | 'parallel'>();
        if (this.hostPortAudit) {
          if (serialSelection?.length) pendingAudit.add('serial');
          if (parallelSelection?.length) pendingAudit.add('parallel');
          finishHostPortAudit = () => {
            for (const device of [...pendingAudit]) {
              if (pendingAudit.delete(device))
                this.auditPort({
                  type: 'host-port.activity-unavailable',
                  device,
                });
            }
          };
        }
        const binding = Object.freeze({
          serial: serialSelection ?? Object.freeze([]),
          parallel: parallelSelection ?? Object.freeze([]),
          ...(this.hostPortAudit
            ? {
                activity: (summary: {
                  serial: PortActivity;
                  parallel: PortActivity;
                }) => {
                  for (const device of [...pendingAudit]) {
                    if (!pendingAudit.has(device)) continue;
                    const counters = summary?.[device];
                    if (!counters) continue;
                    const {
                      opened,
                      used,
                      closed,
                      retiredOnIoError,
                      cancelledIo,
                    } = counters;
                    if (
                      ![opened, used, closed, retiredOnIoError].every(
                        (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff,
                      ) ||
                      opened !== closed ||
                      used > opened ||
                      retiredOnIoError > opened ||
                      (cancelledIo !== undefined &&
                        (!Number.isInteger(cancelledIo) ||
                          cancelledIo < 0 ||
                          cancelledIo > retiredOnIoError))
                    )
                      continue;
                    pendingAudit.delete(device);
                    this.auditPort({
                      type: 'host-port.activity',
                      device,
                      opened,
                      used,
                      closed,
                      retiredOnIoError,
                      ...(cancelledIo === undefined ? {} : { cancelledIo }),
                    });
                  }
                },
              }
            : {}),
        });
        try {
          worker.bindHostPorts(binding);
        } catch {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* Preserve the fixed refusal if an unstarted backend also faults. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
      }
      if (hostDriveSelection?.length) {
        if (typeof worker.bindHostDrives !== 'function') {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* A never-started worker has no session authority to retain. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
        try {
          worker.bindHostDrives(Object.freeze({ drives: hostDriveSelection }));
        } catch {
          try {
            const result = worker.terminate();
            if (result && typeof result.then === 'function')
              void Promise.resolve(result).catch(() => {});
          } catch {
            /* Preserve the fixed refusal if an unstarted backend also faults. */
          }
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
      }
      this.ownedWorkers.add(worker);
      const trustKey = this.certificateTrust
        ? certificateTrustKey({
            host: config.target.host,
            ...(config.target.port === undefined
              ? {}
              : { port: config.target.port }),
            ...(config.target.serverName === undefined
              ? {}
              : { serverName: config.target.serverName }),
          })
        : undefined;
      const reconnect = reconnectPolicy
        ? this.createReconnectState(config, reconnectPolicy, limits)
        : undefined;
      const entry: Entry = {
        ...(spool
          ? { printJobs: new Map<string, NativePrintJob>() }
          : printerSelection
            ? { hostPrintersEnabled: true as const }
            : {}),
        ...(config.clipboard && config.clipboard.mode !== 'off'
          ? {
              clipboardPolicy: {
                toServer: config.clipboard.mode !== 'server-to-browser',
                fromServer: config.clipboard.mode !== 'browser-to-server',
                maximum: config.clipboard.maxItemBytes ?? 1048576,
                ...(config.clipboard.html ? { html: true as const } : {}),
                ...(config.clipboard.images ? { image: true as const } : {}),
              },
            }
          : {}),
        videoQuality: resolveVideoQuality(config.quality),
        dynamicResolution: config.display?.dynamicResolution === true,
        touchEnabled: config.input?.touch === true,
        microphoneEnabled:
          config.media?.microphone === 'pcm' ||
          config.media?.microphone === 'opus',
        ...(config.media?.microphone === 'pcm' ||
        config.media?.microphone === 'opus'
          ? { microphoneCodec: config.media.microphone }
          : {}),
        audioEnabled:
          config.media?.audioOutput === 'pcm' ||
          config.media?.audioOutput === 'opus',
        ...(config.media?.audioOutput === 'pcm' ||
        config.media?.audioOutput === 'opus'
          ? { audio: new SessionAudioSource(config.media.audioOutput) }
          : {}),
        owner,
        worker,
        workerEpoch: 1,
        ...(reconnect ? { reconnect } : {}),
        ...(idleSessionMs === undefined ? {} : { idleSessionMs }),
        ...(finishHostPortAudit ? { finishHostPortAudit } : {}),
        ...(trustKey ? { trustKey } : {}),
        abort: new AbortController(),
        unsubscribers: [],
        snapshot: {
          sessionId: randomBytes(16).toString('hex'),
          state: 'created',
          createdAt: now,
          updatedAt: now,
        },
        tokens: new Map(),
        attachments: new Map(),
        released: false,
        inputTail: Promise.resolve(),
        inputPending: 0,
      };
      this.entries.set(entry.snapshot.sessionId, entry);
      this.totals.created++;
      const initialEpoch = entry.workerEpoch;
      try {
        if (filesPolicy) {
          if (!worker.fileCommand)
            throw new SessionError('FILES_NOT_IMPLEMENTED');
          entry.files = new ManagedFiles(
            filesPolicy,
            (command) => worker.fileCommand!(command),
            () => {
              if (
                this.stopping ||
                entry.released ||
                entry.snapshot.state !== 'connected'
              )
                throw new FileError('FILES_NOT_CONNECTED');
            },
            () => this.fail(entry, 'FILE_FAILED'),
            spool
              ? (download) => {
                  entry.printDownload = download;
                }
              : undefined,
          );
        }
        entry.unsubscribers.push(
          worker.onState((state) => {
            if (entry.workerEpoch !== initialEpoch) return;
            this.workerState(entry, state);
          }),
        );
        entry.unsubscribers.push(
          worker.onFailure((code) => {
            if (entry.workerEpoch !== initialEpoch) return;
            this.handleWorkerFailure(entry, code);
          }),
        );
        this.bindFreeRdpLog(entry, worker, initialEpoch);
        if (spool && worker.onPrinterJob && printerSelection && filesPolicy) {
          let total = 0;
          const jobs = entry.printJobs!;
          entry.unsubscribers.push(
            worker.onPrinterJob((job) => {
              if (entry.released || entry.abort.signal.aborted) return;
              try {
                const { sequence, nativeId, size } = job;
                if (
                  entry.snapshot.state !== 'connected' ||
                  sequence !== jobs.size + 1 ||
                  sequence > Math.min(64, filesPolicy.maxEntries) ||
                  typeof nativeId !== 'bigint' ||
                  nativeId <= 0n ||
                  nativeId > 0xffffffffffffffffn ||
                  !Number.isSafeInteger(size) ||
                  size < 0 ||
                  size >
                    Math.min(
                      printerSelection.maxJobBytes,
                      filesPolicy.maxFileBytes,
                    ) ||
                  size >
                    Math.min(
                      printerSelection.maxTotalBytes,
                      filesPolicy.maxTotalBytes,
                    ) -
                      total ||
                  [...jobs.values()].some(
                    (other) => other.nativeId === nativeId,
                  )
                )
                  throw new Error('Invalid printer completion');
                const jobId = randomBytes(16).toString('hex');
                if (jobs.has(jobId)) throw new Error('Duplicate print locator');
                jobs.set(jobId, { sequence, nativeId, size });
                total += size;
                this.emit('event', {
                  type: 'printer.job.ready',
                  session: structuredClone(entry.snapshot),
                  printJob: { jobId, size },
                } satisfies SessionEvent);
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
              }
            }),
          );
        }
        if (entry.hostPrintersEnabled && worker.onHostPrinterResources)
          entry.unsubscribers.push(
            worker.onHostPrinterResources((value) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              try {
                validateHostPrinterResourceDiagnostics(value);
                const previous = entry.snapshot.hostPrinterResources;
                if (
                  previous &&
                  (value.chargedBytes < previous.chargedBytes ||
                    (previous.started && !value.started) ||
                    (previous.retired && !value.retired) ||
                    (previous.joined && !value.joined) ||
                    (previous.forced && !value.forced))
                )
                  throw new Error('Host printer resource state regressed');
                const diagnostics = structuredClone(value);
                entry.snapshot.hostPrinterResources = diagnostics;
                entry.snapshot.updatedAt = this.options.now();
                this.emit('event', {
                  type: 'host-printer.resources',
                  session: structuredClone(entry.snapshot),
                  hostPrinterResources: diagnostics,
                });
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
              }
            }),
          );
        if (worker.onCertificate)
          entry.unsubscribers.push(
            worker.onCertificate((prompt) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              if (
                entry.snapshot.state !== 'awaiting-user' ||
                entry.certificate ||
                entry.certificateLookup
              ) {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              if (
                this.certificateTrust &&
                entry.trustKey &&
                entry.worker.certificateValidity === true
              ) {
                const lookup = Symbol('certificate-trust-lookup');
                entry.certificateLookup = lookup;
                void this.resolveTrustedCertificate(entry, prompt, lookup);
                return;
              }
              this.promptCertificate(entry, prompt);
            }),
          );
        if (worker.onCursor)
          entry.unsubscribers.push(
            worker.onCursor((cursor) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              try {
                validateCursorState(cursor);
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              if (
                entry.cursor &&
                (cursor.revision <= entry.cursor.revision ||
                  (cursor.shapeId !== 0n &&
                    cursor.shapeId === entry.cursor.shapeId &&
                    (cursor.width !== entry.cursor.width ||
                      cursor.height !== entry.cursor.height ||
                      cursor.hotX !== entry.cursor.hotX ||
                      cursor.hotY !== entry.cursor.hotY)))
              ) {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              const rgba =
                cursor.rgba &&
                (entry.cursor?.shapeId === cursor.shapeId
                  ? entry.cursor.rgba
                  : Buffer.from(cursor.rgba));
              entry.cursor = {
                ...cursor,
                ...(rgba ? { rgba } : {}),
              };
              this.emit('event', {
                type: 'cursor.state',
                session: structuredClone(entry.snapshot),
                cursor: entry.cursor,
              });
            }),
          );
        if (worker.onDisplay)
          entry.unsubscribers.push(
            worker.onDisplay((display) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              const previous = entry.display;
              try {
                validateDisplayState(display);
                if (
                  entry.snapshot.state !== 'connected' ||
                  display.dynamicResolution !== entry.dynamicResolution ||
                  (previous &&
                    (display.generation < previous.generation ||
                      (display.generation === previous.generation &&
                        (display.width !== previous.width ||
                          display.height !== previous.height ||
                          display.framebufferRevision !==
                            previous.framebufferRevision)) ||
                      (display.generation > previous.generation &&
                        display.framebufferRevision <=
                          previous.framebufferRevision)))
                )
                  throw new Error('Invalid display state');
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              entry.display = { ...display };
              this.displayEvent(
                entry,
                previous && display.generation > previous.generation
                  ? 'display.resize'
                  : 'display.info',
              );
            }),
          );
        if (worker.onTouch)
          entry.unsubscribers.push(
            worker.onTouch((touch) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              const previous = entry.touch;
              try {
                validateTouchState(touch);
                if (
                  entry.snapshot.state !== 'connected' ||
                  touch.enabled !== entry.touchEnabled ||
                  (previous &&
                    (touch.revision <= previous.revision ||
                      touch.generation < previous.generation ||
                      (touch.generation === previous.generation &&
                        (touch.width !== previous.width ||
                          touch.height !== previous.height))))
                )
                  throw new Error('Invalid touch state');
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              entry.touch = { ...touch };
              this.emit('event', {
                type: 'touch.info',
                session: structuredClone(entry.snapshot),
                touch: { ...touch },
              });
            }),
          );
        if (entry.clipboardPolicy) {
          const selected = config.clipboard!;
          if (
            !selected.mode ||
            selected.text === false ||
            (selected.html &&
              (!worker.readClipboardHtml || !worker.writeClipboardHtml)) ||
            (selected.images &&
              (!worker.readClipboardImage || !worker.writeClipboardImage)) ||
            selected.files ||
            !worker.onClipboard ||
            !worker.readClipboardText ||
            !worker.writeClipboardText ||
            !worker.revokeClipboardText
          )
            throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
          entry.clipboardOwnership = new ClipboardOwnership({
            source: () => entry.clipboard,
            read: (revision) => worker.readClipboardText!(revision),
            write: (text) => worker.writeClipboardText!(text),
            ...(selected.html
              ? {
                  readHtml: (revision: bigint) =>
                    worker.readClipboardHtml!(revision),
                  writeHtml: (item: ClipboardHtmlItem) =>
                    worker.writeClipboardHtml!(item),
                }
              : {}),
            revoke: () => worker.revokeClipboardText!(),
            ...(selected.images
              ? {
                  readImage: (revision: bigint) =>
                    worker.readClipboardImage!(revision),
                  writeImage: (item: ClipboardImageItem) =>
                    worker.writeClipboardImage!(item),
                }
              : {}),
            terminate: () => {
              if (
                !entry.released &&
                !terminal(entry.snapshot.state) &&
                entry.snapshot.state !== 'closing'
              )
                this.fail(entry, 'CLIPBOARD_FAILED');
            },
          });
          entry.unsubscribers.push(
            worker.onClipboard((value) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              try {
                const {
                  generation,
                  revision,
                  maximum,
                  ready,
                  toServer,
                  fromServer,
                  remoteText,
                  localAccepted,
                  localPending,
                  remotePending,
                  html,
                  remoteHtml,
                  localHtmlAccepted,
                  image,
                  remoteImage,
                  localImageAccepted,
                } = value;
                const state = {
                  generation,
                  revision,
                  maximum,
                  ready,
                  toServer,
                  fromServer,
                  remoteText,
                  localAccepted,
                  localPending,
                  remotePending,
                  ...(html
                    ? {
                        html: true as const,
                        remoteHtml: remoteHtml!,
                        localHtmlAccepted: localHtmlAccepted!,
                      }
                    : {}),
                  ...(image
                    ? {
                        image: true as const,
                        remoteImage: remoteImage!,
                        localImageAccepted: localImageAccepted!,
                      }
                    : {}),
                };
                const old = entry.clipboard,
                  policy = entry.clipboardPolicy!;
                validateClipboardState(value);
                validateClipboardState(state);
                if (
                  (state.ready && entry.snapshot.state !== 'connected') ||
                  state.maximum !== policy.maximum ||
                  state.toServer !== policy.toServer ||
                  state.fromServer !== policy.fromServer ||
                  state.html !== policy.html ||
                  state.image !== policy.image ||
                  (old &&
                    (state.generation !== old.generation ||
                      state.revision < old.revision ||
                      (old.ready && !state.ready)))
                )
                  throw new Error();
                entry.clipboard = state;
                this.clipboardEvent(entry);
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
              }
            }),
          );
        }
        if (
          entry.microphoneEnabled &&
          (typeof worker.onMicrophone !== 'function' ||
            typeof (entry.microphoneCodec === 'opus'
              ? worker.sendMicrophoneOpus
              : worker.sendMicrophone) !== 'function' ||
            typeof worker.resetMicrophone !== 'function')
        ) {
          this.fail(entry, 'RDP_SETTING_NOT_IMPLEMENTED');
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
        if (entry.microphoneEnabled) {
          const backend = {
            source: () => entry.microphone,
            onSource: (sink: (state: MicrophoneState) => void) => {
              if (entry.microphoneSink)
                throw new Error('Duplicate microphone retirement listener');
              entry.microphoneSink = sink;
              return () => {
                if (entry.microphoneSink === sink) delete entry.microphoneSink;
              };
            },
            reset: (epoch: bigint) => worker.resetMicrophone!(epoch),
            terminate: () => {
              if (
                !entry.released &&
                !terminal(entry.snapshot.state) &&
                entry.snapshot.state !== 'closing'
              )
                this.fail(entry, 'WORKER_FAILED');
            },
          };
          entry.microphoneOwnership =
            entry.microphoneCodec === 'opus'
              ? new MicrophoneOwnership({
                  ...backend,
                  codec: 'opus',
                  submit: (packet) => worker.sendMicrophoneOpus!(packet),
                })
              : new MicrophoneOwnership({
                  ...backend,
                  codec: 'pcm',
                  submit: (packet) => worker.sendMicrophone!(packet),
                });
        }
        if (worker.onMicrophone)
          entry.unsubscribers.push(
            worker.onMicrophone((value) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              try {
                const { enabled, availability, revision, epoch, timestampUs } =
                  value;
                const state = {
                  enabled,
                  availability,
                  revision,
                  epoch,
                  timestampUs,
                };
                encodeMicrophoneState(state);
                validateMicrophoneStateProgress(entry.microphone, state);
                if (
                  !entry.microphoneEnabled ||
                  !enabled ||
                  (availability === 'ready' &&
                    entry.snapshot.state !== 'connected')
                )
                  throw new Error('Invalid microphone source');
                entry.microphone = state;
                entry.microphoneSink?.({ ...state });
                this.microphoneEvent(entry);
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
              }
            }),
          );
        if (
          entry.audioEnabled &&
          (!worker.onAudio ||
            (config.media?.audioOutput === 'opus' && !worker.resetAudio))
        ) {
          this.fail(entry, 'RDP_SETTING_NOT_IMPLEMENTED');
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        }
        if (worker.onMediaDirty)
          entry.unsubscribers.push(
            worker.onMediaDirty((revision) => {
              this.relayMediaDirty(entry, revision);
            }),
          );
        if (worker.onAudio)
          entry.unsubscribers.push(
            worker.onAudio((event) => {
              if (
                entry.released ||
                terminal(entry.snapshot.state) ||
                entry.snapshot.state === 'closing'
              )
                return;
              let accepted: SessionAudioEvent;
              try {
                if (
                  !entry.audio ||
                  (entry.snapshot.state !== 'connected' &&
                    (event?.type !== 'state' ||
                      event.state?.availability === 'ready'))
                )
                  throw new Error('Invalid audio source');
                accepted = entry.audio.acceptEvent(event);
              } catch {
                this.fail(entry, 'WORKER_INVALID_STATE');
                return;
              }
              const subscriber = entry.audioListener;
              if (
                subscriber &&
                entry.attachments.get('media') === subscriber.lease
              )
                subscriber.sink(accepted);
            }),
          );
        if (terminal(entry.snapshot.state))
          throw new SessionError('WORKER_START_FAILED');
      } catch (error) {
        this.fail(entry, 'WORKER_START_FAILED');
        if (
          error instanceof SessionError &&
          error.code === 'RDP_SETTING_NOT_IMPLEMENTED'
        )
          throw error;
        throw new SessionError('WORKER_START_FAILED');
      }
      this.transition(entry, 'starting');
      void this.start(entry, config);
      return structuredClone(entry.snapshot);
    } catch (error) {
      this.totals.rejected++;
      if (error instanceof HostPortPolicyError)
        this.auditPortPolicy(error.device, 'deny');
      throw publicSessionError(error);
    }
  }
  private startupExpired(entry: Entry): boolean {
    return (
      entry.startupExpiresNs !== undefined &&
      process.hrtime.bigint() >= entry.startupExpiresNs
    );
  }
  private async start(
    entry: Entry,
    config: SessionCreate,
    propagate = false,
  ): Promise<void> {
    const epoch = entry.workerEpoch;
    let timer: NodeJS.Timeout | undefined;
    let aborted: (() => void) | undefined;
    entry.startupExpiresNs =
      process.hrtime.bigint() +
      BigInt(this.options.startupTimeoutMs) * 1_000_000n;
    try {
      await Promise.race([
        Promise.resolve().then(() => {
          if (!entry.abort.signal.aborted) {
            if (this.startupExpired(entry))
              throw new SessionError('WORKER_START_TIMEOUT');
            return entry.worker.start(
              config,
              entry.abort.signal,
              this.sessionConfigPolicy(),
            );
          }
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new SessionError('WORKER_START_TIMEOUT')),
            this.options.startupTimeoutMs,
          );
        }),
        new Promise<never>((_, reject) => {
          aborted = () => reject(new SessionError('WORKER_START_FAILED'));
          if (entry.abort.signal.aborted) aborted();
          else
            entry.abort.signal.addEventListener('abort', aborted, {
              once: true,
            });
        }),
      ]);
      if (this.startupExpired(entry))
        throw new SessionError('WORKER_START_TIMEOUT');
    } catch (error) {
      if (entry.workerEpoch !== epoch) return;
      const code =
        error instanceof SessionError ? error.code : 'WORKER_START_FAILED';
      if (propagate) throw new SessionError(code);
      if (
        !terminal(entry.snapshot.state) &&
        entry.snapshot.state !== 'closing'
      ) {
        if (this.reconnectable(entry, code)) this.beginReconnect(entry);
        else this.fail(entry, code);
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (aborted) entry.abort.signal.removeEventListener('abort', aborted);
      delete entry.startupExpiresNs;
      // Remove manager-owned credential references after delivery/deadline; backend must honor abort.
      delete config.auth.password;
      delete config.auth.passwordHash;
      if (config.gateway) {
        delete config.gateway.password;
        delete config.gateway.accessToken;
      }
      if (config.proxy) {
        delete config.proxy.username;
        delete config.proxy.password;
      }
    }
  }
  private workerState(entry: Entry, state: SessionState): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    if (this.startupExpired(entry)) {
      this.fail(entry, 'WORKER_START_TIMEOUT');
      return;
    }
    if (state === 'failed') {
      if (this.reconnectable(entry, 'WORKER_FAILED'))
        this.beginReconnect(entry);
      else this.fail(entry, 'WORKER_FAILED');
      return;
    }
    if (state === entry.snapshot.state) return;
    if (
      entry.clipboardOwnership &&
      entry.snapshot.state === 'connected' &&
      !['closing', 'closed'].includes(state)
    ) {
      this.fail(entry, 'CLIPBOARD_FAILED');
      return;
    }
    if (state !== 'awaiting-user') {
      delete entry.certificate;
      delete entry.certificateLookup;
      delete entry.certificateBusy;
    }
    if (
      !Object.hasOwn(transitions, state) ||
      !transitions[entry.snapshot.state].includes(state)
    ) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    this.transition(entry, state);
    if (state === 'closed' || state === 'closing') void this.cleanup(entry);
  }
  private transition(entry: Entry, state: SessionState): void {
    entry.snapshot.state = state;
    entry.snapshot.updatedAt = this.options.now();
    this.emit('event', {
      type: 'session.state',
      session: structuredClone(entry.snapshot),
    });
    if (state === 'connected') this.scheduleIdleTimeout(entry);
    else this.cancelIdleTimeout(entry);
  }
  private cancelIdleTimeout(entry: Entry): void {
    if (!entry.idleTimer) return;
    clearTimeout(entry.idleTimer);
    delete entry.idleTimer;
  }
  private scheduleIdleTimeout(entry: Entry): void {
    this.cancelIdleTimeout(entry);
    const idleSessionMs = entry.idleSessionMs;
    if (
      idleSessionMs === undefined ||
      this.stopping ||
      entry.released ||
      entry.snapshot.state !== 'connected' ||
      entry.attachments.size !== 0
    )
      return;
    const timer = setTimeout(() => {
      if (entry.idleTimer !== timer) return;
      delete entry.idleTimer;
      if (
        this.stopping ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state !== 'connected' ||
        entry.attachments.size !== 0
      )
        return;
      this.transition(entry, 'closing');
      void this.cleanup(entry);
    }, idleSessionMs);
    timer.unref();
    entry.idleTimer = timer;
  }
  private promptCertificate(entry: Entry, prompt: CertificatePrompt): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    if (entry.snapshot.state !== 'awaiting-user' || entry.certificate) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    entry.certificate = structuredClone(prompt);
    this.emit('event', {
      type: 'certificate.prompt',
      session: structuredClone(entry.snapshot),
      certificate: structuredClone(prompt),
    });
  }
  private async resolveTrustedCertificate(
    entry: Entry,
    prompt: CertificatePrompt,
    lookup: symbol,
  ): Promise<void> {
    const epoch = entry.workerEpoch;
    const active = () =>
      !entry.released &&
      !terminal(entry.snapshot.state) &&
      entry.snapshot.state === 'awaiting-user' &&
      entry.certificateLookup === lookup &&
      entry.workerEpoch === epoch &&
      !entry.certificateBusy;
    try {
      const store = this.certificateTrust;
      const key = entry.trustKey;
      if (!store || !key) {
        if (active()) {
          delete entry.certificateLookup;
          this.promptCertificate(entry, prompt);
        }
        return;
      }
      let stored: string | undefined;
      try {
        stored = await store.read(key);
      } catch {
        if (active()) {
          delete entry.certificateLookup;
          this.fail(entry, 'CERTIFICATE_TRUST_FAILED');
        }
        return;
      }
      if (!active()) return;
      delete entry.certificateLookup;
      if (stored !== undefined) {
        if (!validTrustedFingerprint(stored)) {
          this.fail(entry, 'CERTIFICATE_TRUST_FAILED');
          return;
        }
        if (stored !== prompt.fingerprint) {
          this.fail(entry, 'RDP_CERTIFICATE_CHANGED');
          return;
        }
        if (prompt.hostnameMismatch) {
          this.fail(entry, 'RDP_CERTIFICATE_REJECTED');
          return;
        }
        try {
          if (entry.workerEpoch !== epoch || !entry.worker.decideCertificate)
            throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
          await entry.worker.decideCertificate(prompt, true);
        } catch {
          if (
            entry.workerEpoch === epoch &&
            !entry.released &&
            !terminal(entry.snapshot.state) &&
            entry.snapshot.state !== 'closing'
          )
            this.fail(entry, 'CERTIFICATE_PROMPT_STALE');
        }
        return;
      }
      this.promptCertificate(entry, prompt);
    } catch {
      if (active()) {
        delete entry.certificateLookup;
        this.fail(entry, 'CERTIFICATE_TRUST_FAILED');
      }
    }
  }
  private createReconnectState(
    config: SessionCreate,
    policy: ReconnectPolicy,
    limits: Readonly<SessionWorkerLimits>,
  ): ReconnectState {
    const base = structuredClone(config);
    const password =
      config.auth.password === undefined
        ? undefined
        : Buffer.from(config.auth.password, 'utf8');
    const proxyUsername =
      config.proxy?.username === undefined
        ? undefined
        : Buffer.from(config.proxy.username, 'utf8');
    const proxyPassword =
      config.proxy?.password === undefined
        ? undefined
        : Buffer.from(config.proxy.password, 'utf8');
    delete base.auth.password;
    delete base.auth.passwordHash;
    if (base.proxy) {
      delete base.proxy.username;
      delete base.proxy.password;
    }
    return {
      config: base,
      ...(password ? { password } : {}),
      ...(proxyUsername ? { proxyUsername } : {}),
      ...(proxyPassword ? { proxyPassword } : {}),
      limits,
      maxAttempts: policy.maxAttempts,
      delayMs: policy.delayMs,
      attempts: 0,
      cancelled: false,
    };
  }
  private reconnectConfig(entry: Entry): SessionCreate {
    const state = entry.reconnect!;
    const config = structuredClone(state.config);
    if (state.password) config.auth.password = state.password.toString('utf8');
    if (config.proxy) {
      if (state.proxyUsername)
        config.proxy.username = state.proxyUsername.toString('utf8');
      if (state.proxyPassword)
        config.proxy.password = state.proxyPassword.toString('utf8');
    }
    return config;
  }
  private wipeReconnect(entry: Entry): void {
    const state = entry.reconnect;
    if (!state) return;
    state.cancelled = true;
    delete state.timer;
    delete state.cancelDelay;
    state.password?.fill(0);
    state.proxyUsername?.fill(0);
    state.proxyPassword?.fill(0);
    delete state.password;
    delete state.proxyUsername;
    delete state.proxyPassword;
  }
  private handleCertificate(entry: Entry, prompt: CertificatePrompt): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    if (
      entry.snapshot.state !== 'awaiting-user' ||
      entry.certificate ||
      entry.certificateLookup
    ) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    if (
      this.certificateTrust &&
      entry.trustKey &&
      entry.worker.certificateValidity === true
    ) {
      const lookup = Symbol('certificate-trust-lookup');
      entry.certificateLookup = lookup;
      void this.resolveTrustedCertificate(entry, prompt, lookup);
      return;
    }
    this.promptCertificate(entry, prompt);
  }
  private handleCursor(entry: Entry, cursor: CursorState): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    try {
      validateCursorState(cursor);
    } catch {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    if (
      entry.cursor &&
      (cursor.revision <= entry.cursor.revision ||
        (cursor.shapeId !== 0n &&
          cursor.shapeId === entry.cursor.shapeId &&
          (cursor.width !== entry.cursor.width ||
            cursor.height !== entry.cursor.height ||
            cursor.hotX !== entry.cursor.hotX ||
            cursor.hotY !== entry.cursor.hotY)))
    ) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    const rgba =
      cursor.rgba &&
      (entry.cursor?.shapeId === cursor.shapeId
        ? entry.cursor.rgba
        : Buffer.from(cursor.rgba));
    entry.cursor = {
      ...cursor,
      ...(rgba ? { rgba } : {}),
    };
    this.emit('event', {
      type: 'cursor.state',
      session: structuredClone(entry.snapshot),
      cursor: entry.cursor,
    });
  }
  private handleDisplay(entry: Entry, display: DisplayState): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    const previous = entry.display;
    try {
      validateDisplayState(display);
      if (
        entry.snapshot.state !== 'connected' ||
        display.dynamicResolution !== entry.dynamicResolution ||
        (previous &&
          (display.generation < previous.generation ||
            (display.generation === previous.generation &&
              (display.width !== previous.width ||
                display.height !== previous.height ||
                display.framebufferRevision !==
                  previous.framebufferRevision)) ||
            (display.generation > previous.generation &&
              display.framebufferRevision <= previous.framebufferRevision)))
      )
        throw new Error('Invalid display state');
    } catch {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    entry.display = { ...display };
    this.displayEvent(
      entry,
      previous && display.generation > previous.generation
        ? 'display.resize'
        : 'display.info',
    );
  }
  private handleTouch(entry: Entry, touch: TouchState): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      return;
    const previous = entry.touch;
    try {
      validateTouchState(touch);
      if (
        entry.snapshot.state !== 'connected' ||
        touch.enabled !== entry.touchEnabled ||
        (previous &&
          (touch.revision <= previous.revision ||
            touch.generation < previous.generation ||
            (touch.generation === previous.generation &&
              (touch.width !== previous.width ||
                touch.height !== previous.height))))
      )
        throw new Error('Invalid touch state');
    } catch {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    entry.touch = { ...touch };
    this.emit('event', {
      type: 'touch.info',
      session: structuredClone(entry.snapshot),
      touch: { ...touch },
    });
  }
  private handleWorkerFailure(entry: Entry, code?: SessionErrorCode): void {
    if (this.reconnectable(entry, code)) {
      this.beginReconnect(entry);
      return;
    }
    this.fail(
      entry,
      code && Object.hasOwn(failures, code) ? code : 'WORKER_FAILED',
    );
  }
  private reconnectable(entry: Entry, code?: SessionErrorCode): boolean {
    const state = entry.reconnect;
    if (
      !state ||
      state.cancelled ||
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing' ||
      this.stopping ||
      state.retiring ||
      state.timer
    )
      return false;
    const resolved =
      code && Object.hasOwn(failures, code) ? code : 'WORKER_FAILED';
    return (
      reconnectableFailures.has(resolved) && state.attempts < state.maxAttempts
    );
  }
  private beginReconnect(entry: Entry): void {
    const state = entry.reconnect;
    if (
      !state ||
      state.cancelled ||
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing' ||
      this.stopping
    )
      return;
    if (!transitions[entry.snapshot.state]?.includes('reconnecting')) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    const previous = entry.worker;
    entry.workerEpoch++;
    for (const unsubscribe of entry.unsubscribers.splice(0)) {
      try {
        unsubscribe();
      } catch {
        /* Reconnect continues after a faulty listener cleanup. */
      }
    }
    entry.tokens.clear();
    entry.attachments.clear();
    delete entry.certificate;
    delete entry.certificateLookup;
    delete entry.certificateBusy;
    delete entry.cursor;
    delete entry.display;
    delete entry.touch;
    delete entry.audio;
    delete entry.audioListener;
    this.transition(entry, 'reconnecting');
    const retire = this.retireWorker(previous);
    const retirement = { worker: previous, promise: retire };
    state.retiring = retirement;
    void retire.then((joined) => {
      if (state.retiring !== retirement) return;
      if (
        state.cancelled ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state === 'closing'
      )
        return;
      if (!joined) {
        this.fail(entry, 'WORKER_FAILED');
        return;
      }
      delete state.retiring;
      state.retiredWorker = previous;
      this.scheduleReconnectAttempt(entry);
    });
  }
  private retireWorker(worker: SessionWorker): Promise<boolean> {
    return (async () => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(() => worker.close()),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error()),
              this.options.shutdownTimeoutMs,
            );
            timer.unref();
          }),
        ]);
        return true;
      } catch {
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        try {
          const completion = worker.terminate();
          if (!completion || typeof completion.then !== 'function')
            return false;
          await Promise.race([
            Promise.resolve(completion),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error()),
                this.options.terminationTimeoutMs,
              );
              timer.unref();
            }),
          ]);
          return true;
        } catch {
          return false;
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    })();
  }
  private scheduleReconnectAttempt(entry: Entry): void {
    const state = entry.reconnect;
    if (
      !state ||
      state.cancelled ||
      state.timer ||
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing' ||
      this.stopping
    )
      return;
    if (state.attempts >= state.maxAttempts) {
      this.fail(entry, 'WORKER_FAILED');
      return;
    }
    const run = () => {
      delete state.timer;
      delete state.cancelDelay;
      if (
        state.cancelled ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state === 'closing' ||
        this.stopping
      )
        return;
      void this.startReconnectAttempt(entry);
    };
    if (state.delayMs === 0) {
      queueMicrotask(run);
      return;
    }
    state.cancelDelay = () => {
      if (state.timer) clearTimeout(state.timer);
      delete state.timer;
      delete state.cancelDelay;
    };
    state.timer = setTimeout(run, state.delayMs);
    state.timer.unref();
  }
  private async startReconnectAttempt(entry: Entry): Promise<void> {
    const state = entry.reconnect;
    if (
      !state ||
      state.cancelled ||
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing' ||
      this.stopping ||
      state.attempts >= state.maxAttempts
    )
      return;
    state.attempts++;
    if (!transitions[entry.snapshot.state]?.includes('connecting')) {
      this.fail(entry, 'WORKER_INVALID_STATE');
      return;
    }
    this.transition(entry, 'connecting');
    let worker: SessionWorker;
    try {
      if (!this.factory) throw new Error();
      worker = this.factory(state.limits);
      if (
        !worker ||
        typeof worker !== 'object' ||
        this.ownedWorkers.has(worker)
      )
        throw new Error();
    } catch {
      this.retryReconnect(entry, 'WORKER_START_FAILED');
      return;
    }
    this.ownedWorkers.add(worker);
    delete state.retiredWorker;
    entry.worker = worker;
    const epoch = ++entry.workerEpoch;
    this.bindReplacementWorker(entry, worker, epoch);
    try {
      await this.start(entry, this.reconnectConfig(entry), true);
    } catch (error) {
      if (
        entry.workerEpoch !== epoch ||
        state.cancelled ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        (entry.snapshot.state as SessionState) === 'closing' ||
        this.stopping
      )
        return;
      this.handleWorkerFailure(
        entry,
        error instanceof SessionError ? error.code : 'WORKER_START_FAILED',
      );
    }
  }
  private retryReconnect(entry: Entry, code: SessionErrorCode): void {
    const state = entry.reconnect;
    if (
      !state ||
      state.cancelled ||
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing' ||
      this.stopping
    )
      return;
    if (state.attempts >= state.maxAttempts) {
      this.fail(entry, code);
      return;
    }
    if (entry.snapshot.state !== 'reconnecting') {
      if (!transitions[entry.snapshot.state]?.includes('reconnecting')) {
        this.fail(entry, 'WORKER_INVALID_STATE');
        return;
      }
      this.transition(entry, 'reconnecting');
    }
    this.scheduleReconnectAttempt(entry);
  }
  private bindFreeRdpLog(
    entry: Entry,
    worker: SessionWorker,
    epoch?: number,
  ): void {
    const sink = this.freeRdpLog;
    if (!sink || !worker.onFreeRdpLog) return;
    entry.unsubscribers.push(
      worker.onFreeRdpLog((value) => {
        if (
          this.stopping ||
          entry.released ||
          (epoch !== undefined && entry.workerEpoch !== epoch) ||
          !value ||
          typeof value !== 'object' ||
          typeof value.level !== 'string' ||
          !freeRdpLogLevels.has(value.level) ||
          typeof value.text !== 'string' ||
          value.text.length > 512 ||
          !/^[\x20-\x7e]*$/.test(value.text)
        )
          return;
        try {
          sink(
            Object.freeze({
              sessionId: entry.snapshot.sessionId,
              level: value.level,
              text: value.text,
            }),
          );
        } catch {
          /* A host log sink failure never changes session state. */
        }
      }),
    );
  }
  private bindReplacementWorker(
    entry: Entry,
    worker: SessionWorker,
    epoch: number,
  ): void {
    const active = () => entry.workerEpoch === epoch;
    entry.unsubscribers.push(
      worker.onState((state) => {
        if (!active()) return;
        this.workerState(entry, state);
      }),
    );
    entry.unsubscribers.push(
      worker.onFailure((code) => {
        if (!active()) return;
        this.handleWorkerFailure(entry, code);
      }),
    );
    this.bindFreeRdpLog(entry, worker, epoch);
    if (worker.onCertificate)
      entry.unsubscribers.push(
        worker.onCertificate((prompt) => {
          if (!active()) return;
          this.handleCertificate(entry, prompt);
        }),
      );
    if (worker.onCursor)
      entry.unsubscribers.push(
        worker.onCursor((cursor) => {
          if (!active()) return;
          this.handleCursor(entry, cursor);
        }),
      );
    if (worker.onDisplay)
      entry.unsubscribers.push(
        worker.onDisplay((display) => {
          if (!active()) return;
          this.handleDisplay(entry, display);
        }),
      );
    if (worker.onTouch)
      entry.unsubscribers.push(
        worker.onTouch((touch) => {
          if (!active()) return;
          this.handleTouch(entry, touch);
        }),
      );
    if (worker.onMediaDirty)
      entry.unsubscribers.push(
        worker.onMediaDirty((revision) => {
          if (!active()) return;
          this.relayMediaDirty(entry, revision);
        }),
      );
  }
  private relayMediaDirty(entry: Entry, revision: bigint): void {
    if (
      entry.released ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state !== 'connected'
    )
      return;
    const subscriber = entry.mediaDirtyListener;
    if (!subscriber || entry.attachments.get('media') !== subscriber.lease)
      return;
    try {
      subscriber.sink(revision);
    } catch {
      this.fail(entry, 'WORKER_INVALID_STATE');
    }
  }
  private fail(entry: Entry, code: SessionErrorCode): void {
    if (terminal(entry.snapshot.state)) return;
    entry.snapshot.error = new SessionError(code).failure;
    entry.tokens.clear();
    delete entry.certificate;
    delete entry.certificateLookup;
    delete entry.certificateBusy;
    delete entry.cursor;
    delete entry.display;
    delete entry.touch;
    delete entry.audio;
    delete entry.audioListener;
    delete entry.mediaDirtyListener;
    entry.abort.abort();
    this.totals.failed++;
    this.transition(entry, 'failed');
    this.emit('event', {
      type: 'session.error',
      session: structuredClone(entry.snapshot),
    });
    void this.cleanup(entry);
  }
  private cleanup(entry: Entry): Promise<void> {
    if (entry.cleanup) return entry.cleanup;
    entry.abort.abort();
    this.cancelIdleTimeout(entry);
    const reconnect = entry.reconnect;
    if (reconnect) {
      reconnect.cancelDelay?.();
      if (reconnect.timer) clearTimeout(reconnect.timer);
      this.wipeReconnect(entry);
    }
    entry.tokens.clear();
    const microphoneClose = entry.microphoneOwnership?.close();
    const clipboardClose = entry.clipboardOwnership?.close();
    entry.printJobs?.clear();
    delete entry.printDownload;
    const filesClose = entry.files?.close();
    delete entry.clipboardGrant;
    delete entry.clipboard;
    delete entry.clipboardListener;
    delete entry.microphoneGrant;
    delete entry.microphone;
    delete entry.microphoneListener;
    delete entry.certificate;
    delete entry.certificateLookup;
    delete entry.certificateBusy;
    delete entry.cursor;
    delete entry.display;
    delete entry.touch;
    delete entry.audio;
    delete entry.audioListener;
    delete entry.mediaDirtyListener;
    for (const unsubscribe of entry.unsubscribers.splice(0)) {
      try {
        unsubscribe();
      } catch {
        /* Cleanup continues after a faulty backend listener. */
      }
    }
    entry.cleanup = (async () => {
      let timer: NodeJS.Timeout | undefined;
      let retired = false;
      let termination: Promise<void> | undefined;
      const graceful = Promise.all([
        Promise.resolve().then(async () => {
          await filesClose;
          const retiring = reconnect?.retiring;
          if (retiring && retiring.worker === entry.worker) {
            if (!(await retiring.promise)) throw new Error();
          } else if (reconnect?.retiredWorker !== entry.worker) {
            await entry.worker.close();
          }
        }),
        microphoneClose,
        clipboardClose,
      ]);
      try {
        await Promise.race([
          graceful,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error()),
              this.options.shutdownTimeoutMs,
            );
          }),
        ]);
        retired = true;
      } catch {
        try {
          const completion = entry.worker.terminate();
          if (completion && typeof completion.then === 'function') {
            termination = Promise.resolve(completion);
            if (timer) clearTimeout(timer);
            await Promise.race([
              termination,
              new Promise<never>((_, reject) => {
                timer = setTimeout(
                  () => reject(new Error()),
                  this.options.terminationTimeoutMs,
                );
              }),
            ]);
            retired = true;
          }
        } catch {
          /* Forced cleanup remains bounded even for a faulty trusted backend. */
        }
      } finally {
        if (timer) clearTimeout(timer);
        entry.released = retired;
        entry.finishHostPortAudit?.();
        delete entry.finishHostPortAudit;
        if (!retired) {
          // Bounded API waiting is not proof that an owned worker has retired.
          const release = () => {
            if (entry.released) return;
            entry.released = true;
            this.prune();
          };
          void graceful.then(release).catch(() => {});
          if (termination) void termination.then(release).catch(() => {});
        }
        if (!terminal(entry.snapshot.state)) this.transition(entry, 'closed');
        this.prune();
      }
    })();
    return entry.cleanup;
  }
  get(id: string, principal: Principal): SessionSnapshot {
    this.prune();
    return structuredClone(this.entry(id, principal).snapshot);
  }
  /** Returns session-bound authority; every operation/IO checks live state. */
  files(id: string, principal: Principal): ManagedFiles {
    const entry = this.entry(id, principal);
    if (!this.filesPolicy || !entry.files)
      throw new SessionError('FILES_NOT_IMPLEMENTED');
    entry.files.authorize();
    return entry.files;
  }
  listPrintJobs(id: string, principal: Principal): PrintJob[] {
    const entry = this.entry(id, principal);
    if (!entry.printJobs || !entry.files) throw new FileError('FILE_NOT_FOUND');
    entry.files.authorize();
    return Array.from(entry.printJobs, ([jobId, job]) => ({
      jobId,
      size: job.size,
    }));
  }
  async downloadPrintJob(
    id: string,
    principal: Principal,
    jobId: string,
    signal?: AbortSignal,
  ) {
    const entry = this.entry(id, principal);
    const job = entry.printJobs?.get(jobId);
    if (!job || !entry.printDownload) throw new FileError('FILE_NOT_FOUND');
    return entry.printDownload(jobId, job.nativeId, job.size, signal);
  }
  async close(id: string, principal: Principal): Promise<SessionSnapshot> {
    const entry = this.entry(id, principal);
    if (!terminal(entry.snapshot.state) && entry.snapshot.state !== 'closing')
      this.transition(entry, 'closing');
    await this.cleanup(entry);
    return structuredClone(entry.snapshot);
  }
  mintToken(
    id: string,
    principal: Principal,
    channel: SessionChannel,
  ): {
    token: string;
    expiresAt: number;
    channel: SessionChannel;
    role: 'controller';
  } {
    const entry = this.entry(id, principal);
    if (
      this.stopping ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      throw new SessionError('SESSION_NOT_ATTACHABLE');
    if (channel !== 'control' && channel !== 'media')
      throw new SessionError('ATTACH_INVALID');
    this.expireTokens(entry);
    if (entry.tokens.size >= this.options.maxTokensPerSession)
      throw new SessionError('TOKEN_LIMIT');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.options.now() + this.options.tokenTtlMs;
    entry.tokens.set(digest(token), { channel, expiresAt });
    return { token, expiresAt, channel, role: 'controller' };
  }
  attach(
    id: string,
    token: string,
    channel: SessionChannel,
  ): {
    release: () => void;
    session: SessionSnapshot;
    certificate?: CertificatePrompt;
    cursor?: CursorState;
    readonly display: DisplayState | undefined;
    readonly touch: TouchState | undefined;
    readonly resizing: boolean;
    readonly audio: SessionAudioSnapshot | undefined;
    readonly audioFailed: boolean;
    onAudio: (listener: (event: SessionAudioEvent) => void) => () => void;
    onMediaDirty?: (listener: (revision: bigint) => void) => () => void;
    resetAudio: (expectedEpoch: bigint) => Promise<AudioResetResult>;
    readonly microphone: MicrophoneState | undefined;
    readonly microphoneCodec: 'pcm' | 'opus';
    readonly microphoneSnapshot: SessionMicrophoneSnapshot;
    readonly microphoneFailed: boolean;
    onMicrophone: (
      listener: (snapshot: SessionMicrophoneSnapshot) => void,
    ) => () => void;
    startMicrophone: () => boolean;
    stopMicrophone: () => Promise<boolean>;
    readonly clipboardSnapshot: SessionClipboardSnapshot;
    onClipboard: (
      listener: (snapshot: SessionClipboardSnapshot) => void,
    ) => () => void;
    startClipboard: () => boolean;
    stopClipboard: () => Promise<boolean>;
    readClipboardText: (revision: bigint) => Promise<ClipboardReadResult>;
    writeClipboardText: (text: Buffer) => Promise<ClipboardStatus>;
    readClipboardHtml: (revision: bigint) => Promise<ClipboardHtmlReadResult>;
    writeClipboardHtml: (item: ClipboardHtmlItem) => Promise<ClipboardStatus>;
    readClipboardImage: (revision: bigint) => Promise<ClipboardImageReadResult>;
    writeClipboardImage: (item: ClipboardImageItem) => Promise<ClipboardStatus>;
    sendMicrophone: (bytes: Buffer) => Promise<MicrophoneAdmission>;
    resizeDisplay: (
      request: DisplayResizeRequest,
    ) => Promise<DisplayResizeResult>;
    respondCertificate: (response: CertificateResponse) => Promise<void>;
    captureFrame: (
      sinceRevision: bigint,
      options?: CaptureOptions,
    ) => Promise<CapturedFrame | undefined>;
    supportsCodec: (codec: MediaCodec) => boolean | undefined;
    maxFps: (codec: MediaCodec) => number;
    sendInput: (event: InputEvent) => Promise<void>;
  } {
    const entry = this.entries.get(id);
    if (!entry || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new SessionError('ATTACH_INVALID');
    this.expireTokens(entry);
    const hash = digest(token);
    const claim = entry.tokens.get(hash);
    if (!claim || claim.channel !== channel)
      throw new SessionError('ATTACH_INVALID');
    if (
      this.stopping ||
      terminal(entry.snapshot.state) ||
      entry.snapshot.state === 'closing'
    )
      throw new SessionError('SESSION_NOT_ATTACHABLE');
    if (entry.attachments.has(channel))
      throw new SessionError('ATTACHMENT_CONFLICT');
    entry.tokens.delete(hash);
    const lease = Symbol();
    entry.attachments.set(channel, lease);
    this.cancelIdleTimeout(entry);
    let capturing = false;
    let audioFailed = false;
    let microphoneFailed = false;
    let clipboardFailed = false;
    const requireClipboardLease = () => {
      if (
        channel !== 'control' ||
        entry.attachments.get('control') !== lease ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state === 'closing'
      )
        throw new SessionError('ATTACH_INVALID');
      if (!entry.clipboardOwnership)
        throw new SessionError('CLIPBOARD_NOT_IMPLEMENTED');
    };
    const requireAudioLease = () => {
      if (
        channel !== 'media' ||
        entry.attachments.get(channel) !== lease ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state === 'closing'
      )
        throw new SessionError('ATTACH_INVALID');
    };
    const requireMicrophoneLease = () => {
      requireAudioLease(); // Both input/output metadata use the current media attachment.
      if (!entry.microphoneEnabled || !entry.microphoneOwnership)
        throw new SessionError('MEDIA_NOT_IMPLEMENTED');
    };
    return {
      get clipboardSnapshot() {
        requireClipboardLease();
        return clipboardSnapshot(entry, lease);
      },
      onClipboard: (listener) => {
        requireClipboardLease();
        if (
          typeof listener !== 'function' ||
          clipboardFailed ||
          entry.clipboardListener
        )
          throw new SessionError('CLIPBOARD_FAILED');
        const registration = {
          control: lease,
          sink: (snapshot: SessionClipboardSnapshot) => {
            try {
              listener(snapshot);
            } catch {
              clipboardFailed = true;
              if (entry.clipboardListener === registration)
                delete entry.clipboardListener;
              const grant = entry.clipboardGrant;
              if (grant?.control === lease)
                void this.retireClipboard(entry, grant);
            }
          },
        };
        entry.clipboardListener = registration;
        return () => {
          if (entry.clipboardListener === registration) {
            delete entry.clipboardListener;
            const grant = entry.clipboardGrant;
            if (grant?.control === lease)
              void this.retireClipboard(entry, grant);
          }
        };
      },
      startClipboard: () => {
        requireClipboardLease();
        if (clipboardFailed) throw new SessionError('CLIPBOARD_FAILED');
        if (entry.snapshot.state !== 'connected' || entry.clipboardGrant)
          return false;
        const grant = entry.clipboardOwnership!.acquire(
          () =>
            entry.clipboardGrant?.grant === grant &&
            entry.attachments.get('control') === lease &&
            entry.snapshot.state === 'connected' &&
            !entry.released,
        );
        if (!grant) return false;
        entry.clipboardGrant = { control: lease, grant };
        this.clipboardEvent(entry);
        return entry.clipboardGrant?.grant === grant;
      },
      stopClipboard: () => {
        requireClipboardLease();
        if (entry.clipboardRetirement?.control === lease)
          return entry.clipboardRetirement.promise;
        const grant = entry.clipboardGrant;
        return grant?.control === lease
          ? this.retireClipboard(entry, grant)
          : Promise.resolve(false);
      },
      readClipboardText: async (revision) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease)
          return { status: 'unavailable', text: Buffer.alloc(0) };
        const result = await grant.grant.read(revision);
        if (
          entry.attachments.get('control') !== lease ||
          entry.clipboardGrant !== grant ||
          entry.snapshot.state !== 'connected' ||
          entry.released
        ) {
          result.text.fill(0);
          return { status: 'disconnected', text: Buffer.alloc(0) };
        }
        return result;
      },
      writeClipboardText: async (text) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease) return 'unavailable';
        const result = await grant.grant.write(text);
        return entry.attachments.get('control') === lease &&
          entry.clipboardGrant === grant &&
          entry.snapshot.state === 'connected' &&
          !entry.released
          ? result
          : 'disconnected';
      },
      readClipboardHtml: async (revision) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease)
          return { status: 'unavailable' };
        const result = await grant.grant.readHtml(revision);
        if (
          entry.attachments.get('control') !== lease ||
          entry.clipboardGrant !== grant ||
          entry.snapshot.state !== 'connected' ||
          entry.released
        ) {
          wipeClipboardHtml(result.item);
          return { status: 'disconnected' };
        }
        return result;
      },
      writeClipboardHtml: async (item) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease) return 'unavailable';
        const result = await grant.grant.writeHtml(item);
        return entry.attachments.get('control') === lease &&
          entry.clipboardGrant === grant &&
          entry.snapshot.state === 'connected' &&
          !entry.released
          ? result
          : 'disconnected';
      },
      readClipboardImage: async (revision) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease)
          return { status: 'unavailable' };
        const result = await grant.grant.readImage(revision);
        if (
          entry.attachments.get('control') !== lease ||
          entry.clipboardGrant !== grant ||
          entry.snapshot.state !== 'connected' ||
          entry.released
        ) {
          wipeClipboardImage(result.item);
          return { status: 'disconnected' };
        }
        return result;
      },
      writeClipboardImage: async (item) => {
        requireClipboardLease();
        const grant = entry.clipboardGrant;
        if (clipboardFailed || grant?.control !== lease) return 'unavailable';
        const result = await grant.grant.writeImage(item);
        return entry.attachments.get('control') === lease &&
          entry.clipboardGrant === grant &&
          entry.snapshot.state === 'connected' &&
          !entry.released
          ? result
          : 'disconnected';
      },
      get microphoneCodec() {
        requireMicrophoneLease();
        return entry.microphoneCodec!;
      },
      get microphone() {
        requireMicrophoneLease();
        return entry.microphone && { ...entry.microphone };
      },
      get microphoneSnapshot() {
        requireMicrophoneLease();
        return microphoneSnapshot(entry, lease);
      },
      get microphoneFailed() {
        requireMicrophoneLease();
        return microphoneFailed;
      },
      onMicrophone: (listener) => {
        requireMicrophoneLease();
        if (
          typeof listener !== 'function' ||
          microphoneFailed ||
          entry.microphoneListener
        )
          throw new SessionError('MEDIA_FAILED');
        const registration = {
          lease,
          sink: (snapshot: SessionMicrophoneSnapshot) => {
            try {
              listener(snapshot);
            } catch {
              microphoneFailed = true;
              if (entry.microphoneListener === registration)
                delete entry.microphoneListener;
              const grant = entry.microphoneGrant;
              if (grant?.media === lease)
                void this.retireMicrophone(entry, grant);
            }
          },
        };
        entry.microphoneListener = registration;
        return () => {
          if (entry.microphoneListener === registration) {
            delete entry.microphoneListener;
            const grant = entry.microphoneGrant;
            if (grant?.media === lease)
              void this.retireMicrophone(entry, grant);
          }
        };
      },
      startMicrophone: () => {
        requireMicrophoneLease();
        if (microphoneFailed) throw new SessionError('MEDIA_FAILED');
        if (entry.snapshot.state !== 'connected') return false;
        const control = entry.attachments.get('control');
        if (!control || entry.microphoneGrant) return false;
        const ingress = entry.microphoneOwnership!.acquire(
          () =>
            entry.microphoneGrant?.ingress === ingress &&
            entry.attachments.get('control') === control &&
            entry.attachments.get('media') === lease &&
            !entry.released &&
            entry.snapshot.state === 'connected',
        );
        if (!ingress) return false;
        entry.microphoneGrant = { control, media: lease, ingress };
        this.microphoneEvent(entry);
        return entry.microphoneGrant?.ingress === ingress;
      },
      stopMicrophone: () => {
        requireMicrophoneLease();
        if (entry.microphoneRetirement?.media === lease)
          return entry.microphoneRetirement.promise;
        const grant = entry.microphoneGrant;
        if (!grant || grant.media !== lease) return Promise.resolve(true);
        return this.retireMicrophone(entry, grant);
      },
      sendMicrophone: (bytes) => {
        try {
          requireMicrophoneLease();
          if (microphoneFailed) throw new SessionError('MEDIA_FAILED');
          const grant = entry.microphoneGrant;
          if (
            !grant ||
            grant.media !== lease ||
            entry.attachments.get('control') !== grant.control ||
            entry.snapshot.state !== 'connected'
          )
            throw new SessionError('ATTACH_INVALID');
          return grant.ingress.receive(bytes).then(
            (result) => {
              if (grant.ingress.stats.faults) this.fail(entry, 'WORKER_FAILED');
              return result;
            },
            () => {
              throw new SessionError('MEDIA_FAILED');
            },
          );
        } catch (error) {
          return Promise.reject(publicSessionError(error));
        }
      },
      session: structuredClone(entry.snapshot),
      get display() {
        return entry.display && { ...entry.display };
      },
      get touch() {
        return entry.touch && { ...entry.touch };
      },
      get resizing() {
        return Boolean(entry.resize);
      },
      get audio() {
        requireAudioLease();
        return entry.audio?.snapshot();
      },
      get audioFailed() {
        requireAudioLease();
        return audioFailed;
      },
      onAudio: (listener) => {
        requireAudioLease();
        if (!entry.audio || typeof listener !== 'function')
          throw new SessionError('MEDIA_NOT_IMPLEMENTED');
        if (entry.audioListener || audioFailed)
          throw new SessionError('MEDIA_FAILED');
        const registration = {
          lease,
          sink: (event: SessionAudioEvent) => {
            try {
              listener(event);
            } catch {
              audioFailed = true;
              if (entry.audioListener === registration)
                delete entry.audioListener;
            }
          },
        };
        entry.audioListener = registration;
        return () => {
          if (entry.audioListener === registration) delete entry.audioListener;
        };
      },
      ...(entry.worker.mediaDirtyNotify === true &&
      typeof entry.worker.onMediaDirty === 'function'
        ? {
            onMediaDirty: (listener: (revision: bigint) => void) => {
              requireAudioLease();
              if (typeof listener !== 'function' || entry.mediaDirtyListener)
                throw new SessionError('MEDIA_FAILED');
              const registration = {
                lease,
                sink: (revision: bigint) => {
                  try {
                    listener(revision);
                  } catch {
                    if (entry.mediaDirtyListener === registration)
                      delete entry.mediaDirtyListener;
                  }
                },
              };
              entry.mediaDirtyListener = registration;
              return () => {
                if (entry.mediaDirtyListener === registration)
                  delete entry.mediaDirtyListener;
              };
            },
          }
        : {}),
      resizeDisplay: (request) =>
        this.resizeDisplay(entry, channel, lease, request),
      resetAudio: (expectedEpoch) =>
        this.resetAudio(entry, channel, lease, expectedEpoch),
      ...(entry.cursor
        ? {
            cursor: {
              ...entry.cursor,
              ...(entry.cursor.rgba
                ? { rgba: Buffer.from(entry.cursor.rgba) }
                : {}),
            },
          }
        : {}),
      ...(entry.certificate
        ? { certificate: structuredClone(entry.certificate) }
        : {}),
      sendInput: (event) => {
        if (
          channel !== 'control' ||
          entry.attachments.get(channel) !== lease ||
          entry.released
        )
          return Promise.reject(new SessionError('ATTACH_INVALID'));
        if (!entry.worker.sendInput)
          return Promise.reject(new SessionError('INPUT_NOT_IMPLEMENTED'));
        if (entry.snapshot.state !== 'connected')
          return Promise.reject(new SessionError('INPUT_NOT_CONNECTED'));
        if (entry.resize && event.type !== 'reset')
          return Promise.reject(new SessionError('INPUT_DISPLAY_TRANSITION'));
        if (event.type === 'text' && !validInputText(event.text))
          return Promise.reject(new SessionError('INPUT_INVALID'));
        if (event.type === 'touch') {
          try {
            this.checkTouch(entry, event);
          } catch (error) {
            return Promise.reject(error);
          }
        }
        if (entry.inputPending >= 64)
          return Promise.reject(new SessionError('INPUT_QUEUE_FULL'));
        // Queued commands lose authority immediately when this lease is released.
        return this.queueInput(
          entry,
          structuredClone(event),
          () => entry.attachments.get(channel) === lease,
        );
      },
      supportsCodec: (codec) => {
        if (
          channel !== 'media' ||
          entry.attachments.get(channel) !== lease ||
          entry.released
        )
          throw new SessionError('ATTACH_INVALID');
        if (!entry.worker.captureFrame) return false;
        return entry.worker.supportsCodec
          ? entry.worker.supportsCodec(codec)
          : codec === 'jpeg';
      },
      maxFps: (codec) => {
        if (
          channel !== 'media' ||
          entry.attachments.get(channel) !== lease ||
          entry.released
        )
          throw new SessionError('ATTACH_INVALID');
        return codec === 'h264'
          ? entry.videoQuality.h264Fps
          : entry.videoQuality.jpegFps;
      },
      captureFrame: async (sinceRevision, options) => {
        if (
          channel !== 'media' ||
          entry.attachments.get(channel) !== lease ||
          entry.released
        )
          throw new SessionError('ATTACH_INVALID');
        if (!entry.worker.captureFrame)
          throw new SessionError('MEDIA_NOT_IMPLEMENTED');
        if (entry.snapshot.state !== 'connected') return undefined;
        if (capturing) throw new SessionError('MEDIA_FAILED');
        capturing = true;
        try {
          const frame = await entry.worker.captureFrame(sinceRevision, options);
          if (entry.attachments.get(channel) !== lease || entry.released)
            throw new SessionError('ATTACH_INVALID');
          if (
            frame &&
            entry.display &&
            (frame.revision < entry.display.framebufferRevision ||
              frame.width !== entry.display.width ||
              frame.height !== entry.display.height)
          )
            return undefined;
          return frame;
        } finally {
          capturing = false;
        }
      },
      respondCertificate: async (response) => {
        const prompt = entry.certificate;
        if (
          channel !== 'control' ||
          entry.attachments.get(channel) !== lease ||
          entry.snapshot.state !== 'awaiting-user' ||
          !prompt ||
          !entry.worker.decideCertificate ||
          !response ||
          typeof response.accept !== 'boolean' ||
          (response.remember !== undefined &&
            typeof response.remember !== 'boolean') ||
          response.challenge !== prompt.challenge ||
          response.fingerprint !== prompt.fingerprint ||
          entry.certificateBusy
        )
          throw new SessionError('CERTIFICATE_PROMPT_STALE');
        if (response.remember === true) {
          if (
            response.accept !== true ||
            !this.certificateTrust ||
            !entry.trustKey ||
            entry.worker.certificateValidity !== true ||
            prompt.hostnameMismatch
          )
            throw new SessionError('CERTIFICATE_TRUST_REFUSED');
          entry.certificateBusy = true;
          try {
            await this.certificateTrust.remember(
              entry.trustKey,
              prompt.fingerprint,
            );
          } catch {
            throw new SessionError('CERTIFICATE_TRUST_FAILED');
          } finally {
            entry.certificateBusy = false;
          }
          if (
            entry.released ||
            terminal(entry.snapshot.state) ||
            entry.certificate !== prompt
          )
            throw new SessionError('CERTIFICATE_PROMPT_STALE');
        }
        delete entry.certificate; // Consume before awaiting backend delivery.
        try {
          await entry.worker.decideCertificate(prompt, response.accept);
        } catch {
          throw new SessionError('CERTIFICATE_PROMPT_STALE');
        }
      },
      release: () => {
        if (entry.attachments.get(channel) === lease) {
          entry.attachments.delete(channel);
          this.scheduleIdleTimeout(entry);
          if (channel === 'control') {
            if (entry.clipboardListener?.control === lease)
              delete entry.clipboardListener;
            const clipboard = entry.clipboardGrant;
            if (clipboard?.control === lease)
              void this.retireClipboard(entry, clipboard);
          }
          if (channel === 'media' && entry.microphoneListener?.lease === lease)
            delete entry.microphoneListener;
          const grant = entry.microphoneGrant;
          if (
            grant &&
            ((channel === 'control' && grant.control === lease) ||
              (channel === 'media' && grant.media === lease))
          ) {
            void this.retireMicrophone(entry, grant);
          }
          if (channel === 'media' && entry.audioListener?.lease === lease)
            delete entry.audioListener;
          if (channel === 'media' && entry.mediaDirtyListener?.lease === lease)
            delete entry.mediaDirtyListener;
          if (
            channel === 'control' &&
            entry.worker.sendInput &&
            entry.snapshot.state === 'connected'
          )
            void this.queueInput(entry, { type: 'reset' }).catch(() => {});
        }
      },
    };
  }
  private retireClipboard(
    entry: Entry,
    grant: NonNullable<Entry['clipboardGrant']>,
  ): Promise<boolean> {
    if (entry.clipboardGrant === grant) delete entry.clipboardGrant;
    const reservation = {
      control: grant.control,
      promise: entry.clipboardOwnership!.release(grant.grant),
    };
    entry.clipboardRetirement = reservation;
    this.clipboardEvent(entry);
    void reservation.promise.then(() => {
      if (entry.clipboardRetirement === reservation)
        delete entry.clipboardRetirement;
      this.clipboardEvent(entry);
    });
    return reservation.promise;
  }
  private clipboardEvent(entry: Entry): void {
    const listener = entry.clipboardListener;
    if (
      listener &&
      entry.attachments.get('control') === listener.control &&
      !entry.released &&
      !terminal(entry.snapshot.state) &&
      entry.snapshot.state !== 'closing'
    )
      listener.sink(clipboardSnapshot(entry, listener.control));
  }
  private retireMicrophone(
    entry: Entry,
    grant: NonNullable<Entry['microphoneGrant']>,
  ): Promise<boolean> {
    if (entry.microphoneGrant === grant) delete entry.microphoneGrant;
    const reservation = {
      media: grant.media,
      promise: entry.microphoneOwnership!.release(grant.ingress),
    };
    entry.microphoneRetirement = reservation;
    this.microphoneEvent(entry);
    void reservation.promise.then(() => {
      if (entry.microphoneRetirement === reservation)
        delete entry.microphoneRetirement;
      this.microphoneEvent(entry);
    });
    return reservation.promise;
  }
  private microphoneEvent(entry: Entry): void {
    const subscriber = entry.microphoneListener;
    if (
      !subscriber ||
      entry.attachments.get('media') !== subscriber.lease ||
      entry.released
    )
      return;
    const snapshot = microphoneSnapshot(entry, subscriber.lease);
    if (snapshot.state) Object.freeze(snapshot.state);
    subscriber.sink(Object.freeze(snapshot));
  }
  private displayEvent(
    entry: Entry,
    type: 'display.info' | 'display.resize' = 'display.info',
  ): void {
    if (
      !entry.display ||
      entry.snapshot.state !== 'connected' ||
      entry.released
    )
      return;
    this.emit('event', {
      type,
      session: structuredClone(entry.snapshot),
      display: { ...entry.display },
      resizing: Boolean(entry.resize),
    });
  }
  private async resetAudio(
    entry: Entry,
    channel: SessionChannel,
    lease: symbol,
    expectedEpoch: bigint,
  ): Promise<AudioResetResult> {
    const authorized = () => {
      if (
        channel !== 'media' ||
        entry.attachments.get(channel) !== lease ||
        entry.released ||
        terminal(entry.snapshot.state) ||
        entry.snapshot.state === 'closing'
      )
        throw new SessionError('ATTACH_INVALID');
    };
    authorized();
    try {
      encodeAudioReset(expectedEpoch);
    } catch {
      throw new SessionError('MEDIA_FAILED');
    }
    if (!entry.audio || !entry.worker.resetAudio)
      throw new SessionError('MEDIA_NOT_IMPLEMENTED');
    if (entry.snapshot.state !== 'connected') return 'unavailable';
    const state = entry.audio.current;
    if (!state?.enabled) return 'unavailable';
    if (expectedEpoch !== state.epoch) return 'stale';
    if (state.availability !== 'ready') return 'unavailable';
    if (entry.audioReset) return 'busy';
    const reservation = Symbol();
    entry.audioReset = reservation;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        (async () => {
          authorized();
          const result = await entry.worker.resetAudio!(expectedEpoch);
          authorized();
          if (!['scheduled', 'stale', 'unavailable', 'busy'].includes(result)) {
            this.fail(entry, 'WORKER_INVALID_STATE');
            throw new SessionError('MEDIA_FAILED');
          }
          return result;
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // Unknown completion cannot leave a live backend able to reset a new lease.
            this.fail(entry, 'WORKER_FAILED');
            reject(new SessionError('MEDIA_FAILED'));
          }, 3000);
        }),
      ]);
    } catch (error) {
      if (error instanceof SessionError) throw error;
      this.fail(entry, 'WORKER_FAILED');
      throw new SessionError('MEDIA_FAILED');
    } finally {
      clearTimeout(timer);
      if (entry.audioReset === reservation) delete entry.audioReset;
    }
  }
  private async resizeDisplay(
    entry: Entry,
    channel: SessionChannel,
    lease: symbol,
    request: DisplayResizeRequest,
  ): Promise<DisplayResizeResult> {
    const authorized = () => {
      if (
        channel !== 'control' ||
        entry.attachments.get(channel) !== lease ||
        entry.released
      )
        throw new SessionError('ATTACH_INVALID');
      if (entry.snapshot.state !== 'connected')
        throw new SessionError('DISPLAY_NOT_CONNECTED');
    };
    authorized();
    const { width, height, deviceScale } = request;
    if (
      Object.keys(request).some(
        (key) => !['width', 'height', 'deviceScale'].includes(key),
      ) ||
      !Number.isInteger(width) ||
      width < 200 ||
      width > 3840 ||
      width % 2 !== 0 ||
      !Number.isInteger(height) ||
      height < 200 ||
      height > 2160 ||
      height % 2 !== 0 ||
      deviceScale !== 1
    )
      throw new SessionError('DISPLAY_INVALID_REQUEST');
    if (!entry.worker.resizeDisplay)
      throw new SessionError('DISPLAY_NOT_IMPLEMENTED');
    if (!entry.dynamicResolution || !entry.display?.negotiated)
      return 'unavailable';
    if (entry.resize) return 'busy';
    const reservation = Symbol();
    const generation = entry.display.generation;
    const epoch = entry.workerEpoch;
    entry.resize = reservation;
    this.displayEvent(entry);
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        (async () => {
          await entry.inputTail;
          authorized();
          if (entry.worker.sendInput)
            await this.queueInput(
              entry,
              { type: 'reset' },
              () => entry.attachments.get(channel) === lease,
            );
          authorized();
          const worker = entry.worker;
          const result = await worker.resizeDisplay!(width, height);
          authorized();
          if (
            ![
              'applied',
              'unchanged',
              'unavailable',
              'invalid',
              'busy',
              'send-failed',
              'timeout',
              'disconnected',
            ].includes(result) ||
            ((result === 'applied' || result === 'unchanged') &&
              (!entry.display ||
                entry.display.width !== width ||
                entry.display.height !== height ||
                (result === 'applied' &&
                  entry.display.generation <= generation)))
          ) {
            this.fail(entry, 'WORKER_INVALID_STATE');
            throw new SessionError('DISPLAY_FAILED');
          }
          return result;
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            if (
              entry.workerEpoch === epoch &&
              !entry.released &&
              !terminal(entry.snapshot.state) &&
              entry.snapshot.state !== 'closing'
            )
              this.fail(entry, 'WORKER_FAILED');
            reject(new SessionError('DISPLAY_FAILED'));
          }, 7000);
        }),
      ]);
    } catch (error) {
      if (error instanceof SessionError) throw error;
      throw new SessionError('DISPLAY_FAILED');
    } finally {
      clearTimeout(timer);
      if (entry.resize === reservation) delete entry.resize;
      this.displayEvent(entry);
    }
  }
  private checkTouch(
    entry: Entry,
    event: Extract<InputEvent, { type: 'touch' }>,
  ): void {
    const { action, contactId, x, y, generation } = event;
    if (
      Object.keys(event).length !== 6 ||
      !validTouchInput({ action, contactId, x, y }) ||
      typeof generation !== 'bigint' ||
      generation < 1n ||
      generation > 0xffffffffffffffffn
    )
      throw new SessionError('INPUT_INVALID');
    if (
      !entry.touchEnabled ||
      !entry.touch?.enabled ||
      entry.touch.availability !== 'ready'
    )
      throw new SessionError('INPUT_TOUCH_UNAVAILABLE');
    const state = entry.touch;
    if (
      entry.resize ||
      generation !== state.generation ||
      (entry.display &&
        (entry.display.generation !== generation ||
          entry.display.width !== state.width ||
          entry.display.height !== state.height))
    )
      throw new SessionError('INPUT_DISPLAY_TRANSITION');
  }
  private queueInput(
    entry: Entry,
    event: InputEvent,
    authorized = () => true,
  ): Promise<void> {
    if (entry.inputPending >= 65) {
      this.fail(entry, 'INPUT_QUEUE_FULL');
      return Promise.reject(new SessionError('INPUT_QUEUE_FULL'));
    }
    entry.inputPending++;
    let deliveryEpoch: number | undefined;
    const delivery = entry.inputTail.then(async () => {
      if (entry.released || entry.snapshot.state !== 'connected') {
        if (event.type === 'text' || event.type === 'touch')
          throw new SessionError('INPUT_NOT_CONNECTED');
        return;
      }
      if (!authorized()) throw new SessionError('ATTACH_INVALID');
      if (event.type === 'touch') this.checkTouch(entry, event);
      deliveryEpoch = entry.workerEpoch;
      await entry.worker.sendInput!(event);
    });
    entry.inputTail = delivery
      .catch((error: unknown) => {
        if (deliveryEpoch !== undefined && deliveryEpoch !== entry.workerEpoch)
          return;
        if (
          error instanceof SessionError &&
          error.code === 'INPUT_FAILED' &&
          entry.reconnect &&
          !entry.reconnect.cancelled &&
          !entry.released &&
          !terminal(entry.snapshot.state) &&
          entry.snapshot.state !== 'closing'
        ) {
          if (entry.snapshot.state === 'connected')
            this.handleWorkerFailure(entry, 'WORKER_FAILED');
          return;
        }
        if (
          !(
            event.type === 'touch' &&
            error instanceof SessionError &&
            error.code === 'INPUT_QUEUE_FULL'
          ) &&
          !(
            error instanceof SessionError &&
            [
              'ATTACH_INVALID',
              'INPUT_DISPLAY_TRANSITION',
              'INPUT_NOT_CONNECTED',
              'INPUT_NOT_IMPLEMENTED',
              'INPUT_TOUCH_UNAVAILABLE',
              'INPUT_TOUCH_INVALID_TRANSITION',
            ].includes(error.code)
          )
        )
          this.fail(entry, 'INPUT_FAILED');
      })
      .finally(() => {
        entry.inputPending--;
      });
    return delivery;
  }
  private expireTokens(entry: Entry): void {
    for (const [hash, token] of entry.tokens)
      if (token.expiresAt <= this.options.now()) entry.tokens.delete(hash);
  }
  private prune(): void {
    const now = this.options.now();
    const retained: Entry[] = [];
    for (const entry of this.entries.values()) {
      this.expireTokens(entry);
      if (entry.released) {
        if (entry.snapshot.updatedAt + this.options.retentionMs <= now)
          this.entries.delete(entry.snapshot.sessionId);
        else retained.push(entry);
      }
    }
    while (retained.length > this.options.maxRetained)
      this.entries.delete(retained.shift()!.snapshot.sessionId);
    for (const [key, rate] of this.rates)
      if (rate.until <= now) this.rates.delete(key);
  }
  statistics(): {
    active: number;
    retained: number;
    tokens: number;
    attachments: number;
    rateKeys: number;
    states: Partial<Record<SessionState, number>>;
  } {
    this.prune();
    const result = {
      active: 0,
      retained: 0,
      tokens: 0,
      attachments: 0,
      rateKeys: this.rates.size,
      states: {} as Partial<Record<SessionState, number>>,
    };
    for (const entry of this.entries.values()) {
      if (entry.released) result.retained++;
      else result.active++;
      result.tokens += entry.tokens.size;
      result.attachments += entry.attachments.size;
      result.states[entry.snapshot.state] =
        (result.states[entry.snapshot.state] ?? 0) + 1;
    }
    return result;
  }
  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.stopping = true;
    clearInterval(this.sweep);
    this.shutdownPromise = (async () => {
      await Promise.all(
        [...this.entries.values()].map(async (entry) => {
          if (
            !terminal(entry.snapshot.state) &&
            entry.snapshot.state !== 'closing'
          )
            this.transition(entry, 'closing');
          await this.cleanup(entry);
        }),
      );
      this.entries.clear();
      this.rates.clear();
      this.spoolClients?.dispose();
      this.hostPrinterClients?.dispose();
      this.removeAllListeners();
    })();
    return this.shutdownPromise;
  }
}
