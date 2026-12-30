# Iteration 533 - Authenticated SSH tunnel ownership and isolation

Pre-release security fix on `fix/ssh-tunnel-client-auth` (base `master`
`28eb6c4`). No native source, worker wire schema or published-artifact change;
the workspace remains **0.8.0** and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) is unchanged.

## Fix

`SshJumpTunnel` previously accepted the first TCP connection to its loopback
listener without proving that the client was the owned worker for this
session. Any local process that reached the ephemeral port first could consume
the single-use listener and start OpenSSH for the configured target.

- `WorkerProcess.connect()` now creates a fresh 256-bit per-session secret
  (delivered to the owned worker only through the existing private `SECRET`
  message) and configures the worker to reach the Node tunnel through the
  existing capability-gated HTTP CONNECT proxy route. No wire layout or
  capability bit was added.
- The loopback listener is now a bounded HTTP CONNECT endpoint. It requires an
  exact `CONNECT <original-target-host>:<port> HTTP/1.1` request, matching
  `Host`, and constant-time verification of the per-session Basic credential.
  Unauthenticated, wrong-token, wrong-target, malformed, duplicate-header and
  oversized clients receive a bounded `400`/`403`/`407` response and are
  closed **before** OpenSSH is spawned or any target connection is attempted.
  Rejected clients do not consume the listener; the owned worker can still
  authenticate afterwards.
- On the first authenticated request the listener closes, any other pending
  handshake sockets are destroyed, the `200 Connection Established` response is
  written, and only then is the single OpenSSH child spawned and piped.
  Pending handshakes have a bounded timeout and the listener has a bounded
  connection count; `close()` destroys pending sockets and wipes the expected
  authorization bytes.
- The single-connect reservation from Iteration 532 is applied immediately
  before the first actual await, after synchronous validation, so rejected
  appearance/IP capability calls still leave the worker retryable while
  concurrent calls still fail with `INVALID_STATE`.
- The original target host, port and server name are no longer rewritten to a
  loopback endpoint; the worker's existing HTTP CONNECT layer carries the
  tunnel while FreeRDP still validates the original RDP server identity.
  Verified-peer port normalization is no longer needed.
- SSH jump now explicitly requires `rdpServerName`, `rdpProxy` and
  `rdpProxyAuth`; older/foundation workers refuse with
  `RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET. Host
  printer/spool/port bindings remain refused. `restricted-admin` plus `ssh` is
  refused as an invalid session configuration because the native worker's
  restricted-admin transport cannot share an authenticated proxy route.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| Config/policy + native-adapter admission + direct tunnel isolation suite | **18 passed / 0 failed / 2 linked-only skips** | `build/ssh-auth-unit-isolation.log` |
| Additional focused regressions (performance/IP settings capability retry and worker connection reservation) | **37 passed / 0 failed / 2 linked-only skips** | `build/ssh-auth-focused-2.log` |
| Isolation test | Foreign/no-auth/wrong-token/wrong-target/malformed/oversized/early-data clients rejected with no SSH spawn, zero target connections and tunnel still available for the valid credential; valid CONNECT returns `200`, echoes bytes through the fake SSH target, closes listener and rejects a second connection; token absent from SSH argv | `build/ssh-auth-unit-isolation.log` |
| Linked worker SSH suite (`build/bundled`, Windows) | **3/3 passed**: direct isolation + strict-host-key/key-only TLS-fixture tunnel with certificate prompt and secret absence + OpenSSH process-failure fail-closed with zero direct target connections and empty runtime | `build/ssh-auth-linked-2.log` |
| Capability-admission regression | Missing `rdpServerName`, `rdpProxy` or `rdpProxyAuth` refuses before worker connect; restricted-admin + SSH refuses with `ConfigError` | `build/ssh-auth-unit-isolation.log` |
| Full workspace `pnpm check` (Windows canonical path, Node 24) | **1414 passed / 299 skipped / 0 failed / 0 cancelled**, 1713 tests | `build/iteration-533-pnpm-check.log` |

This linked test uses a deterministic fake OpenSSH stdio bridge and TLS
fixture; it is native worker + real socket integration, not a live bastion run.
The live RED OS 7.3 jump-host evidence from [Iteration 516](ITERATION_516.md)
predates this ownership fix and was not rerun here. No credentials or tunnel
tokens were printed, persisted or placed in argv/environment.
