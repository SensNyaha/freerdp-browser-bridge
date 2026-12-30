# Experimental native connection core

Bundled builds expose connectCore=true and usable browser rdp=false. Foundation
builds expose both as false. Compiled channels are not device capability claims.

Supported fields: target host/port, capability-gated certificate server name
(`target.serverName`) and
[IP-family preference/force](IP_SETTINGS.md); password username/domain; security auto/NLA/TLS;
strict/prompt certificate policy; minimum TLS 1.2/1.3 and capability-gated
OpenSSL TLS security level 0..5 (`security.tlsSecurityLevel`); explicit HTTP
CONNECT and SOCKS5 proxy routes with optional authentication; capability-gated
RDP Gateway routes (`gateway.enabled`, host/port, transport, same/separate
credentials or access token) over CONFIGURE schema 21 and private SECRET;
privileged policy-gated restricted-admin / pass-the-hash target
authentication (`auth.mode: 'restricted-admin'`, `auth.password` or 32-hex
`auth.passwordHash`) over CONFIGURE schema 22 and private SECRET; initial width/height/depth;
connect/TCP acknowledgement deadlines; [native video quality/FPS profiles](VIDEO_QUALITY.md)
and capability-gated [appearance/performance settings](RDP_PERFORMANCE_SETTINGS.md);
explicit dynamic-resolution opt-in for experimental Display Control IPC; and
capability-gated per-session FreeRDP diagnostic logging
(`diagnostics.freeRdpLogLevel`, `diagnostics.freeRdpLogFilters`), default OFF.
The Node `SessionManager` separately consumes optional
`timeouts.idleSessionMs` to close a connected session left without attachments;
it is stripped before worker CONFIGURE and is not a native FreeRDP timeout.
Recognized fields outside this slice fail
with RDP_SETTING_NOT_IMPLEMENTED, rather than being ignored. Legacy RDP security,
certificate ignore, TOFU, interactive auth replacement,
complete media/input acceptance, audio and files/devices remain pending.
RDP Gateway local configuration and credential handling pass local validation,
capability-gated schema-21 wire/IPC tests, private secret transport and linked
worker certificate-refusal, timeout and cancellation checks. Gateway and an
explicit proxy route are mutually exclusive; printer cache/spool and manager
reconnect refuse an enabled gateway. Live CON-02 verification now passes for
the named Windows Server 2022 RD Gateway profile over HTTP/NTLM with same and
separate gateway credentials, desktop frames, authentication failure, timeout,
cancellation and cleanup ([Iteration 545](ITERATION_545.md)); RPC transport,
live PAA access-token and wider Windows Server/domain profiles remain
unclaimed. The pinned FreeRDP 3.32.1 PAA access-token flow is implemented on
its HTTP/WebSocket RDG transport. Explicit HTTP CONNECT and SOCKS5 proxy routes
pass live verification through independently deployed Squid 6.14 and Dante
1.4.4 on
RED OS 7.3 for Linux-linked GCC 8.3.0 and bundled Windows workers, including
wrong-auth refusal without direct fallback, bounded timeout and secret absence
([Iteration 514](ITERATION_514.md)); other proxy products/versions remain
unclaimed.
Policy-gated SSH jump transport (`ssh.host/port/username` plus trusted
`SessionConfigPolicy.sshJump`/`SessionManagerOptions.sshJump`) is consumed in
Node before CONFIGURE; it opens one strict-host-key, key-only OpenSSH stdio
tunnel per owned worker, keeps the original target endpoint/server-name/TLS
validation, requires `rdpServerName`/`rdpProxy`/`rdpProxyAuth`, refuses
Gateway/proxy/restricted-admin/IP-family preferences and host printer/port
bindings, authenticates the worker through a per-session private-IPC secret on
its HTTP CONNECT endpoint before spawning OpenSSH, and cleans up with the
worker. No CONFIGURE/HELLO/wire layout changed. See
[SSH jump contract](SSH_JUMP.md) and [ADR-013](adr/ADR-013-ssh-jump-transport.md);
live RED OS jump-host verification is recorded in
[Iteration 516](ITERATION_516.md) and authenticated-ownership verification in
[Iteration 533](ITERATION_533.md).
Restricted-admin/pass-the-hash requires explicit trusted host policy
(`SessionConfigPolicy.restrictedAdmin === true`; `SessionManagerOptions.restrictedAdmin`
on the manager) and refuses omitted/false policy, enabled Gateway, any proxy,
TLS-only security and manager reconnect. Schema 22 inherits the schema-20 layout
without the Gateway block and appends the credential mode; SECRET carries only
the restricted-admin password or the 32 ASCII hex NT hash. Native settings map
to FreeRDP restricted-admin, console-session and NLA flags plus `PasswordHash`
for pass-the-hash, with both secrets redacted and wiped after connect settles.
Only restricted-admin Windows workers run WinPR SSPI (`WINPR_NATIVE_SSPI=0`)
with the bundled OpenSSL legacy provider
(`OPENSSL_MODULES=<worker executable directory>`) so NTLM/MD4 and the WinPR
password-hash path work; ordinary Windows workers retain native SSPI for normal
NLA/Windows Server compatibility (direct `WorkerProcess` callers select
restricted-admin via `start({ restrictedAdmin: true })`). Linux workers installed under
`<prefix>/bin` receive `OPENSSL_MODULES=<prefix>/lib/ossl-modules` only when
`legacy.so` is present and retain sanitized `HOME`; these non-secret
environment variables contain no credentials. Live Windows 10 RDP checks
against the Samba AD domain pass restricted-admin password/NT-hash logons for
domain and local administrators with nonblank desktop JPEG frames (including
explicit NLA and uppercase hashes) and reject wrong passwords/hashes with
`RDP_AUTHENTICATION_FAILED`; the target requires
`DisableRestrictedAdmin=0`. A non-admin domain account reaches the Windows
account-restriction screen (27,523-byte frame) and server logoff, not a
desktop. Linux-linked GCC 8.3.0 worker checks against the same target pass;
wider Windows Server/domain OS profiles remain open. Earlier 12,915-byte
frames in Iteration 512 were the initial blank framebuffer and are corrected in
[Iteration 513](ITERATION_513.md).
The Node `SessionManager` consumes opt-in `reconnect` settings before worker
CONFIGURE and performs bounded worker replacement with certificate recheck;
the reconnect policy adds no queued wire field, and schema decoding still
rejects unknown connection fields. See [session reconnect semantics](SESSION_API.md#worker-reconnect-policy).
`WorkerProcess.connect()` reserves its single connection attempt synchronously
before any await; concurrent or repeated calls fail with `INVALID_STATE` without
emitting a second `CONFIGURE` or `SECRET`.
The experimental JPEG and H.264 browser paths are documented in
[MEDIA_JPEG.md](MEDIA_JPEG.md) and [MEDIA_H264.md](MEDIA_H264.md).

The worker uses custom public client entry points with rdpClientContext at the
start of its bridge context. Windows networking initializes WinSock 2.2.
The RDP thread owns settings/connect/GDI work while IPC remains responsive to
heartbeat, shutdown and certificate decisions. A deadline aborts connection/
activation, including certificate waiting. Node bounds shutdown and force-kills
when cleanup exceeds its deadline.

Initial headless GDI/resize check dimensions before framebuffer allocation:
maximum 7680x4320. Classic paint revisions and bounded native JPEG capture are
implemented; a real XRDP image has rendered in the reference canvas at 1080p.
Independent cursor extraction/overlay and XRDP replay are implemented.
The modern GFX binding feeds these same GDI callbacks in synchronous DVC mode;
[GFX.md](GFX.md) records native fixture coverage, allocation guards and retained
decoder/scaling gaps. Actual negotiated GFX, browser resize and the complete
media gate remain pending.
The [native Display Control foundation](DISPLAY_CONTROL.md) now binds public
server caps and distinguishes sent layouts from actual desktop observations.
Bounded private IPC requests/results and Node WorkerProcess metadata are implemented;
actual XRDP negotiated and accepted a resized desktop and restoration with fresh IDRs.
Public control requests, attachment replay and browser resize acceptance remain
pending. Successful DesktopResize resets lazy encoders, including same-size
GFX resets, so the next AVC capture starts a fresh IDR chain.
AutoLogon is enabled for supplied credentials.

## Secrets and trust

Configuration follows HELLO over inherited private pipes. Password fields are
bounded to 4096 UTF-8 bytes each; CONFIGURE schema 21 uses the separate SECRET
message for a bounded gateway credential envelope up to 8196 bytes, and schema
22 uses it for a restricted-admin password (1..4096 bytes) or 32-byte ASCII
hex NT hash. Transport copies are overwritten in Node/native code. The current
FreeRDP target, gateway and restricted-admin credential settings are
overwritten/cleared after connect settles.
Upstream settings snapshots and immutable JS strings may retain copies until
freed; this is not a complete zeroization guarantee.

External certificate management prevents implicit trust from user known-host/
certificate override files. OpenSSL checks chain, validity, server purpose and
hostname/IP against its default trust store. Windows root-store integration and
deployment-managed CA provisioning require separate implementation/acceptance.

Gateway TLS is checked strictly against the configured gateway hostname/port
with `VERIFY_CERT_FLAG_GATEWAY | VERIFY_CERT_FLAG_LEGACY` and the same system
trust store. Gateway certificates are infrastructure trust only: they never
prompt and are not stored in the target persistent trust store. An untrusted,
expired, mismatched or unexpected host/port/flag gateway certificate fails
closed before any target connection. The target RDP certificate inside the
gateway tunnel retains the target host/server-name policy below.

Strict mode rejects failed validation. The native check refuses expired and
not-yet-valid certificates before any prompt or trust lookup, so those
failures cannot be persisted or accepted as a stored identity. Prompt sends a
challenge, SHA-256 fingerprint and bounded untrusted/hostname-mismatch flags.
A current control lease can answer certificate.response with
challenge/fingerprint/accept and optional `remember: true`. Decisions are
single-use and match the pending certificate. Detach revokes old-lease
authority; reattachment receives the prompt. The wait is bounded by 30 seconds
and by connectMs.

The trusted host may opt into a `CertificateTrustStore` (for example the
exported `DirectoryCertificateTrustStore`, a bounded private directory with
0600 files and atomic rename). `remember: true` requires `accept: true`, a
store, a worker advertising HELLO bit 26 `certificateValidity`, and a
name-valid prompt; it stores only the exact fingerprint keyed by canonical
target host/port and expected server name. Later prompt-mode sessions auto-accept
only an exact stored fingerprint with no hostname mismatch, auto-reject a
different fingerprint as `RDP_CERTIFICATE_CHANGED`, and auto-reject a
mismatched name as `RDP_CERTIFICATE_REJECTED`; no silent first-use trust is
created. `SessionManager.trustedFingerprint(target)` and
`forgetTrustedFingerprint(target)` inspect and remove trust; removal restores
the ordinary first-connection prompt path. Older workers without
`certificateValidity` continue session-only prompts and refuse remember. Store
failures map to fixed `CERTIFICATE_TRUST_FAILED`; invalid persistence requests
map to `CERTIFICATE_TRUST_REFUSED`.

```json
{"v":1,"type":"certificate.response","seq":1,"ts":1791400000123,"data":{"challenge":"1","fingerprint":"sha256:<64 lowercase hex digits>","accept":false}}
```

```json
{"v":1,"type":"certificate.response","seq":2,"ts":1791400000124,"data":{"challenge":"1","fingerprint":"sha256:<64 lowercase hex digits>","accept":true,"remember":true}}
```

Public failures use fixed messages. Numeric FreeRDP errors remain internal event
metadata; they are not copied to public session snapshots. FreeRDP diagnostic
logging is OFF by default.

## FreeRDP diagnostic logging

Opt-in `diagnostics.freeRdpLogLevel` accepts `OFF`, `FATAL`, `ERROR`, `WARN`,
`INFO`, `DEBUG` or `TRACE`; `diagnostics.freeRdpLogFilters` accepts at most 16
`logger.path:LEVEL` strings with the canonical grammar in
[PROTOCOL.md](../PROTOCOL.md#6-worker-ipc). Effective settings require a worker
advertising HELLO bit 134217728 `freeRdpLogging` and use CONFIGURE schema 20;
older workers refuse before CONFIGURE/SECRET with `RDP_SETTING_NOT_IMPLEMENTED`.
Default is `OFF`; explicit filters can enable selected FreeRDP loggers while the
root level stays `OFF`.

The worker installs the pinned WinPR callback appender once for its single
session and maps the root level and filters through `WLog_SetLogLevel` and
`WLog_AddStringLogFilters`. Records are written to private worker stderr as
`BRIDGE_LOG:<LEVEL>:<text>` only after native redaction. The native redactor
removes exact configured RDP password, proxy credentials and gateway
password/access-token bytes, truncates from
known secret-bearing key separators (case-insensitive with optional whitespace
or quote before `=`/`:`), replaces control/non-ASCII bytes and caps text at 512
bytes. Redaction is bounded best-effort, not a complete secret classifier; enable
`TRACE` only for explicit host diagnostics and never route logs to untrusted
shared output. Exact credential copies used for redaction are wiped when connect
settles; key-pattern redaction and configured logging remain active through the
connected session, and emission is disabled when the worker retires.

Node `WorkerProcess` discards all raw stderr text and accepts only bounded
printable-ASCII `BRIDGE_LOG` records (line max 768, text max 512). It optionally
delivers frozen `{ level, text }` entries to `WorkerOptions.onFreeRdpLog`.
`SessionManagerOptions.onFreeRdpLog` receives frozen `{ sessionId, level, text }`
entries for the active worker epoch; reconnect replacement logs use the same
session ID and retired-worker logs are ignored. Sink exceptions are isolated.
These host-only records never enter public session snapshots/events, metrics,
browser attachments or persistence.

For a terminal native `RDP_DISCONNECTED`, the Node adapter recognizes only the
pinned FreeRDP 3.32.1 ERRINFO values: idle/logon timeout, server/RPC-initiated
disconnect, server/user logoff, disconnection by another connection, server
denial/privilege refusal, fresh credentials required, server out-of-memory and
selected Windows session-component failures. They publish fixed
`RDP_SERVER_TIMEOUT`, `RDP_SERVER_DISCONNECT`, `RDP_SERVER_LOGOFF`,
`RDP_SESSION_REPLACED`, `RDP_SERVER_REJECTED`, `RDP_SERVER_FAILURE` or
`RDP_AUTHENTICATION_FAILED` failures. Other numeric values retain
`RDP_DISCONNECTED`; non-disconnect native failure classes are never reclassified.
The private state record and its numeric diagnostic are unchanged. This is a
selected-code mapping, not complete remote disconnect reason coverage; other
ERRINFO values and actual server-profile acceptance remain open.

The eleven pinned protocol-independent licensing ERRINFO values
`ERRINFO_LICENSE_INTERNAL` through `ERRINFO_LICENSE_NO_REMOTE_CONNECTIONS`
map to the fixed public `RDP_LICENSE_FAILURE` (502, retryable). Unknown values
remain `RDP_DISCONNECTED`. This identifies a licensing failure without exposing
the numeric reason; actual server emission remains a separate integration gate.

Selected pinned Connection Broker ERRINFO values map to established fixed
failures: `ERRINFO_CB_SESSION_ONLINE_VM_BOOT_TIMEOUT` to
`RDP_SERVER_TIMEOUT`; `ERRINFO_CB_CONNECTION_CANCELLED` to
`RDP_CONNECT_CANCELLED`; `ERRINFO_CB_DESTINATION_NOT_FOUND` and
`ERRINFO_CB_CONNECTION_ERROR_INVALID_SETTINGS` to `RDP_SERVER_REJECTED`; and
destination loading/redirection, VM wake/boot/DNS, unavailable pool and session
monitor failures to `RDP_SERVER_FAILURE`. The latter group represents broker
or target startup/availability failures; no native numeric reason is exposed.
Unknown broker values retain `RDP_DISCONNECTED`.

For a failed connection still classified `RDP_CONNECT_FAILED`, the adapter also
recognizes the pinned FreeRDP 3.32.1 CONNECT codes for insufficient privileges,
expired/required-change passwords, revoked accounts, disabled/expired/locked
accounts, logon failure, wrong password, access denied, account restriction,
logon-type refusal and missing credentials. Those become the existing fixed
`RDP_AUTHENTICATION_FAILED` public failure. Transport/TLS failures and unknown
CONNECT codes retain `RDP_CONNECT_FAILED`; the pinned
`ERRCONNECT_HYBRID_REQUIRED_BY_SERVER` is reported separately as
`RDP_SECURITY_MODE_REQUIRED`. No native error number is exposed. This is a
reviewed subset, not exhaustive authentication policy coverage.

## Hosting and tests

Opt in from a host with an identity hook and explicit browser Origins:

```ts
const worker = { workerPath, runtimeRoot };
await createSessionServer({
  worker, authenticate, allowedOrigins: ["https://your-ui.example"],
  sessions: { workerFactory: () => new NativeSessionWorker(worker) },
});
```

The CLI still denies protected routes without hosting authentication and does not
automatically enable this backend.

The lab runner reads authorized ignored files in .local-tests. Plaintext lab
credentials are an explicit AGENTS.md development exception with current-user
Windows ACL, not credential persistence in the service. Credentials never enter
worker argv/env/logs.

```sh
node scripts/test-xrdp-lab.mjs strict
node scripts/test-xrdp-lab.mjs inspect
node scripts/test-xrdp-lab.mjs connect sha256:<verified-fingerprint>
```

inspect obtains certificate metadata and closes. connect accepts only the supplied
fingerprint, checks activation/heartbeat after three seconds, and closes.
tests/integration/connection.test.mjs uses actual workers with a synthetic
RDP-negotiation/TLS endpoint, not a fake desktop. Actual XRDP evidence is separate
in ITERATION_004.md.

Connection publishes one terminal outcome after display callback unbind and owned
input/addin retirement. Cleanup failure promotes the selected outcome to protocol
failure before publication; it cannot produce closed followed by failed.
Ownership still retires on the RDP thread before context destruction. See
[Iteration 33](history/iterations/001-050.md#iteration-033) for lifecycle regression evidence and fault-injection
limits. This changes ordering/cleanup reporting, not the RWI1 wire layout.
