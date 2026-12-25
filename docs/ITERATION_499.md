# Iteration 499 - Bounded worker-replacement reconnect

Unreleased work on `feature/session-reconnect`. The workspace remains at
**0.7.0**. Opt-in `SessionCreate.reconnect` now drives a fresh C++ worker
replacement after a retryable transport/worker failure instead of leaving the
session failed immediately. This is a Node manager policy over the unchanged
native worker IPC schema; FreeRDP automatic reconnect cookies remain pending.

## Runtime contract

- `reconnect: { enabled, maxAttempts?, delayMs? }` is validated by the existing
  config schema and consumed by `SessionManager`. Defaults are
  `maxAttempts: 3` (0..10) and `delayMs: 1000` (0..60000). The worker does not
  receive the field; direct worker CONFIGURE still rejects unknown top-level
  fields.
- Retryable failures are transport/connection/server-disconnect or timeout and
  worker/start failures. Authentication, certificate, configuration, invalid
  state and other terminal failures fail immediately without spawning another
  worker. Disabled reconnect is stripped and keeps the ordinary single-worker
  failure path.
- On failure the manager transitions `reconnecting`, clears attach tokens,
  attachments, pending certificate/cursor/display/touch state and display/audio
  caches, unsubscribes the old worker listeners and erases its epoch. Old
  queued or in-flight input cannot be delivered to a replacement worker; an
  old lease or unused old token is rejected with `ATTACH_INVALID` after the
  new connection.
- The old worker is retired by joined bounded `close()`, with bounded
  `terminate()` fallback. Only after retirement is the replacement created with
  the same frozen worker limits, sanitized config and private credentials. The
  transition is `reconnecting -> connecting -> ...`; cumulative per-session
  attempts are bounded by `maxAttempts` and each delay by `delayMs`.
- Passwords and proxy credentials required for replacement live only as bounded
  in-memory `Buffer` copies, are restored as transient worker config strings,
  and are zero-filled on session cleanup/cancellation. No secret enters logs,
  metrics, argv, environment or persistence; the native worker still persists
  nothing.
- Certificate policy is re-run for every replacement worker. The trusted-host
  store is read again, a changed fingerprint fails `RDP_CERTIFICATE_CHANGED`,
  and prompt/wrong-name/expiry refusals keep their existing terminal behavior.
- Stateful/unsupported features refuse reconnect at creation with
  `RDP_SETTING_NOT_IMPLEMENTED`: Gateway, managed files/drives and spool,
  printers, serial/parallel host ports, clipboard, audio output/microphone,
  RemoteApp, smartcards/USB/camera/WebAuthn and channel selections. Plain
  desktop, cursor, media capture, certificate/TLS and explicit proxy routes may
  reconnect. Sibling sessions share no reconnect state and stay attached.
- Removing a session while a retry is pending cancels the timer immediately
  without closing an already-retired worker again; shutdown joins/cancels all
  active retirements within the existing bounded deadlines.

## Automated verification

| Check | Result | Local log |
| --- | --- | --- |
| Full workspace `pnpm check` | 1383 passed / 292 skipped / 0 failed, 1675 total (build/lint/format included) | 499-check.log |
| Linked Windows worker integration plus certificate/native failure/reconnect units | 33/33 passed (sequential, linked worker) | 499-node-targeted.log |
| Focused reconnect unit suite (11 cases: credentials/wiping, bounded attempts/delay, auth/cert refusal, old lease/queued input, joins/termination, factory/start duplicate failure, disabled, stateful/gateway refusal, cert trust recheck, sibling/cancel) | 11/11 passed | local node test output |

## Live Windows-linked-worker checks

The Windows linked worker (`build/spool-linked462/rdp-worker.exe`) and current
Node SDK ran through local SSH forwards to the lab XRDP guests. A local
controlled TCP relay dropped only the test connection and could block or hang
new connections while retries ran. Exact guest certificates were pinned in the
trust store; test logs contain only fixed JSON fields.

| VM / endpoint | Checks | Result | Evidence |
| --- | --- | --- | --- |
| Astra Linux 1.7.4 XRDP (`astra.astra`, SHA-256 `d6168...`) | Controlled transport loss + blocked retry + restored connect; old token/lease refusal; new worker PIDs; store re-read; JPEG before/after; bounded maxAttempts=2 connect-timeout exhaustion; independent second session alive | All passed; reconnect 400 ms, blocked retry count 2, 12915-byte JPEG before/after, second session 12915-byte JPEG before/after/after-A-close, empty runtime | `build/499-astra174-reconnect.log` |
| Astra Linux 1.7.5 XRDP (`astra`, SHA-256 `39c81...`) | Same four-phase transport-loss/recovery, bounded deadline, sibling and cleanup checks | All passed; reconnect 378 ms, blocked retry count 2, 12915-byte JPEG before/after, bounded failure in 1483 ms with exactly two retry connects, sibling JPEG 12915 bytes, empty runtime | `build/499-astra175-reconnect.log` |
| RED OS MUROM 7.3 XRDP (`XRDP`, SHA-256 `c42cb...`) | Same four-phase checks | All passed; reconnect 658 ms, blocked retry count 2, 12915/12917-byte JPEG before/after, bounded failure in 1426 ms with two retry connects, sibling JPEG 12915 bytes, empty runtime | `build/499-redos-reconnect.log` |

Each live recover phase also verified certificate-store reads increased from
initial connect to replacement connect with zero prompts, both worker PIDs
exited after close, a fresh media lease captured JPEG, and old tokens/leases
were refused after reconnect. Each bounded phase observed exactly
`maxAttempts=2` retry connects and ended in fixed `RDP_CONNECT_TIMEOUT` with
all worker PIDs gone and runtime directories empty. Sibling phases ran two
independent XRDP users/connections in one manager: dropping and reconnecting A
left B connected with unchanged worker PID and fresh JPEG frames, including
after A was closed.

One pre-existing expired-certificate integration assertion was also stabilized
by awaiting manager cleanup completion before checking the runtime directory;
the linked targeted suite then passed 33/33 sequentially.

The sibling harness used a temporary local guest account with the same lab
password (removed in cleanup) because default XRDP `Policy=Default` and
`AllowMultipleConnectionsPerSession=false` otherwise redirect a second
same-user connection into the first session; enabling multiple connections to
one Xorg session crashed xorgxrdp in the lab check, so it was not used.

## Remaining gaps

- CON-05 remains open for live authentication refusal. XRDP logs
  `AUTHFAIL` but presents an interactive login dialog while its RDP transport
  stays connected (the worker reports connected; no RDP error reaches the
  client), so it cannot provide the required remote authentication-refusal
  live case. The new `win10` VM has no reachable RDP listener and no verified
  credentials (a temporary NAT forwarding rule was removed after the probe
  timed out); linked/unit coverage verifies non-retryable
  `RDP_AUTHENTICATION_FAILED` manager behavior.
- Remote held-input release across hard transport loss is only contractually
  covered by old-lease refusal/queued-input suppression and explicit fresh reset;
  measured remote application readback remains under INPUT-03 rather than this
  iteration. FreeRDP auto-reconnect cookie handling also remains unimplemented.
- Native platform gates (exact RED OS GCC 11 build, packaging/consumer,
  hardware devices, wider Windows server profiles) remain unchanged and open.
