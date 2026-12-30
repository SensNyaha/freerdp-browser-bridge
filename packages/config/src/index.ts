import { Type, type Static, type TProperties } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';
import { isIPv6 } from 'node:net';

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
  ssh: Type.Optional(
    object({
      host: Type.String({
        minLength: 1,
        maxLength: 253,
        pattern: '^[^\\s\\u0000-\\u001f]+$',
      }),
      port: number(1, 65535),
      username: Type.String({
        minLength: 1,
        maxLength: 256,
        pattern: '^[^\\s\\u0000-\\u001f]+$',
      }),
    }),
  ),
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
      host: Type.Optional(
        Type.String({
          minLength: 1,
          maxLength: 253,
          pattern: '^[^\\s\\u0000-\\u001f]+$',
        }),
      ),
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
            object({ kind: Type.Literal('host-drive') }),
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

export type GatewayTransport = 'auto' | 'http' | 'rpc';
export type GatewayMode = 'same' | 'separate' | 'access-token';
export interface GatewayRoute {
  readonly host: string;
  readonly port: number;
  readonly transport: GatewayTransport;
  readonly mode: GatewayMode;
  readonly username?: string;
  readonly domain?: string;
}

const validGatewayText = (
  value: unknown,
  maximum: number,
  allowEmpty = false,
): value is string => {
  if (typeof value !== 'string' || (!allowEmpty && !value.length)) return false;
  if (value.includes('\0')) return false;
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > maximum) return false;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes) === value;
  } catch {
    return false;
  }
};
const validGatewayHost = (value: unknown): value is string => {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 253 ||
    !validGatewayText(value, 253)
  )
    return false;
  if (value.includes(':')) return /^[0-9a-f:.]+$/i.test(value) && isIPv6(value);
  return value
    .split('.')
    .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
};

/** Validate gateway policy and return only non-secret route fields. */
export function resolveGatewayRoute(
  value: Pick<SessionCreate, 'auth' | 'gateway' | 'proxy'>,
): GatewayRoute | undefined {
  const gateway = value.gateway;
  if (gateway === undefined) return undefined;
  if (!gateway || typeof gateway !== 'object' || Array.isArray(gateway))
    throw new ConfigError();
  const record = gateway as Record<string, unknown>;
  if (
    Object.keys(record).some(
      (key) =>
        ![
          'enabled',
          'host',
          'port',
          'transport',
          'useSameCredentials',
          'username',
          'domain',
          'password',
          'accessToken',
        ].includes(key),
    )
  )
    throw new ConfigError();
  const defined = Object.keys(record).filter(
    (key) => record[key] !== undefined,
  );
  if (record.enabled === false) {
    if (defined.some((key) => key !== 'enabled')) throw new ConfigError();
    return undefined;
  }
  if (record.enabled !== true) throw new ConfigError();
  if (value.proxy !== undefined && value.proxy !== null)
    throw new ConfigError();
  if (!validGatewayHost(record.host)) throw new ConfigError();
  const port = record.port ?? 443;
  if (
    !Number.isInteger(port) ||
    (port as number) < 1 ||
    (port as number) > 65535
  )
    throw new ConfigError();
  const transport = record.transport ?? 'auto';
  if (transport !== 'auto' && transport !== 'http' && transport !== 'rpc')
    throw new ConfigError();
  if (
    record.useSameCredentials !== undefined &&
    typeof record.useSameCredentials !== 'boolean'
  )
    throw new ConfigError();
  const has = (key: string) => record[key] !== undefined;
  const auth =
    value.auth && typeof value.auth === 'object'
      ? (value.auth as Record<string, unknown>)
      : undefined;
  if (
    !auth ||
    !validGatewayText(auth.username, 256) ||
    !validGatewayText(auth.password, 4096)
  )
    throw new ConfigError();
  const base = {
    host: record.host,
    port: port as number,
    transport: transport as GatewayTransport,
  };
  if (record.useSameCredentials === true) {
    if (
      has('username') ||
      has('domain') ||
      has('password') ||
      has('accessToken')
    )
      throw new ConfigError();
    return { ...base, mode: 'same' };
  }
  if (has('accessToken')) {
    if (has('username') || has('domain') || has('password'))
      throw new ConfigError();
    if (!validGatewayText(record.accessToken, 4096)) throw new ConfigError();
    return { ...base, mode: 'access-token' };
  }
  if (
    !validGatewayText(record.username, 256) ||
    !validGatewayText(record.password, 4096)
  )
    throw new ConfigError();
  if (
    record.domain !== undefined &&
    !validGatewayText(record.domain, 256, true)
  )
    throw new ConfigError();
  return {
    ...base,
    mode: 'separate',
    username: record.username as string,
    ...(record.domain ? { domain: record.domain as string } : {}),
  };
}

/** Trusted host aliases and transport policy; never untrusted browser paths. */
export interface SshJumpTarget {
  readonly host: string;
  readonly port?: number;
  readonly username: string;
}
export interface SshJumpPolicy {
  readonly allowedTargets: readonly SshJumpTarget[];
  /** Host-owned private key file; never supplied by untrusted session JSON. */
  readonly identityFile: string;
  /** Host-owned strict known_hosts file; TOFU and user known_hosts are never used. */
  readonly knownHostsFile: string;
  /** Optional trusted host SSH executable override; default is `ssh`. */
  readonly sshExecutable?: string;
  /** Optional trusted host executable arguments (used by test/local wrappers). */
  readonly sshExecutableArgs?: readonly string[];
}
export interface SshJumpRoute {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly identityFile: string;
  readonly knownHostsFile: string;
  readonly sshExecutable?: string;
  readonly sshExecutableArgs?: readonly string[];
}
export interface SessionConfigPolicy {
  readonly hostPrinterNames?: readonly string[];
  readonly hostSerialNames?: readonly string[];
  readonly hostParallelNames?: readonly string[];
  readonly hostDriveNames?: readonly string[];
  /** Explicit privileged opt-in for restricted-admin / pass-the-hash target auth. */
  readonly restrictedAdmin?: boolean;
  /** Explicit host transport policy for Node-managed SSH jump tunneling. */
  readonly sshJump?: SshJumpPolicy;
}
function policyKeyAllowed(own: PropertyKey): boolean {
  return (
    own === 'hostPrinterNames' ||
    own === 'hostSerialNames' ||
    own === 'hostParallelNames' ||
    own === 'hostDriveNames' ||
    own === 'restrictedAdmin' ||
    own === 'sshJump'
  );
}
function policyNames(
  policy: SessionConfigPolicy | undefined,
  key:
    | 'hostPrinterNames'
    | 'hostSerialNames'
    | 'hostParallelNames'
    | 'hostDriveNames',
): ReadonlySet<string> {
  const allowed = new Set<string>();
  if (policy === undefined) return allowed;
  if (!policy || typeof policy !== 'object' || Array.isArray(policy))
    throw new ConfigError();
  const prototype = Object.getPrototypeOf(policy);
  if (prototype !== null && prototype !== Object.prototype)
    throw new ConfigError();
  for (const own of Reflect.ownKeys(policy)) {
    if (!policyKeyAllowed(own)) throw new ConfigError();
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
function hostDriveNames(policy?: SessionConfigPolicy): ReadonlySet<string> {
  return policyNames(policy, 'hostDriveNames');
}
function restrictedAdminAllowed(policy?: SessionConfigPolicy): boolean {
  const value = policy?.restrictedAdmin;
  if (value !== undefined && typeof value !== 'boolean')
    throw new ConfigError();
  return value === true;
}
export type RestrictedAdminCredential = 'password' | 'nt-hash';
/** Validate privileged target-auth fields independently of the host policy gate. */
export function resolveRestrictedAdminCredential(
  value: Pick<SessionCreate, 'auth'>,
): RestrictedAdminCredential | undefined {
  const auth = value?.auth as Record<string, unknown> | undefined;
  if (!auth || typeof auth !== 'object' || Array.isArray(auth))
    throw new ConfigError();
  if (auth.mode !== 'restricted-admin') {
    if (auth.passwordHash !== undefined) throw new ConfigError();
    return undefined;
  }
  if (!validGatewayText(auth.username, 256)) throw new ConfigError();
  if (auth.domain !== undefined && !validGatewayText(auth.domain, 256, true))
    throw new ConfigError();
  if (auth.passwordHash !== undefined) {
    if (auth.password !== undefined) throw new ConfigError();
    if (
      typeof auth.passwordHash !== 'string' ||
      !/^[0-9a-fA-F]{32}$/.test(auth.passwordHash)
    )
      throw new ConfigError();
    return 'nt-hash';
  }
  if (!validGatewayText(auth.password, 4096)) throw new ConfigError();
  return 'password';
}
function validSshUsername(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 256 &&
    !value.startsWith('-') &&
    !/[\s\u0000-\u001f\u007f]/u.test(value)
  );
}
function validSshPolicyPath(
  value: unknown,
  allowEmpty = false,
): value is string {
  return (
    typeof value === 'string' &&
    (allowEmpty || value.length > 0) &&
    value.length <= 1024 &&
    !/[\u0000\r\n"]/u.test(value)
  );
}
export function validateSshJumpPolicy(
  value: unknown,
): SshJumpPolicy | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ConfigError();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype)
    throw new ConfigError();
  const record = value as Record<string, unknown>;
  for (const own of Reflect.ownKeys(record)) {
    if (
      ![
        'allowedTargets',
        'identityFile',
        'knownHostsFile',
        'sshExecutable',
        'sshExecutableArgs',
      ].includes(own as string)
    )
      throw new ConfigError();
    const descriptor = Object.getOwnPropertyDescriptor(record, own);
    if (!descriptor || !('value' in descriptor)) throw new ConfigError();
  }
  const targets = record.allowedTargets;
  if (!Array.isArray(targets) || targets.length < 1 || targets.length > 32)
    throw new ConfigError();
  const canonical = new Set<string>();
  const allowedTargets: SshJumpTarget[] = [];
  for (const target of targets) {
    if (!target || typeof target !== 'object' || Array.isArray(target))
      throw new ConfigError();
    const p = Object.getPrototypeOf(target);
    if (p !== null && p !== Object.prototype) throw new ConfigError();
    const item = target as Record<string, unknown>;
    for (const key of Reflect.ownKeys(item)) {
      if (!['host', 'port', 'username'].includes(key as string))
        throw new ConfigError();
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!descriptor || !('value' in descriptor)) throw new ConfigError();
    }
    if (
      typeof item.host !== 'string' ||
      item.host.startsWith('-') ||
      !validGatewayHost(item.host) ||
      !validSshUsername(item.username) ||
      (item.port !== undefined &&
        (!Number.isInteger(item.port) ||
          (item.port as number) < 1 ||
          (item.port as number) > 65535))
    )
      throw new ConfigError();
    const port = (item.port as number | undefined) ?? 22;
    const key = `${item.host.toLowerCase()}\0${port}\0${item.username}`;
    if (canonical.has(key)) throw new ConfigError();
    canonical.add(key);
    allowedTargets.push({
      host: item.host,
      port,
      username: item.username as string,
    });
  }
  if (
    !validSshPolicyPath(record.identityFile) ||
    !validSshPolicyPath(record.knownHostsFile) ||
    (record.sshExecutable !== undefined &&
      !validSshPolicyPath(record.sshExecutable))
  )
    throw new ConfigError();
  if (
    record.sshExecutableArgs !== undefined &&
    (!Array.isArray(record.sshExecutableArgs) ||
      record.sshExecutableArgs.length > 16 ||
      record.sshExecutableArgs.some(
        (arg) =>
          typeof arg !== 'string' ||
          arg.length > 1024 ||
          /[\u0000\r\n]/u.test(arg),
      ))
  )
    throw new ConfigError();
  return {
    allowedTargets,
    identityFile: record.identityFile,
    knownHostsFile: record.knownHostsFile,
    ...(record.sshExecutable !== undefined
      ? { sshExecutable: record.sshExecutable as string }
      : {}),
    ...(record.sshExecutableArgs !== undefined
      ? { sshExecutableArgs: [...(record.sshExecutableArgs as string[])] }
      : {}),
  };
}
/** Validate privileged SSH jump route against the trusted host policy. */
export function resolveSshJumpRoute(
  value: Pick<SessionCreate, 'target' | 'ssh' | 'gateway' | 'proxy'>,
  policy?: SessionConfigPolicy,
): SshJumpRoute | undefined {
  const sshPolicy = validateSshJumpPolicy(policy?.sshJump);
  const ssh = value.ssh;
  if (ssh === undefined) return undefined;
  if (!ssh || typeof ssh !== 'object' || Array.isArray(ssh))
    throw new ConfigError();
  const record = ssh as Record<string, unknown>;
  for (const key of Reflect.ownKeys(record)) {
    if (!['host', 'port', 'username'].includes(key as string))
      throw new ConfigError();
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (!descriptor || !('value' in descriptor)) throw new ConfigError();
  }
  const sshHost = record.host as string;
  const sshUsername = record.username as string;
  if (
    typeof record.host !== 'string' ||
    record.host.startsWith('-') ||
    !validGatewayHost(record.host) ||
    !validSshUsername(record.username) ||
    (record.port !== undefined &&
      (!Number.isInteger(record.port) ||
        (record.port as number) < 1 ||
        (record.port as number) > 65535)) ||
    !value.target ||
    typeof value.target !== 'object' ||
    Array.isArray(value.target) ||
    typeof value.target.host !== 'string' ||
    value.target.host.startsWith('-') ||
    !validGatewayHost(value.target.host) ||
    value.target.preferIPv6 !== undefined ||
    value.target.forceIpVersion !== undefined ||
    value.gateway?.enabled === true ||
    (value.proxy !== undefined && value.proxy !== null)
  )
    throw new ConfigError();
  const port = (record.port as number | undefined) ?? 22;
  if (
    !sshPolicy ||
    !sshPolicy.allowedTargets.some(
      (target) =>
        target.host.toLowerCase() === sshHost.toLowerCase() &&
        (target.port ?? 22) === port &&
        target.username === sshUsername,
    )
  )
    throw new ConfigError();
  return {
    host: sshHost,
    port,
    username: sshUsername,
    identityFile: sshPolicy.identityFile,
    knownHostsFile: sshPolicy.knownHostsFile,
    ...(sshPolicy.sshExecutable !== undefined
      ? { sshExecutable: sshPolicy.sshExecutable }
      : {}),
    ...(sshPolicy.sshExecutableArgs !== undefined
      ? { sshExecutableArgs: [...sshPolicy.sshExecutableArgs] }
      : {}),
  };
}
/** Privileged settings stay refused except explicitly admitted host aliases. */
export function validateSessionConfig(
  value: unknown,
  policy?: SessionConfigPolicy,
): SessionCreate {
  if (!validator.Check(value)) throw new ConfigError();
  resolveGatewayRoute(value as SessionCreate);
  const printers = hostPrinterNames(policy);
  const serialNames = hostSerialNames(policy);
  const parallelNames = hostParallelNames(policy);
  const hostDrives = hostDriveNames(policy);
  resolveSshJumpRoute(value as SessionCreate, policy);
  const restrictedAdmin = resolveRestrictedAdminCredential(
    value as SessionCreate,
  );
  const restrictedAdminPolicy = restrictedAdminAllowed(policy);
  if (restrictedAdmin && !restrictedAdminPolicy) throw new ConfigError();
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
  const hostDriveFolded = new Set<string>();
  for (const drive of r?.drives ?? []) {
    if (drive.source.kind !== 'host-drive') continue;
    if (
      !hostDrives.has(drive.name) ||
      hostDriveFolded.has(drive.name.toLowerCase())
    )
      throw new ConfigError();
    hostDriveFolded.add(drive.name.toLowerCase());
  }
  const driveDosKeys = new Set<string>();
  let driveCount = 0;
  for (const drive of [...(r?.drives ?? []), ...(r?.thinclientDrives ?? [])]) {
    if (++driveCount > 32) throw new ConfigError();
    const key = drive.name.slice(0, 7).toUpperCase();
    if (driveDosKeys.has(key)) throw new ConfigError();
    driveDosKeys.add(key);
  }
  if (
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
  if (restrictedAdmin) {
    const config = value as SessionCreate;
    if (
      config.gateway?.enabled ||
      (config.proxy !== undefined && config.proxy !== null) ||
      config.ssh !== undefined ||
      (config.security?.protocol !== undefined &&
        !['auto', 'nla'].includes(config.security.protocol))
    )
      throw new ConfigError();
  }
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
