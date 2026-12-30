import { EventEmitter } from 'node:events';
import { validRdpProxyHost } from '@freerdp-bridge/protocol';
import { hostDriveDescriptors } from '@freerdp-bridge/protocol';
import { selectManagedDrives } from './drive-selection.js';
import { hostPortsSelection } from './host-ports.js';
import type { CursorState } from '@freerdp-bridge/protocol';
import type { PortActivity } from '@freerdp-bridge/protocol';
import {
  WorkerProcess,
  WorkerError,
  type WorkerOptions,
  type ClipboardReadResult,
  type ClipboardHtmlReadResult,
  type ClipboardImageReadResult,
  type NativeFileCommand,
  type FreeRdpLogEntry,
} from './index.js';
import {
  SessionError,
  type SessionErrorCode,
  type SessionWorker,
  type SessionWorkerLimits,
  type NativePrintJob,
  type HostPrinterCacheBinding,
} from './session-manager.js';
import {
  resolveGatewayRoute,
  resolveRestrictedAdminCredential,
  resolveSshJumpRoute,
  validateSessionConfig,
  type SessionConfigPolicy,
  type SessionCreate,
} from '@freerdp-bridge/config';
import type { SessionAudioEvent } from './session-audio.js';
import {
  resolveManagedFilesPolicy,
  type ManagedFilesPolicy,
} from './managed-files.js';
import type { FileRecord } from '@freerdp-bridge/protocol';
import type { BoundPrinterCacheSession } from './printer-cache-io.js';
import type { HostPrinterResourceDiagnostics } from './host-printers.js';
import {
  CLIPBOARD_MAX_TEXT_BYTES,
  CLIPBOARD_METADATA_BYTES,
  CLIPBOARD_HTML_ITEM_METADATA_BYTES,
  CLIPBOARD_IMAGE_ITEM_METADATA_BYTES,
  HEADER_BYTES,
} from '@freerdp-bridge/protocol';
import type {
  CertificatePrompt,
  NativeConnectionState,
  VerifiedRdpPeer,
  SessionState,
  CapturedFrame,
  CaptureOptions,
  MediaCodec,
  InputEvent,
  PipelineStats,
  DisplayState,
  DisplayResizeResult,
  TouchState,
  AudioResetResult,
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

/** Host printer/port selections belong to private IPC paths, never RDP config. */
function workerConnectionConfig(
  config: SessionCreate,
  hostPrinterCacheBound: boolean,
  hostPortsBound: boolean,
): SessionCreate {
  const redirection = config.redirection;
  const stripPrinters =
    hostPrinterCacheBound && redirection?.printers !== undefined;
  const stripPorts =
    hostPortsBound &&
    (redirection?.serial !== undefined || redirection?.parallel !== undefined);
  if (!stripPrinters && !stripPorts) return config;
  const { printers, serial, parallel, ...kept } = redirection ?? {};
  const next = {
    ...kept,
    ...(stripPrinters || printers === undefined ? {} : { printers }),
    ...(stripPorts || serial === undefined ? {} : { serial }),
    ...(stripPorts || parallel === undefined ? {} : { parallel }),
  };
  const workerConfig: SessionCreate = { ...config };
  if (Object.keys(next).length) workerConfig.redirection = next;
  else delete workerConfig.redirection;
  return workerConfig;
}

/** Map the small, documented FreeRDP ERRINFO subset to stable public failures. */
export function classifyNativeConnectionFailure(
  event: NativeConnectionState,
): SessionErrorCode | undefined {
  if (event.error === 'NONE') return undefined;
  if (event.error === 'RDP_CONNECT_FAILED') {
    switch (event.nativeError) {
      // MAKE_FREERDP_ERROR(CONNECT, code): CONNECT class is 2 in pinned 3.32.1.
      case 0x0002000a: // ERRCONNECT_INSUFFICIENT_PRIVILEGES
      case 0x0002000e: // ERRCONNECT_PASSWORD_EXPIRED
      case 0x0002000f: // ERRCONNECT_PASSWORD_CERTAINLY_EXPIRED
      case 0x00020010: // ERRCONNECT_CLIENT_REVOKED
      case 0x00020012: // ERRCONNECT_ACCOUNT_DISABLED
      case 0x00020013: // ERRCONNECT_PASSWORD_MUST_CHANGE
      case 0x00020014: // ERRCONNECT_LOGON_FAILURE
      case 0x00020015: // ERRCONNECT_WRONG_PASSWORD
      case 0x00020016: // ERRCONNECT_ACCESS_DENIED
      case 0x00020017: // ERRCONNECT_ACCOUNT_RESTRICTION
      case 0x00020018: // ERRCONNECT_ACCOUNT_LOCKED_OUT
      case 0x00020019: // ERRCONNECT_ACCOUNT_EXPIRED
      case 0x0002001a: // ERRCONNECT_LOGON_TYPE_NOT_GRANTED
      case 0x0002001b: // ERRCONNECT_NO_OR_MISSING_CREDENTIALS
        return 'RDP_AUTHENTICATION_FAILED';
      case 0x0002001e: // ERRCONNECT_HYBRID_REQUIRED_BY_SERVER
        return 'RDP_SECURITY_MODE_REQUIRED';
      default:
        return event.error;
    }
  }
  if (event.error !== 'RDP_DISCONNECTED') return event.error;
  if (event.nativeError === 0x00010409) {
    // ERRINFO_CB_CONNECTION_CANCELLED
    return 'RDP_CONNECT_CANCELLED';
  }
  switch (event.nativeError) {
    // MAKE_FREERDP_ERROR(ERRINFO, code): ERRINFO class is 1 in pinned 3.32.1.
    case 0x00010001: // ERRINFO_RPC_INITIATED_DISCONNECT
    case 0x0001000b: // ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER
      return 'RDP_SERVER_DISCONNECT';
    case 0x00010007: // ERRINFO_SERVER_DENIED_CONNECTION
    case 0x00010009: // ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES
    case 0x00010400: // ERRINFO_CB_DESTINATION_NOT_FOUND
      return 'RDP_SERVER_REJECTED';
    case 0x0001000a: // ERRINFO_SERVER_FRESH_CREDENTIALS_REQUIRED
      return 'RDP_AUTHENTICATION_FAILED';
    case 0x00010005: // ERRINFO_DISCONNECTED_BY_OTHER_CONNECTION
      return 'RDP_SESSION_REPLACED';
    case 0x00010006: // ERRINFO_OUT_OF_MEMORY
    case 0x0001000f: // ERRINFO_CLOSE_STACK_ON_DRIVER_NOT_READY
    case 0x00010010: // ERRINFO_SERVER_DWM_CRASH
    case 0x00010011: // ERRINFO_CLOSE_STACK_ON_DRIVER_FAILURE
    case 0x00010012: // ERRINFO_CLOSE_STACK_ON_DRIVER_IFACE_FAILURE
    case 0x00010017: // ERRINFO_SERVER_WINLOGON_CRASH
    case 0x00010018: // ERRINFO_SERVER_CSRSS_CRASH
    case 0x00010402: // ERRINFO_CB_LOADING_DESTINATION
    case 0x00010404: // ERRINFO_CB_REDIRECTING_TO_DESTINATION
    case 0x00010405: // ERRINFO_CB_SESSION_ONLINE_VM_WAKE
    case 0x00010406: // ERRINFO_CB_SESSION_ONLINE_VM_BOOT
    case 0x00010407: // ERRINFO_CB_SESSION_ONLINE_VM_NO_DNS
    case 0x00010408: // ERRINFO_CB_DESTINATION_POOL_NOT_FREE
    case 0x00010412: // ERRINFO_CB_SESSION_ONLINE_VM_SESSMON_FAILED
      return 'RDP_SERVER_FAILURE';
    case 0x00010410: // ERRINFO_CB_CONNECTION_ERROR_INVALID_SETTINGS
      return 'RDP_SERVER_REJECTED';
    case 0x00010100: // ERRINFO_LICENSE_INTERNAL
    case 0x00010101: // ERRINFO_LICENSE_NO_LICENSE_SERVER
    case 0x00010102: // ERRINFO_LICENSE_NO_LICENSE
    case 0x00010103: // ERRINFO_LICENSE_BAD_CLIENT_MSG
    case 0x00010104: // ERRINFO_LICENSE_HWID_DOESNT_MATCH_LICENSE
    case 0x00010105: // ERRINFO_LICENSE_BAD_CLIENT_LICENSE
    case 0x00010106: // ERRINFO_LICENSE_CANT_FINISH_PROTOCOL
    case 0x00010107: // ERRINFO_LICENSE_CLIENT_ENDED_PROTOCOL
    case 0x00010108: // ERRINFO_LICENSE_BAD_CLIENT_ENCRYPTION
    case 0x00010109: // ERRINFO_LICENSE_CANT_UPGRADE_LICENSE
    case 0x0001010a: // ERRINFO_LICENSE_NO_REMOTE_CONNECTIONS
      return 'RDP_LICENSE_FAILURE';
    case 0x00010003: // ERRINFO_IDLE_TIMEOUT
    case 0x00010004: // ERRINFO_LOGON_TIMEOUT
    case 0x00010411: // ERRINFO_CB_SESSION_ONLINE_VM_BOOT_TIMEOUT
      return 'RDP_SERVER_TIMEOUT';
    case 0x00010002: // ERRINFO_RPC_INITIATED_LOGOFF
    case 0x0001000c: // ERRINFO_LOGOFF_BY_USER
      return 'RDP_SERVER_LOGOFF';
    default:
      return event.error;
  }
}

/** Explicit experimental native backend; full usable-desktop capability remains separately gated. */
export class NativeSessionWorker implements SessionWorker {
  private readonly worker: WorkerProcess;
  private readonly clipboardMaximum: number | undefined;
  private readonly clipboardHtml: boolean;
  private readonly clipboardImage: boolean;
  private readonly filesPolicy: ManagedFilesPolicy | undefined;
  private readonly events = new EventEmitter();
  private startup: Promise<void> | undefined;
  private closing = false;
  private hostPrinterBinding: HostPrinterCacheBinding | undefined;
  private hostPortsBinding:
    | {
        serial: readonly import('./host-ports.js').SelectedHostSerial[];
        parallel: readonly import('./host-ports.js').SelectedHostParallel[];
        activity?: (summary: {
          serial: PortActivity;
          parallel: PortActivity;
        }) => void;
      }
    | undefined;
  private hostDrivesBinding:
    | {
        drives: readonly import('@freerdp-bridge/protocol').HostDriveDescriptor[];
      }
    | undefined;
  private hostPrinterCacheSession: BoundPrinterCacheSession | undefined;
  private hostPrinterPeerListener:
    | ((peer: VerifiedRdpPeer) => void)
    | undefined;
  /** Host-side child identity for lifecycle/resource probes; not a liveness guarantee. */
  get pid(): number | undefined {
    return this.worker.pid;
  }
  get certificateValidity(): boolean {
    return this.worker.build?.capabilities.certificateValidity === true;
  }
  get mediaDirtyNotify(): boolean {
    return this.worker.build?.capabilities.mediaDirtyNotify === true;
  }
  constructor(
    options: WorkerOptions,
    limits: Readonly<SessionWorkerLimits> = {},
  ) {
    const maximum = limits.clipboardItemBytes;
    this.filesPolicy =
      limits.files === undefined
        ? undefined
        : resolveManagedFilesPolicy(limits.files);
    if (
      (limits.clipboardHtml !== undefined && limits.clipboardHtml !== true) ||
      (limits.clipboardHtml === true && maximum === undefined) ||
      (limits.clipboardImage !== undefined && limits.clipboardImage !== true) ||
      (limits.clipboardImage === true && maximum === undefined) ||
      (maximum !== undefined &&
        (!Number.isInteger(maximum) ||
          maximum < 1 ||
          maximum > CLIPBOARD_MAX_TEXT_BYTES))
    )
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    const clipboardRequired =
      maximum === undefined
        ? undefined
        : 65536 +
          HEADER_BYTES +
          CLIPBOARD_METADATA_BYTES +
          Math.min(
            CLIPBOARD_MAX_TEXT_BYTES,
            maximum +
              Math.max(
                limits.clipboardHtml ? CLIPBOARD_HTML_ITEM_METADATA_BYTES : 0,
                limits.clipboardImage ? CLIPBOARD_IMAGE_ITEM_METADATA_BYTES : 0,
              ),
          );
    const required = this.filesPolicy
      ? Math.max(131072, clipboardRequired ?? 0)
      : clipboardRequired;
    if (
      required !== undefined &&
      options.maxWriteBytes !== undefined &&
      options.maxWriteBytes < required
    )
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    this.clipboardMaximum = maximum;
    this.clipboardHtml = limits.clipboardHtml === true;
    this.clipboardImage = limits.clipboardImage === true;
    this.worker = this.createWorkerProcess({
      ...options,
      ...(required === undefined
        ? {}
        : { maxWriteBytes: options.maxWriteBytes ?? required }),
    });
    this.worker.on('rdp-state', (event: NativeConnectionState) => {
      if (this.closing) return;
      const failure = classifyNativeConnectionFailure(event);
      if (failure) this.events.emit('failure', failure);
      else this.events.emit('state', event.state);
    });
    this.worker.on('certificate', (prompt: CertificatePrompt) => {
      if (!this.closing) this.events.emit('certificate', prompt);
    });
    this.worker.on('cursor', (cursor: CursorState) => {
      if (!this.closing) this.events.emit('cursor', cursor);
    });
    this.worker.on('media-dirty', (revision: bigint) => {
      if (!this.closing) this.events.emit('media-dirty', revision);
    });
    this.worker.on('display', (display: DisplayState) => {
      if (!this.closing) this.events.emit('display', display);
    });
    this.worker.on('touch', (touch: TouchState) => {
      if (!this.closing) this.events.emit('touch', touch);
    });
    this.worker.on('audio', (event: SessionAudioEvent) => {
      if (!this.closing) this.events.emit('audio', event);
    });
    this.worker.on('microphone', (state: MicrophoneState) => {
      if (!this.closing) this.events.emit('microphone', state);
    });
    this.worker.on('clipboard', (state: ClipboardState) => {
      if (!this.closing) this.events.emit('clipboard', state);
    });
    this.worker.on('printer-job-ready', (job: NativePrintJob) => {
      if (!this.closing && this.hostPrinterBinding?.spool)
        this.events.emit('printer-job-ready', job);
    });
    this.worker.on(
      'host-printer-resources',
      (value: HostPrinterResourceDiagnostics) => {
        if (!this.closing) this.events.emit('host-printer-resources', value);
      },
    );
    this.worker.on('free-rdp-log', (entry: FreeRdpLogEntry) => {
      if (this.closing) return;
      try {
        this.events.emit('free-rdp-log', entry);
      } catch {
        /* A host log sink failure never changes session state. */
      }
    });
    this.worker.on('failure', (error: unknown) => {
      const code =
        error instanceof WorkerError &&
        (error.code === 'WORKER_MEMORY_LIMIT' ||
          error.code === 'WORKER_CPU_LIMIT' ||
          error.code === 'WORKER_RESOURCE_UNAVAILABLE')
          ? error.code
          : 'WORKER_FAILED';
      if (!this.closing) this.events.emit('failure', code);
    });
  }
  /** Trusted host process seam; the default keeps the existing private lifecycle. */
  protected createWorkerProcess(options: WorkerOptions): WorkerProcess {
    return new WorkerProcess(options);
  }
  bindHostPrinterCache(binding: HostPrinterCacheBinding): void {
    if (
      this.startup ||
      this.closing ||
      this.hostPrinterBinding ||
      !binding ||
      typeof binding.attach !== 'function'
    )
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    this.hostPrinterBinding = binding;
    const listener = () => {
      if (this.closing) return;
      try {
        if (this.hostPrinterCacheSession)
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        const session = binding.attach(this.worker);
        this.hostPrinterCacheSession = session;
        void session.ready.catch(() => this.worker.terminate());
      } catch {
        this.worker.terminate();
      }
    };
    this.hostPrinterPeerListener = listener;
    this.worker.on('verified-peer', listener);
  }
  bindHostPorts(binding: {
    serial: readonly import('./host-ports.js').SelectedHostSerial[];
    parallel: readonly import('./host-ports.js').SelectedHostParallel[];
    activity?: (summary: {
      serial: PortActivity;
      parallel: PortActivity;
    }) => void;
  }): void {
    if (
      this.startup ||
      this.closing ||
      this.hostPortsBinding ||
      !binding ||
      !Object.isFrozen(binding) ||
      !Array.isArray(binding.serial) ||
      !Array.isArray(binding.parallel) ||
      (!binding.serial.length && !binding.parallel.length)
    )
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    this.hostPortsBinding = binding;
    if (binding.activity)
      this.worker.once('host-port-activity', binding.activity);
  }
  bindHostDrives(binding: {
    drives: readonly import('@freerdp-bridge/protocol').HostDriveDescriptor[];
  }): void {
    if (
      this.startup ||
      this.closing ||
      this.hostDrivesBinding ||
      !binding ||
      !Object.isFrozen(binding) ||
      !Array.isArray(binding.drives) ||
      !binding.drives.length ||
      !Object.isFrozen(binding.drives)
    )
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    try {
      const drives = hostDriveDescriptors(binding.drives);
      Object.freeze(drives);
      this.hostDrivesBinding = Object.freeze({ drives });
    } catch {
      throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
    }
  }
  start(
    config: SessionCreate,
    signal: AbortSignal,
    policy?: SessionConfigPolicy,
  ): Promise<void> {
    if (this.startup || this.closing)
      return Promise.reject(new SessionError('WORKER_START_FAILED'));
    this.startup = this.startInternal(config, signal, policy);
    return this.startup;
  }
  private async startInternal(
    config: SessionCreate,
    signal: AbortSignal,
    policy?: SessionConfigPolicy,
  ): Promise<void> {
    const abort = () => this.worker.terminate();
    try {
      if (signal.aborted) throw new SessionError('WORKER_START_FAILED');
      let gatewayRoute;
      try {
        gatewayRoute = resolveGatewayRoute(config);
      } catch {
        throw new SessionError('INVALID_SESSION_CONFIG');
      }
      let restrictedAdmin;
      try {
        restrictedAdmin = resolveRestrictedAdminCredential(config);
        if (restrictedAdmin) validateSessionConfig(config, policy);
      } catch {
        throw new SessionError('INVALID_SESSION_CONFIG');
      }
      let sshRoute;
      try {
        sshRoute = resolveSshJumpRoute(config, policy);
      } catch {
        throw new SessionError('INVALID_SESSION_CONFIG');
      }
      if (
        sshRoute &&
        (this.hostPrinterBinding ||
          this.hostPortsBinding ||
          this.hostDrivesBinding)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      // Preserve the explicit unsupported-route refusal before starting the
      // child or initializing any session resources. Never route directly.
      if (
        (Object.hasOwn(config, 'proxy') &&
          (!config.proxy || this.hostPrinterBinding)) ||
        (gatewayRoute && this.hostPrinterBinding)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        config.proxy &&
        (!validRdpProxyHost(config.proxy.host) ||
          !validRdpProxyHost(config.target.host))
      )
        throw new SessionError('INVALID_SESSION_CONFIG');
      const clipboard = config.clipboard;
      const connectionConfig = workerConnectionConfig(
        config,
        this.hostPrinterBinding !== undefined,
        this.hostPortsBinding !== undefined,
      );
      const selectedClipboard = clipboard && clipboard.mode !== 'off';
      if (
        selectedClipboard &&
        (!clipboard.mode ||
          clipboard.text === false ||
          Boolean(clipboard.images) !== this.clipboardImage ||
          clipboard.files ||
          Boolean(clipboard.html) !== this.clipboardHtml ||
          this.clipboardMaximum !== (clipboard.maxItemBytes ?? 1048576))
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        config.media?.microphone &&
        !['off', 'pcm', 'opus'].includes(config.media.microphone)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      signal.addEventListener('abort', abort, { once: true });
      const build = await this.worker.start({
        restrictedAdmin: restrictedAdmin !== undefined,
      });
      if (gatewayRoute && !build.capabilities.rdpGateway)
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (restrictedAdmin && !build.capabilities.rdpRestrictedAdmin)
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        sshRoute &&
        (!build.capabilities.rdpServerName ||
          !build.capabilities.rdpProxy ||
          !build.capabilities.rdpProxyAuth)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (config.proxy && !build.capabilities.rdpProxy)
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        config.proxy &&
        !build.capabilities.rdpProxyAuth &&
        (config.proxy.username !== undefined ||
          config.proxy.password !== undefined)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        this.hostPortsBinding &&
        (!build.capabilities.hostPorts ||
          (this.hostPortsBinding.parallel.length &&
            !build.capabilities.hostParallel))
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (this.hostDrivesBinding && !build.capabilities.hostDrives)
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      let drives;
      try {
        drives = selectManagedDrives(connectionConfig);
      } catch {
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      }
      if (drives && (!this.filesPolicy || !build.capabilities.managedDrives))
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (this.filesPolicy) {
        if (!build.capabilities.fileService)
          throw new SessionError('FILES_NOT_IMPLEMENTED');
        if (
          this.filesPolicy.xrdpLegacyDelete &&
          !build.capabilities.xrdpLegacyDelete
        )
          throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
        const policy = this.filesPolicy;
        const result = await this.worker.nativeFileCommand({
          operation: 'initialize',
          id: BigInt(policy.maxTotalBytes),
          argument: BigInt(policy.maxFileBytes),
          value: BigInt(policy.maxEntries),
          ...(policy.xrdpLegacyDelete ? { flags: 1 } : {}),
        });
        try {
          if (result.status !== 'ok')
            throw new SessionError('FILES_NOT_IMPLEMENTED');
        } finally {
          result.data.fill(0);
        }
      }
      if (
        selectedClipboard &&
        (!build.capabilities.clipboardText ||
          !build.capabilities.clipboardRevoke ||
          (clipboard.html && !build.capabilities.clipboardHtml) ||
          (clipboard.images && !build.capabilities.clipboardImage))
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        (config.media?.microphone === 'pcm' ||
          config.media?.microphone === 'opus') &&
        (!(config.media.microphone === 'opus'
          ? build.capabilities.opusInput
          : build.capabilities.pcmInput) ||
          !build.capabilities.microphoneReset)
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (
        config.media?.audioOutput === 'opus' &&
        !build.capabilities.audioReset
      )
        throw new SessionError('RDP_SETTING_NOT_IMPLEMENTED');
      if (signal.aborted || this.closing)
        throw new SessionError('WORKER_START_FAILED');
      if (this.hostPrinterBinding)
        await this.worker.nativePreparePrinterCache(
          undefined,
          this.hostPrinterBinding.spool === true,
        );
      const selectedDevices =
        this.hostPortsBinding || this.hostDrivesBinding
          ? {
              ...(this.hostPortsBinding
                ? hostPortsSelection(
                    this.hostPortsBinding.serial,
                    this.hostPortsBinding.parallel,
                  )
                : {}),
              ...(this.hostPortsBinding?.activity
                ? { audit: true as const }
                : {}),
              ...(this.hostDrivesBinding
                ? { drives: [...this.hostDrivesBinding.drives] }
                : {}),
            }
          : undefined;
      await this.worker.connect(connectionConfig, selectedDevices, policy);
    } catch (error) {
      if (error instanceof SessionError) throw error;
      if (
        error instanceof WorkerError &&
        [
          'RDP_NOT_IMPLEMENTED',
          'RDP_SETTING_NOT_IMPLEMENTED',
          'INVALID_SESSION_CONFIG',
          'RDP_CONNECT_FAILED',
          'WORKER_MEMORY_LIMIT',
          'WORKER_CPU_LIMIT',
          'WORKER_RESOURCE_UNAVAILABLE',
          'FILES_NOT_IMPLEMENTED',
        ].includes(error.code)
      )
        throw new SessionError(error.code as SessionErrorCode);
      throw new SessionError('WORKER_START_FAILED');
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  async close(): Promise<void> {
    this.closing = true;
    if (this.worker.state === 'starting') this.worker.terminate();
    await this.startup?.catch(() => {});
    if (
      this.worker.state === 'ready' &&
      this.worker.build?.capabilities.basicInput
    )
      await this.worker.sendInput({ type: 'reset' }).catch(() => {});
    await this.worker.close();
    await this.hostPrinterCacheSession?.settled.catch(() => false);
    if (this.hostPrinterPeerListener)
      this.worker.off('verified-peer', this.hostPrinterPeerListener);
    this.hostPrinterPeerListener = undefined;
  }
  fileCommand(command: NativeFileCommand): Promise<FileRecord> {
    if (!this.filesPolicy || this.closing)
      return Promise.reject(new SessionError('FILES_NOT_IMPLEMENTED'));
    return this.worker.nativeFileCommand(command);
  }
  async terminate(): Promise<void> {
    this.closing = true;
    this.worker.terminate();
    await this.startup?.catch(() => {});
    await this.worker.close();
    await this.hostPrinterCacheSession?.settled.catch(() => false);
    if (this.hostPrinterPeerListener)
      this.worker.off('verified-peer', this.hostPrinterPeerListener);
    this.hostPrinterPeerListener = undefined;
  }
  onState(listener: (state: SessionState) => void): () => void {
    this.events.on('state', listener);
    return () => {
      this.events.off('state', listener);
    };
  }
  onFailure(listener: (code?: SessionErrorCode) => void): () => void {
    this.events.on('failure', listener);
    return () => {
      this.events.off('failure', listener);
    };
  }
  onCertificate(listener: (prompt: CertificatePrompt) => void): () => void {
    this.events.on('certificate', listener);
    return () => {
      this.events.off('certificate', listener);
    };
  }
  onAudio(listener: (event: SessionAudioEvent) => void): () => void {
    this.events.on('audio', listener);
    return () => {
      this.events.off('audio', listener);
    };
  }
  onMicrophone(listener: (state: MicrophoneState) => void): () => void {
    this.events.on('microphone', listener);
    return () => {
      this.events.off('microphone', listener);
    };
  }
  async sendMicrophone(packet: MicrophonePcmPacket): Promise<MicrophoneResult> {
    try {
      if (this.closing) return 'unavailable';
      return await this.worker.sendMicrophone(packet);
    } catch {
      throw new SessionError('MEDIA_FAILED');
    }
  }
  async resetMicrophone(epoch: bigint): Promise<MicrophoneResetResult> {
    try {
      if (this.closing) return 'unavailable';
      return await this.worker.resetMicrophone(epoch);
    } catch {
      throw new SessionError('MEDIA_FAILED');
    }
  }
  async sendMicrophoneOpus(
    packet: MicrophoneOpusPacket,
  ): Promise<MicrophoneResult> {
    try {
      if (this.closing) return 'unavailable';
      return await this.worker.sendMicrophoneOpus(packet);
    } catch {
      throw new SessionError('MEDIA_FAILED');
    }
  }
  async resetAudio(expectedEpoch: bigint): Promise<AudioResetResult> {
    try {
      if (this.closing) return 'unavailable';
      return await this.worker.resetAudio(expectedEpoch);
    } catch (error) {
      throw new SessionError(
        error instanceof WorkerError &&
        error.code === 'AUDIO_RESET_NOT_IMPLEMENTED'
          ? 'MEDIA_NOT_IMPLEMENTED'
          : 'MEDIA_FAILED',
      );
    }
  }
  onClipboard(listener: (state: ClipboardState) => void): () => void {
    this.events.on('clipboard', listener);
    return () => {
      this.events.off('clipboard', listener);
    };
  }
  readClipboardText(revision: bigint): Promise<ClipboardReadResult> {
    if (this.closing)
      return Promise.resolve({ status: 'unavailable', text: Buffer.alloc(0) });
    return this.worker.readClipboardText(revision);
  }
  writeClipboardText(text: Buffer): Promise<ClipboardStatus> {
    return this.closing
      ? Promise.resolve('unavailable')
      : this.worker.writeClipboardText(text);
  }
  readClipboardHtml(revision: bigint): Promise<ClipboardHtmlReadResult> {
    return this.closing
      ? Promise.resolve({ status: 'unavailable' })
      : this.worker.readClipboardHtml(revision);
  }
  writeClipboardHtml(item: ClipboardHtmlItem): Promise<ClipboardStatus> {
    return this.closing
      ? Promise.resolve('unavailable')
      : this.worker.writeClipboardHtml(item);
  }
  readClipboardImage(revision: bigint): Promise<ClipboardImageReadResult> {
    return this.closing
      ? Promise.resolve({ status: 'unavailable' })
      : this.worker.readClipboardImage(revision);
  }
  writeClipboardImage(item: ClipboardImageItem): Promise<ClipboardStatus> {
    return this.closing
      ? Promise.resolve('unavailable')
      : this.worker.writeClipboardImage(item);
  }
  revokeClipboardText(): Promise<ClipboardStatus> {
    return this.closing
      ? Promise.resolve('unavailable')
      : this.worker.revokeClipboardText();
  }
  onCursor(listener: (cursor: CursorState) => void): () => void {
    this.events.on('cursor', listener);
    return () => {
      this.events.off('cursor', listener);
    };
  }
  decideCertificate(prompt: CertificatePrompt, accept: boolean): Promise<void> {
    return this.worker.decideCertificate(prompt, accept);
  }
  onDisplay(listener: (state: DisplayState) => void): () => void {
    this.events.on('display', listener);
    return () => {
      this.events.off('display', listener);
    };
  }
  onMediaDirty(listener: (revision: bigint) => void): () => void {
    this.events.on('media-dirty', listener);
    return () => {
      this.events.off('media-dirty', listener);
    };
  }
  onTouch(listener: (state: TouchState) => void): () => void {
    this.events.on('touch', listener);
    return () => {
      this.events.off('touch', listener);
    };
  }
  onPrinterJob(listener: (job: NativePrintJob) => void): () => void {
    this.events.on('printer-job-ready', listener);
    return () => {
      this.events.off('printer-job-ready', listener);
    };
  }
  onHostPrinterResources(
    listener: (diagnostics: HostPrinterResourceDiagnostics) => void,
  ): () => void {
    this.events.on('host-printer-resources', listener);
    return () => {
      this.events.off('host-printer-resources', listener);
    };
  }
  onFreeRdpLog(listener: (entry: FreeRdpLogEntry) => void): () => void {
    this.events.on('free-rdp-log', listener);
    return () => {
      this.events.off('free-rdp-log', listener);
    };
  }
  async resizeDisplay(
    width: number,
    height: number,
  ): Promise<DisplayResizeResult> {
    try {
      if (this.closing) return 'disconnected';
      return await this.worker.resizeDisplay(width, height);
    } catch (error) {
      if (
        error instanceof WorkerError &&
        error.code === 'DISPLAY_NOT_IMPLEMENTED'
      )
        throw new SessionError('DISPLAY_NOT_IMPLEMENTED');
      throw new SessionError('DISPLAY_FAILED');
    }
  }
  async captureFrame(
    sinceRevision: bigint,
    options?: CaptureOptions,
  ): Promise<CapturedFrame | undefined> {
    try {
      if (this.closing) return undefined;
      return await this.worker.captureFrame(sinceRevision, options);
    } catch (error) {
      if (
        error instanceof WorkerError &&
        ['MEDIA_NOT_CONNECTED', 'MEDIA_BUSY'].includes(error.code)
      )
        return undefined;
      throw new SessionError(
        error instanceof WorkerError && error.code === 'MEDIA_NOT_IMPLEMENTED'
          ? 'MEDIA_NOT_IMPLEMENTED'
          : 'MEDIA_FAILED',
      );
    }
  }
  supportsCodec(codec: MediaCodec): boolean | undefined {
    const build = this.worker.build;
    return build
      ? codec === 'h264'
        ? build.capabilities.h264Capture
        : build.capabilities.jpegCapture
      : undefined;
  }
  async sendInput(event: InputEvent): Promise<void> {
    try {
      if (this.closing) throw new SessionError('INPUT_NOT_CONNECTED');
      await this.worker.sendInput(event);
    } catch (error) {
      if (error instanceof SessionError) throw error;
      if (
        event.type === 'touch' &&
        error instanceof WorkerError &&
        error.code === 'INPUT_QUEUE_FULL'
      )
        throw new SessionError('INPUT_QUEUE_FULL');
      if (
        error instanceof WorkerError &&
        ['TOUCH_UNAVAILABLE', 'TOUCH_INVALID_TRANSITION'].includes(error.code)
      )
        throw new SessionError(
          error.code === 'TOUCH_UNAVAILABLE'
            ? 'INPUT_TOUCH_UNAVAILABLE'
            : 'INPUT_TOUCH_INVALID_TRANSITION',
        );
      throw new SessionError(
        error instanceof WorkerError &&
        error.code === 'INPUT_DISPLAY_TRANSITION'
          ? 'INPUT_DISPLAY_TRANSITION'
          : error instanceof WorkerError &&
              error.code === 'INPUT_NOT_IMPLEMENTED'
            ? 'INPUT_NOT_IMPLEMENTED'
            : 'INPUT_FAILED',
      );
    }
  }
  pipelineStats(): Promise<PipelineStats> {
    return this.worker.pipelineStats();
  }
}
