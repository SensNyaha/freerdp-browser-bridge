# Iteration 516 - Policy-gated SSH jump transport

Implementation work on `feature/ssh-jump` (base `master` `eaa7785`). The
workspace remains **0.8.0**; published npm packages, GitHub Releases, standalone
archives and the immutable private `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

This adds an explicit host-policy-gated SSH jump route, similar in use to a
Remmina SSH tunnel, while retaining one native FreeRDP worker per session and
the existing private worker IPC. It is Node-owned transport: no CONFIGURE or
HELLO wire layout changed.

## Contract

- Session JSON may select `ssh: { host, port?, username }` (port defaults 22).
  Untrusted session JSON cannot select key paths, known-hosts paths, SSH
  executable paths, options, ProxyCommand/LocalCommand or arbitrary argv.
- Trusted host policy `SessionConfigPolicy.sshJump` (or
  `SessionManagerOptions.sshJump`) contains exact `allowedTargets` (1..32
  canonical host/port/username routes), host-owned `identityFile`, strict
  `knownHostsFile` and optional trusted `sshExecutable`/`sshExecutableArgs`
  test-wrapper hooks. Omitted/mismatched/malformed policy is refused before
  worker startup with `INVALID_SESSION_CONFIG`.
- `ssh` is mutually exclusive with enabled Gateway, non-null proxy and target
  `preferIPv6`/`forceIpVersion`. The route requires worker capability
  `rdpServerName`; unsupported/older workers refuse with
  `RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET. Host printer
  cache/spool and host-port bindings are refused with `RDP_SETTING_NOT_IMPLEMENTED`.
- Node starts a single-use loopback listener for the owned worker; when the
  worker connects, the listener stops accepting and one OpenSSH child runs in
  stdio forwarding mode (`-W originalTarget:port`) with isolated config,
  key-only `PreferredAuthentications=publickey`, `BatchMode=yes`,
  `IdentitiesOnly=yes`, `StrictHostKeyChecking=yes`, policy
  `UserKnownHostsFile` (quoted for paths with spaces) and null
  `GlobalKnownHostsFile`. `ConnectTimeout` derives from bounded `connectMs`.
  Child environment is a bounded system SSH allowlist; session credentials,
  key contents and proxy/RDP secrets never enter argv or environment.
- The worker receives `127.0.0.1:<ephemeral>` as its TCP endpoint and
  `target.serverName = original serverName ?? original target host`, preserving
  existing strict/prompt RDP certificate validation. Verified-peer port is
  normalized back to the original target port. The route is treated as proxied
  for peer-scope admission; certificate trust keys remain the original target
  identity.
- SSH process/listener failure closes the tunnel and fails closed
  (`RDP_CONNECT_FAILED`, with no direct target connection attempt). Tunnel close
  is joined with worker close/failure/cleanup; `SessionManager` reconnect opens
  a fresh tunnel for a replacement worker. No profile or key/tunnel state is
  persisted.

## Implementation

- `packages/config/src/index.ts`: additive `ssh` config schema, `SshJumpPolicy`
  / `SshJumpRoute` types, strict policy validation and route allowlisting.
- `packages/node-bridge/src/ssh-jump.ts`: `SshJumpTunnel` single-connection
  loopback listener, isolated OpenSSH argument/env construction, stdio piping,
  fail-closed failure handling and bounded close.
- `packages/node-bridge/src/index.ts`: Node-only target rewrite/restoration
  around worker connection, capability admission, peer-port normalization,
  failure cleanup and worker-close tunnel cleanup.
- `packages/node-bridge/src/session-manager.ts`: `SessionManagerOptions.sshJump`
  validation and policy propagation.
- `packages/node-bridge/src/native-session.ts`: early policy admission and
  `rdpServerName`/binding refusals.
- `tests/unit/config.test.mjs`, `tests/unit/native-route-admission.test.mjs`,
  `tests/integration/ssh-jump.test.mjs`: policy/config allowlist and refusal
  boundaries, adapter policy/capability admission, deterministic fake-OpenSSH
  linked TLS-fixture tests and fail-closed process-failure coverage.

## Live verification

A temporary Ed25519 lab key was installed for the RED OS 7.3 guest (`sens`) and
used only from Git-ignored `.local-tests/ssh-jump/` files; the strict
`known_hosts` entry pinned `[127.0.0.1]:2223` from the live SSH transport. The
Windows bundled worker on the host connected through the SSH jump host
`127.0.0.1:2223` with `-W 10.0.2.15:3389` (the target was not directly
reachable from the host: `directReachable: false`). It authenticated to RED OS
XRDP, received the expected certificate prompt
`sha256:c42cb8b81ab8e14f92b55d89d25492f6f1cb3ff3bcc36283f9571fa38a6f5d95`,
reported normalized verified-peer port `3389`, captured a 1024 x 768 JPEG
frame (12,915/12,917 bytes), had no credentials in argv/environment/logs or
outcomes, and left an empty runtime (`build/ssh-jump-live-success.log`).
A wrong `known_hosts` file failed closed with `RDP_CONNECT_FAILED`, no prompt,
no frame, no direct connection and empty runtime
(`build/ssh-jump-live-bad-host-key.log`). The lab key line/path was removed
after verification.

## Checks

| Check | Result | Evidence |
| --- | --- | --- |
| Focused config/policy unit tests | **11/11 passed** | `build/ssh-unit-config.log` |
| Native-adapter policy/capability + config unit tests | **17/17 passed** | `build/ssh-unit.log` |
| Linked fake-OpenSSH tunnel TLS-fixture tests (`build/bundled`) | **2/2 passed** | `build/ssh-integration.log` |
| Live SSH jump success + bad-host-key fail-closed | both exit 0, assertions passed | `build/ssh-jump-live-success.log`, `build/ssh-jump-live-bad-host-key.log` |
| Full workspace `pnpm check` (canonical Windows path, Node 24; version, READMEs, build, lint, format, tests) | **1411 passed / 298 skipped / 0 failed / 0 cancelled**, 1709 total | `build/ssh-pnpm-check.log` |
| Native CTest (unchanged native sources) | **36/36 foundation and 56/56 bundled passed** | `build/ssh-native-ctest-foundation.log`, `build/ssh-native-ctest-bundled.log` |

## Remaining scope

- One jump host/public-key auth only; multi-hop chains, agent/password/certificate
  auth, proxy/gateway chaining and SSH jump platform matrix beyond Windows
  worker + OpenSSH RED OS jump host remain open.
- Existing open gates (CON-02 live Gateway, Windows Server profiles, CON-06/07,
  audio/device/printer, remaining GFX/INPUT/FILE/CLIP, SYS-01..07, DVC/RDPEI/secret
  hardening, optional Stage 11) remain tracked in `TODO.md` and
  `docs/V1_ACCEPTANCE_MATRIX.md`.
