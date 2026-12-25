import { Type, type Static, type TProperties } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';

const object = <T extends TProperties>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });
const text = (maxLength = 1024) => Type.String({ maxLength });
const optText = (maxLength = 1024) => Type.Optional(text(maxLength));
const secret = () =>
  Type.Optional(Type.String({ maxLength: 4096, secret: true }));
const bool = () => Type.Optional(Type.Boolean());
const number = (minimum: number, maximum: number) =>
  Type.Optional(Type.Integer({ minimum, maximum }));
const choice = <T extends string | number>(...values: T[]) =>
  Type.Union(values.map((value) => Type.Literal(value)));
const name = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_ -]+$' });
const subdir = () =>
  Type.String({
    minLength: 1,
    maxLength: 253,
    pattern: '^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*$',
  });
const freeRdpLogLevels = [
  'OFF',
  'FATAL',
  'ERROR',
  'WARN',
  'INFO',
  'DEBUG',
  'TRACE',
] as const;
const freeRdpLogFilter = () =>
  Type.String({
    minLength: 3,
    maxLength: 256,
    pattern:
      '^[A-Za-z0-9_*-]+(?:\\.[A-Za-z0-9_*-]+)*:(OFF|FATAL|ERROR|WARN|INFO|DEBUG|TRACE)$',
  });
const array = <T extends ReturnType<typeof object>>(schema: T) =>
  Type.Optional(Type.Array(schema, { maxItems: 16 }));
const channel = () =>
  object({
    name: name(),
    options: Type.Optional(Type.Array(text(256), { maxItems: 16 })),
  });

export const SessionCreateSchema = object({
  target: object({
    host: Type.String({
      minLength: 1,
      maxLength: 253,
      pattern: '^[^\\s\\u0000-\\u001f]+$',
    }),
    port: number(1, 65535),
    serverName: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 253,
        pattern: '^[^\\s\\u0000-\\u001f]+$',
      }),
    ),
    preferIPv6: bool(),
    forceIpVersion: Type.Optional(
      Type.Union([Type.Literal(4), Type.Literal(6), Type.Null()]),
    ),
  }),
  auth: object({
    username: optText(256),
    domain: optText(256),
    password: secret(),
    mode: Type.Optional(
      choice('auto', 'password', 'smartcard', 'restricted-admin'),
    ),
    passwordHash: secret(),
  }),
  gateway: Type.Optional(
    object({
      enabled: Type.Boolean(),
      host: optText(253),
      port: number(1, 65535),
      transport: Type.Optional(choice('auto', 'http', 'rpc')),
      useSameCredentials: bool(),
      username: optText(256),
      domain: optText(256),
      password: secret(),
      accessToken: secret(),
    }),
  ),
  proxy: Type.Optional(
    Type.Union([
      object({
        type: choice('http', 'socks5'),
        host: text(253),
        port: Type.Integer({ minimum: 1, maximum: 65535 }),
        username: optText(256),
        password: secret(),
      }),
      Type.Null(),
    ]),
  ),
  security: Type.Optional(
    object({
      protocol: Type.Optional(choice('auto', 'nla', 'tls', 'rdp', 'ext')),
      certificatePolicy: Type.Optional(choice('strict', 'prompt', 'tofu')),
      tlsSecurityLevel: Type.Optional(
        Type.Union([Type.Integer({ minimum: 0, maximum: 5 }), Type.Null()]),
      ),
      minimumTls: Type.Optional(
        Type.Union([choice('1.2', '1.3'), Type.Null()]),
      ),
    }),
  ),
  display: Type.Optional(
    object({
      width: number(1, 7680),
      height: number(1, 4320),
      colorDepth: Type.Optional(choice(16, 24, 32)),
      dynamicResolution: bool(),
      multiMonitor: bool(),
      smartSizing: bool(),
      desktopScalePercent: number(100, 500),
      deviceScalePercent: Type.Optional(choice(100, 140, 180)),
      orientation: Type.Optional(choice(0, 90, 180, 270)),
    }),
  ),
  input: Type.Optional(object({ touch: bool() })),
  quality: Type.Optional(
    object({
      profile: Type.Optional(
        choice('low-bandwidth', 'balanced', 'lan', 'custom'),
      ),
      maxFps: number(1, 60),
      targetBitrateKbps: number(1, 100000),
      maxBitrateKbps: number(1, 100000),
      wallpaper: bool(),
      fontSmoothing: bool(),
      desktopComposition: bool(),
      fullWindowDrag: bool(),
      menuAnimations: bool(),
      themes: bool(),
    }),
  ),
  media: Type.Optional(
    object({
      videoCodec: Type.Optional(choice('h264', 'jpeg')),
      hardwareEncode: Type.Optional(choice('auto', 'off', 'prefer')),
      audioOutput: Type.Optional(choice('opus', 'pcm', 'off')),
      audioOutputBufferMs: Type.Optional(
        Type.Union([Type.Literal(120), Type.Literal(200)]),
      ),
      microphone: Type.Optional(choice('opus', 'pcm', 'off')),
      audioLatencyMs: number(10, 150),
    }),
  ),
  clipboard: Type.Optional(
    object({
      mode: Type.Optional(
        choice(
          'bidirectional',
          'server-to-browser',
          'browser-to-server',
          'off',
        ),
      ),
      text: bool(),
      html: bool(),
      images: bool(),
      files: bool(),
      maxItemBytes: number(1, 16777216),
    }),
  ),
  redirection: Type.Optional(
    object({
      drives: array(
        object({
          name: name(),
          source: Type.Union([
            object({ kind: Type.Literal('session-sandbox'), subdir: subdir() }),
            object({ kind: Type.Literal('host-path'), path: text() }),
          ]),
          readOnly: bool(),
        }),
      ),
      thinclientDrives: array(
        object({ name: name(), subdir: subdir(), readOnly: bool() }),
      ),
      printers: array(
        object({
          mode: choice('host', 'spool'),
          name: Type.Optional(name()),
          driver: optText(),
          default: bool(),
        }),
      ),
      smartcards: array(object({ reader: optText() })),
      serial: array(
        object({
          name: name(),
          driver: Type.Optional(choice('Serial', 'SerCx', 'SerCx2')),
          permissive: bool(),
        }),
      ),
      parallel: array(object({ name: name() })),
      usb: array(
        object({
          match: object({
            vid: optText(4),
            pid: optText(4),
            bus: number(0, 255),
            address: number(0, 255),
          }),
          auto: bool(),
        }),
      ),
      camera: Type.Optional(
        object({
          enabled: Type.Boolean(),
          source: Type.Optional(
            choice('bridge-host', 'browser-virtual', 'companion'),
          ),
        }),
      ),
      webauthn: Type.Optional(
        object({
          enabled: Type.Boolean(),
          source: Type.Optional(choice('bridge-host', 'companion')),
        }),
      ),
      staticChannels: array(channel()),
      dynamicChannels: array(channel()),
    }),
  ),
  remoteApp: Type.Optional(
    object({
      enabled: Type.Boolean(),
      program: optText(),
      workingDir: optText(),
      arguments: optText(4096),
    }),
  ),
  reconnect: Type.Optional(
    object({
      enabled: bool(),
      maxAttempts: number(0, 10),
      delayMs: number(0, 60000),
    }),
  ),
  timeouts: Type.Optional(
    object({
      connectMs: number(100, 120000),
      tcpAckMs: number(100, 120000),
      idleSessionMs: Type.Optional(
        Type.Union([
          Type.Integer({ minimum: 1000, maximum: 86400000 }),
          Type.Null(),
        ]),
      ),
    }),
  ),
  diagnostics: Type.Optional(
    object({
      freeRdpLogLevel: Type.Optional(choice(...freeRdpLogLevels)),
      freeRdpLogFilters: Type.Optional(
        Type.Array(freeRdpLogFilter(), { maxItems: 16 }),
      ),
    }),
  ),
});

export type SessionCreate = Static<typeof SessionCreateSchema>;
const validator = TypeCompiler.Compile(SessionCreateSchema);

export class ConfigError extends Error {
  readonly code = 'INVALID_SESSION_CONFIG';
  constructor() {
    super('Session configuration is invalid or disallowed by policy');
  }
}

/** Fixed device class for a rejected host-port policy selection. */
export class HostPortPolicyError extends ConfigError {
  constructor(readonly device: 'serial' | 'parallel') {
    super();
  }
}

/** Trusted host aliases only; physical queue/driver/port bindings stay in the host SDK. */
export interface SessionConfigPolicy {
  readonly hostPrinterNames?: readonly string[];
  readonly hostSerialNames?: readonly string[];
  readonly hostParallelNames?: readonly string[];
}
function policyNames(
  policy: SessionConfigPolicy | undefined,
  key: 'hostPrinterNames' | 'hostSerialNames' | 'hostParallelNames',
): ReadonlySet<string> {
  const allowed = new Set<string>();
  if (policy === undefined) return allowed;
  if (!policy || typeof policy !== 'object' || Array.isArray(policy))
    throw new ConfigError();
  const prototype = Object.getPrototypeOf(policy);
  if (prototype !== null && prototype !== Object.prototype)
    throw new ConfigError();
  for (const own of Reflect.ownKeys(policy)) {
    if (
      own !== 'hostPrinterNames' &&
      own !== 'hostSerialNames' &&
      own !== 'hostParallelNames'
    )
      throw new ConfigError();
    const descriptor = Object.getOwnPropertyDescriptor(policy, own);
    if (!descriptor || !('value' in descriptor)) throw new ConfigError();
  }
  const names = policy[key];
  if (names === undefined) return allowed;
  if (!Array.isArray(names) || names.length > 128) throw new ConfigError();
  const folded = new Set<string>();
  for (const name of names) {
    if (
      typeof name !== 'string' ||
      !name.length ||
      name.length > 64 ||
      name.trim() !== name ||
      !/^[A-Za-z0-9_ -]+$/.test(name) ||
      folded.has(name.toLowerCase())
    )
      throw new ConfigError();
    allowed.add(name);
    folded.add(name.toLowerCase());
  }
  return allowed;
}
function hostPrinterNames(policy?: SessionConfigPolicy): ReadonlySet<string> {
  return policyNames(policy, 'hostPrinterNames');
}
function hostSerialNames(policy?: SessionConfigPolicy): ReadonlySet<string> {
  return policyNames(policy, 'hostSerialNames');
}
function hostParallelNames(policy?: SessionConfigPolicy): ReadonlySet<string> {
  return policyNames(policy, 'hostParallelNames');
}
/** Privileged settings stay refused except explicitly admitted host aliases. */
export function validateSessionConfig(
  value: unknown,
  policy?: SessionConfigPolicy,
): SessionCreate {
  if (!validator.Check(value)) throw new ConfigError();
  const printers = hostPrinterNames(policy);
  const serialNames = hostSerialNames(policy);
  const parallelNames = hostParallelNames(policy);
  const r = value.redirection;
  const uniqueAliases = (
    items: readonly { name: string }[] | undefined,
    allowed: ReadonlySet<string>,
    device: 'serial' | 'parallel',
  ) => {
    const folded = new Set<string>();
    for (const item of items ?? []) {
      if (!allowed.has(item.name) || folded.has(item.name.toLowerCase()))
        throw new HostPortPolicyError(device);
      folded.add(item.name.toLowerCase());
    }
  };
  uniqueAliases(r?.serial, serialNames, 'serial');
  uniqueAliases(r?.parallel, parallelNames, 'parallel');
  if (
    value.auth.passwordHash ||
    value.auth.mode === 'restricted-admin' ||
    value.security?.minimumTls === null ||
    value.security?.tlsSecurityLevel === null ||
    r?.drives?.some((drive) => drive.source.kind === 'host-path') ||
    r?.usb?.length ||
    r?.smartcards?.length ||
    r?.printers?.some(
      (printer) =>
        printer.mode === 'host' &&
        (!printer.name || !printers.has(printer.name)),
    ) ||
    r?.staticChannels?.length ||
    r?.dynamicChannels?.length
  )
    throw new ConfigError();
  if (value.gateway?.enabled && !value.gateway.host) throw new ConfigError();
  if (
    value.quality?.targetBitrateKbps &&
    value.quality.maxBitrateKbps &&
    value.quality.targetBitrateKbps > value.quality.maxBitrateKbps
  )
    throw new ConfigError();
  return structuredClone(value);
}

export interface VideoQuality {
  h264Fps: number;
  jpegFps: number;
  jpegQuality: number;
  targetBitrate: number;
  maxBitrate: number;
}

export const RDP_PERFORMANCE_FIELDS = Object.freeze([
  'wallpaper',
  'fontSmoothing',
  'desktopComposition',
  'fullWindowDrag',
  'menuAnimations',
  'themes',
] as const);

/** Explicit preset/override selection. Unselected fields keep native defaults. */
export function resolveRdpPerformance(
  quality?: SessionCreate['quality'],
): { mask: number; values: number } | undefined {
  const preset: Partial<
    Record<(typeof RDP_PERFORMANCE_FIELDS)[number], boolean>
  > =
    quality?.profile === 'low-bandwidth'
      ? { wallpaper: false, fullWindowDrag: false, menuAnimations: false }
      : quality?.profile === 'balanced'
        ? { wallpaper: false, fontSmoothing: true }
        : quality?.profile === 'lan'
          ? {
              wallpaper: true,
              fontSmoothing: true,
              desktopComposition: true,
              fullWindowDrag: true,
              menuAnimations: true,
              themes: true,
            }
          : {};
  let mask = 0,
    values = 0;
  for (const [index, field] of RDP_PERFORMANCE_FIELDS.entries()) {
    const supplied = quality?.[field];
    if (supplied !== undefined && typeof supplied !== 'boolean')
      throw new ConfigError();
    const selected = supplied ?? preset[field];
    if (selected === undefined) continue;
    if (typeof selected !== 'boolean') throw new ConfigError();
    mask |= 1 << index;
    if (selected) values |= 1 << index;
  }
  return mask ? { mask, values } : undefined;
}

/** Non-secret encoder defaults. maxFps is a ceiling, not a promised render rate. */
export function resolveVideoQuality(
  quality?: SessionCreate['quality'],
): VideoQuality {
  const profile = quality?.profile ?? 'balanced';
  const fps = quality?.maxFps ?? (profile === 'low-bandwidth' ? 10 : 30);
  const bitrate =
    profile === 'low-bandwidth' ? 1000 : profile === 'lan' ? 8000 : 4000;
  const target =
    quality?.targetBitrateKbps ??
    Math.min(bitrate, quality?.maxBitrateKbps ?? bitrate);
  return {
    h264Fps: Math.min(30, fps),
    jpegFps: Math.min(20, fps),
    jpegQuality: profile === 'low-bandwidth' ? 60 : profile === 'lan' ? 90 : 80,
    targetBitrate: target * 1000,
    maxBitrate: (quality?.maxBitrateKbps ?? Math.max(bitrate, target)) * 1000,
  };
}

export function redactSecrets(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value))
    return value.map((item) => redactSecrets(item, seen));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      /password|hash|pin|token|authorization|cookie|secret/i.test(key)
        ? '[REDACTED]'
        : redactSecrets(item, seen),
    ]),
  );
}
