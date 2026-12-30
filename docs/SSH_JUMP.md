# Policy-gated SSH jump transport

This additive Node transport lets an RDP session traverse an explicit OpenSSH
jump host, similar to a Remmina SSH tunnel, while keeping one native FreeRDP
worker per session and the existing private worker IPC. There is no worker wire
schema change; Node consumes the SSH route before CONFIGURE and uses the
worker's existing authenticated HTTP CONNECT proxy layer to reach the Node-owned
tunnel while preserving the original target host/port/server name.

## Session and host policy

Session configuration adds an optional `ssh` object:

```json
{
  "target": { "host": "10.0.2.15", "port": 3389 },
  "auth": { "username": "lab-user", "password": "..." },
  "ssh": { "host": "jump.example.test", "port": 22, "username": "jump-user" }
}
```

- `ssh.host` is a validated DNS name, dotted IPv4 or unbracketed IPv6 literal
  (1..253 bytes), never starting with `-`.
- `ssh.port` defaults to `22` and is bounded to `1..65535`.
- `ssh.username` is 1..256 bytes with no whitespace/control characters and
  never starts with `-`.
- `ssh` is refused unless the trusted host supplies
  `SessionConfigPolicy.sshJump` (or `SessionManagerOptions.sshJump` if present).
  The policy is never part of untrusted session JSON:
  - `allowedTargets`: 1..32 exact `{host, port?, username}` routes; config must
    match one target (host compared case-insensitively, default port 22, exact
    username).
  - `identityFile`: host-owned private key path (readable file checked before
    opening the tunnel).
  - `knownHostsFile`: host-owned strict `known_hosts` path (readable file
    checked before opening the tunnel).
  - `sshExecutable` / `sshExecutableArgs`: optional trusted host-only override
    for local wrappers/tests; default executable is `ssh` from the host PATH.
- `ssh` is refused with `gateway.enabled`, any non-null `proxy`,
  `auth.mode: 'restricted-admin'`, and with `target.preferIPv6` or
  `target.forceIpVersion` selected. It does not add arbitrary FreeRDP
  arguments, `ProxyCommand`, `LocalCommand`, command-line passwords/key
  contents or persistent profiles.

## Node-managed tunnel

`SshJumpTunnel` starts a single-use loopback TCP listener in Node and spawns
OpenSSH only after the owned worker proves possession of the per-session
256-bit token through a bounded HTTP CONNECT handshake. The token is generated
by Node for that attempt and delivered only through the worker's private
`SECRET` IPC message; it never enters argv, environment, logs, public config,
events or errors. The listener requires the exact original target authority,
a matching `Host` header and constant-time verification of `Basic` proxy
authorization, and rejects unauthenticated, wrong-token, wrong-target,
malformed, duplicate-header or oversized clients with `400`/`403`/`407` before
spawning OpenSSH or contacting the target. Rejected handshake sockets are
bounded and timed out without consuming the listener. On the first
authenticated request the listener closes, other pending handshakes are
destroyed, `200 Connection Established` is written, and only then is the
single OpenSSH child spawned and piped. OpenSSH is invoked as:

```text
ssh -F <null> -i <policy identityFile> -o IdentitiesOnly=yes
    -o BatchMode=yes -o StrictHostKeyChecking=yes
    -o UserKnownHostsFile="<policy knownHostsFile>"
    -o GlobalKnownHostsFile=<null> -o UpdateHostKeys=no
    -o ClearAllForwardings=yes -o PermitLocalCommand=no
    -o RequestTTY=no -o PreferredAuthentications=publickey
    -o ConnectTimeout=<bounded connectMs seconds> -p <ssh.port> -l <ssh.username>
    -W <original target host>:<original target port> <ssh.host>
```

Only bounded system/SSH environment variables are passed to the child; session
credentials, key contents and proxy/RDP secrets never enter argv or environment.
SSH stdout/stdin are piped to the owned worker connection; stderr is discarded
with a fixed failure result. No interactive password, keyboard-interactive,
agent-only fallback, host-key TOFU or user `~/.ssh/config` is used. Host-key or
process failure closes the tunnel and fails the worker closed with
`RDP_CONNECT_FAILED`; no direct target connection is attempted.

The worker keeps the original `target.host`, `target.port` and explicit
`target.serverName` and receives an internal Node-owned `127.0.0.1` HTTP proxy
endpoint plus the per-session Basic credential through the existing CONFIGURE
schema-17 proxy fields and private `SECRET` envelope. Existing strict/prompt
RDP certificate validation and the verified-peer observation therefore apply to
the original target identity/port without rewriting. The route requires worker
capabilities `rdpServerName`, `rdpProxy` and `rdpProxyAuth`; older/foundation
workers refuse with `RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET. SSH
jump is treated as a proxied route for peer-scope admission, and host printer
cache/spool or host port bindings are refused with
`RDP_SETTING_NOT_IMPLEMENTED`. The proxy credential is deleted from the Node
session config after delivery and wiped by the worker after connect settles.

Tunnel lifetime is joined to the single worker: graceful close, worker failure,
connection error and the changeover in `SessionManager` reconnect each close
their tunnel and start a fresh tunnel for a replacement worker. No SSH key,
password or tunnel state is persisted.

## Current limits

- One jump host only; multi-hop `ProxyJump` chains are not implemented.
- SSH authentication is host-policy private-key only; password,
  keyboard-interactive, certificate-file and agent-only policies are not
  exposed.
- Proxy/Gateway chaining, restricted-admin auth, target IP-family
  preference/force options and host printer/port bindings are mutually
  exclusive with SSH jump in this slice.
- The loopback listener is authenticated by the per-session token rather than
  by an OS-private Unix-socket/named-pipe transport; other local users can
  reach the loopback port but cannot authenticate, spawn OpenSSH or reach the
  target.
- Other SSH implementations and non-OpenSSH option semantics are not claimed.

## Verification evidence

- Config/policy unit tests are included in `tests/unit/config.test.mjs`;
  native-adapter policy/capability admission in
  `tests/unit/native-route-admission.test.mjs`.
- `tests/integration/ssh-jump.test.mjs` uses a deterministic fake OpenSSH stdio
  bridge over the linked Windows worker and TLS fixture: verifies strict
  host-key/key-only argv, no session-secret disclosure, certificate-prompt
  reachability through the tunnel, process-failure fail-closed with zero direct
  connections and empty runtime cleanup. Its separate isolation test verifies
  unauthenticated, wrong-token, wrong-target, malformed and oversized clients
  are rejected without spawning OpenSSH or contacting the target, while the
  valid per-session credential still opens exactly one tunnel.
- Live RC test against the RED OS 7.3 jump host (`127.0.0.1:2223`) forwarding
  to its own XRDP `10.0.2.15:3389` (not reachable directly from the host): the
  worker connected with exact certificate prompt/fingerprint verification,
  reported verified-peer port 3389, captured a 1024 x 768 JPEG frame, had no
  credentials in argv/env/logs or artifacts, and cleaned its runtime. A bad
  `known_hosts` file failed closed with `RDP_CONNECT_FAILED`, no prompt/frame
  and no direct connection.
- See [Iteration 516](ITERATION_516.md) for the live run and
  [Iteration 533](ITERATION_533.md) for the authenticated-ownership fix and its
  local/linked verification.

This is an additive unreleased transport; published `0.8.0` packages, tags and
release artifacts remain unchanged.
