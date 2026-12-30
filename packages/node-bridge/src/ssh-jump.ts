import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import type { SshJumpRoute } from '@freerdp-bridge/config';

export interface SshJumpProxyAuth {
  readonly username: string;
  readonly password: string;
}

export interface SshJumpTunnelOptions {
  readonly route: SshJumpRoute;
  readonly targetHost: string;
  readonly targetPort: number;
  readonly proxyAuth: SshJumpProxyAuth;
  readonly connectMs?: number;
  readonly onFailure: () => void;
}

type ConnectRequest =
  | { readonly ok: false }
  | {
      readonly ok: true;
      readonly authority: string;
      readonly authorization: string | undefined;
    };

const MAX_HANDSHAKE_BYTES = 4096;
const MAX_HEADER_LINES = 12;

function targetSpec(host: string, port: number): string {
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

function validProxyAuth(value: unknown): value is SshJumpProxyAuth {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const auth = value as Record<string, unknown>;
  if (
    Object.keys(auth).some((key) => key !== 'username' && key !== 'password') ||
    typeof auth.username !== 'string' ||
    typeof auth.password !== 'string'
  )
    return false;
  return (
    /^[A-Za-z0-9_-]{1,64}$/.test(auth.username) &&
    /^[A-Za-z0-9_-]{32,255}$/.test(auth.password)
  );
}

/** Bounded HTTP/1.1 CONNECT parser for the native worker's proxy handshake.
 * Only the exact tunnel authority and Basic credential headers are admitted.
 */
function parseConnectRequest(bytes: Buffer): ConnectRequest {
  if (
    bytes.length < 4 ||
    bytes.length > MAX_HANDSHAKE_BYTES ||
    !bytes.subarray(bytes.length - 4).equals(Buffer.from('\r\n\r\n'))
  )
    return { ok: false };
  const text = bytes.toString('latin1');
  const lines = text.slice(0, -4).split('\r\n');
  if (lines.length < 1 || lines.length > MAX_HEADER_LINES + 1)
    return { ok: false };
  const first = lines[0];
  if (first === undefined) return { ok: false };
  const request = /^CONNECT ([^\s]+) HTTP\/1\.1$/.exec(first);
  const authority = request?.[1];
  if (!authority) return { ok: false };
  let host: string | undefined;
  let authorization: string | undefined;
  for (const line of lines.slice(1)) {
    const separator = line.indexOf(':');
    if (separator <= 0) return { ok: false };
    const name = line.slice(0, separator);
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return { ok: false };
    const value = line.slice(separator + 1).trim();
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))
      return { ok: false };
    switch (name.toLowerCase()) {
      case 'host':
        if (host !== undefined) return { ok: false };
        host = value;
        break;
      case 'proxy-authorization':
        if (authorization !== undefined) return { ok: false };
        authorization = value;
        break;
      default:
        return { ok: false };
    }
  }
  if (host !== authority) return { ok: false };
  return { ok: true, authority, authorization };
}

function sshEnvironment(): Record<string, string> {
  return Object.fromEntries(
    [
      'SystemRoot',
      'WINDIR',
      'PATH',
      'HOME',
      'USERPROFILE',
      'APPDATA',
      'LOCALAPPDATA',
      'TEMP',
      'TMP',
      'ComSpec',
      'SystemDrive',
      'HOMEDRIVE',
      'HOMEPATH',
      'ProgramData',
      'ProgramFiles',
      'ProgramFiles(x86)',
      'CommonProgramFiles',
      'CommonProgramFiles(x86)',
    ].flatMap((key) =>
      process.env[key] === undefined ? [] : [[key, process.env[key]!]],
    ),
  );
}

/**
 * One Node-owned SSH jump tunnel for one native worker connection.
 * OpenSSH strict host-key verification and key-only auth are enforced;
 * private key contents and target credentials never enter argv or env.
 *
 * The loopback listener is an HTTP CONNECT endpoint authenticated by a
 * per-session secret delivered only over the worker's private IPC. Foreign or
 * unauthenticated local clients are refused before OpenSSH is spawned.
 */
export class SshJumpTunnel {
  readonly #options: SshJumpTunnelOptions;
  readonly #expectedAuthority: string;
  readonly #expectedAuthorization: Buffer;
  #server: Server | undefined;
  #socket: Socket | undefined;
  #pending = new Set<Socket>();
  #child: ChildProcessWithoutNullStreams | undefined;
  #exited: Promise<void> | undefined;
  #closed = false;
  #failed = false;
  #accepted = false;
  #port = 0;

  constructor(options: SshJumpTunnelOptions) {
    if (!validProxyAuth(options.proxyAuth)) throw new Error('SSH_TUNNEL_AUTH');
    this.#options = options;
    this.#expectedAuthority = targetSpec(
      options.targetHost,
      options.targetPort,
    );
    this.#expectedAuthorization = Buffer.from(
      Buffer.from(
        `${options.proxyAuth.username}:${options.proxyAuth.password}`,
        'utf8',
      ).toString('base64'),
      'ascii',
    );
  }

  get port(): number {
    return this.#port;
  }

  async start(): Promise<number> {
    if (this.#server || this.#closed || this.#accepted)
      throw new Error('SSH_TUNNEL_STATE');
    await Promise.all([
      access(this.#options.route.identityFile, constants.R_OK),
      access(this.#options.route.knownHostsFile, constants.R_OK),
    ]);
    const server = createServer({ pauseOnConnect: true }, (socket) =>
      this.#admit(socket),
    );
    server.maxConnections = 32;
    this.#server = server;
    await new Promise<void>((resolve, reject) => {
      const failed = (error: Error) => {
        server.off('listening', listening);
        this.#markFailed();
        reject(error);
      };
      const listening = () => {
        server.off('error', failed);
        const address = server.address();
        if (!address || typeof address === 'string') {
          this.#markFailed();
          reject(new Error('SSH_TUNNEL_ADDRESS'));
          return;
        }
        this.#port = address.port;
        resolve();
      };
      server.once('error', failed);
      server.once('listening', listening);
      server.listen(0, '127.0.0.1');
    });
    server.on('error', () => this.#markFailed());
    return this.#port;
  }

  #markFailed(): void {
    if (this.#failed || this.#closed) return;
    this.#failed = true;
    this.#options.onFailure();
  }

  #arguments(): string[] {
    const route = this.#options.route;
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
    const connectSeconds = Math.max(
      1,
      Math.min(60, Math.ceil((this.#options.connectMs ?? 10000) / 1000)),
    );
    return [
      ...(route.sshExecutableArgs ?? []),
      '-F',
      nullDevice,
      '-i',
      route.identityFile,
      '-o',
      'IdentitiesOnly=yes',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      `UserKnownHostsFile="${route.knownHostsFile}"`,
      '-o',
      `GlobalKnownHostsFile=${nullDevice}`,
      '-o',
      'UpdateHostKeys=no',
      '-o',
      'ClearAllForwardings=yes',
      '-o',
      'PermitLocalCommand=no',
      '-o',
      'RequestTTY=no',
      '-o',
      'PreferredAuthentications=publickey',
      '-o',
      `ConnectTimeout=${connectSeconds}`,
      '-p',
      String(route.port),
      '-l',
      route.username,
      '-W',
      targetSpec(this.#options.targetHost, this.#options.targetPort),
      route.host,
    ];
  }

  #authorized(value: string): boolean {
    const match = /^Basic[ \t]+([A-Za-z0-9+/]+={0,2})$/i.exec(value);
    const encoded = match?.[1];
    if (!encoded) return false;
    const supplied = Buffer.from(encoded, 'ascii');
    return (
      supplied.length === this.#expectedAuthorization.length &&
      timingSafeEqual(supplied, this.#expectedAuthorization)
    );
  }

  #reject(socket: Socket, status: number, reason: string): void {
    if (socket.destroyed) return;
    const response =
      `HTTP/1.1 ${status} ${reason}\r\n` +
      'Content-Length: 0\r\n' +
      'Connection: close\r\n' +
      (status === 407
        ? 'Proxy-Authenticate: Basic realm="bridge-ssh"\r\n'
        : '') +
      '\r\n';
    try {
      socket.end(response);
    } catch {
      socket.destroy();
      return;
    }
    const timer = setTimeout(() => socket.destroy(), 250);
    timer.unref();
    socket.once('close', () => clearTimeout(timer));
  }

  #admit(socket: Socket): void {
    if (this.#closed || this.#accepted) {
      socket.destroy();
      return;
    }
    this.#pending.add(socket);
    let settled = false;
    let bytes = Buffer.alloc(0);
    socket.on('error', () => socket.destroy());
    socket.setTimeout(
      Math.min(2000, Math.max(250, this.#options.connectMs ?? 2000)),
      () => socket.destroy(),
    );
    socket.once('close', () => this.#pending.delete(socket));
    const fail = (status: number, reason: string) => {
      if (settled) return;
      settled = true;
      socket.off('data', onData);
      this.#reject(socket, status, reason);
    };
    const onData = (chunk: Buffer) => {
      if (settled) return;
      if (bytes.length + chunk.length > MAX_HANDSHAKE_BYTES) {
        fail(400, 'Bad Request');
        return;
      }
      bytes = bytes.length ? Buffer.concat([bytes, chunk]) : Buffer.from(chunk);
      const end = bytes.indexOf('\r\n\r\n');
      if (end < 0) return;
      if (end + 4 !== bytes.length) {
        fail(400, 'Bad Request');
        return;
      }
      const parsed = parseConnectRequest(bytes);
      bytes.fill(0);
      if (!parsed.ok) {
        fail(400, 'Bad Request');
        return;
      }
      if (parsed.authority !== this.#expectedAuthority) {
        fail(403, 'Forbidden');
        return;
      }
      if (!parsed.authorization || !this.#authorized(parsed.authorization)) {
        fail(407, 'Proxy Authentication Required');
        return;
      }
      if (this.#closed) {
        fail(403, 'Forbidden');
        return;
      }
      settled = true;
      socket.off('data', onData);
      socket.setTimeout(0);
      this.#pending.delete(socket);
      for (const pending of this.#pending) pending.destroy();
      this.#pending.clear();
      this.#accepted = true;
      this.#server?.close();
      this.#server = undefined;
      try {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      } catch {
        socket.destroy();
        this.#markFailed();
        return;
      }
      this.#startChild(socket);
    };
    socket.on('data', onData);
    socket.resume();
  }

  #startChild(socket: Socket): boolean {
    if (this.#closed) {
      socket.destroy();
      return false;
    }
    this.#socket = socket;
    socket.on('error', () => this.#child?.kill());
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(
        this.#options.route.sshExecutable ?? 'ssh',
        this.#arguments(),
        {
          env: sshEnvironment(),
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        },
      );
    } catch {
      socket.destroy();
      this.#markFailed();
      return false;
    }
    this.#child = child;
    this.#exited = new Promise<void>((resolve) => {
      child.once('close', () => {
        resolve();
      });
    });
    child.stderr.resume();
    child.on('error', () => {
      socket.destroy();
      this.#markFailed();
    });
    child.once('close', (code, signal) => {
      if (!this.#closed && (code !== 0 || signal !== null)) {
        socket.destroy();
        this.#markFailed();
      }
    });
    child.stdin.on('error', () => socket.destroy());
    socket.once('close', () => {
      if (!this.#closed && child.exitCode === null && child.signalCode === null)
        child.kill();
    });
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
    return true;
  }

  async close(): Promise<void> {
    if (this.#closed) {
      await this.#exited;
      return;
    }
    this.#closed = true;
    this.#expectedAuthorization.fill(0);
    this.#server?.close();
    this.#server = undefined;
    for (const pending of this.#pending) pending.destroy();
    this.#pending.clear();
    this.#socket?.destroy();
    this.#socket = undefined;
    const child = this.#child;
    this.#child = undefined;
    if (child && child.exitCode === null && child.signalCode === null) {
      child.stdin.end();
      child.kill();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        this.#exited ?? Promise.resolve(),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            if (child.exitCode === null && child.signalCode === null)
              child.kill('SIGKILL');
            resolve();
          }, 1000);
          timer.unref();
        }),
      ]);
      if (timer) clearTimeout(timer);
    } else if (this.#exited) {
      await this.#exited;
    }
  }
}
