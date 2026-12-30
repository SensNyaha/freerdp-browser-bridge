# Session API implementation — Stage 2

The session registry and HTTP/WebSocket boundary are implemented. The Stage 2 gate
uses an explicitly injected fake connection backend; it does not establish RDP sessions.
The native process supervisor is tested separately with real C++ workers.

Native RDP terminal failures use fixed public messages. Selected pinned FreeRDP
server reasons map to `RDP_SERVER_TIMEOUT` (504), `RDP_SERVER_LOGOFF` (502),
`RDP_SESSION_REPLACED` (502), `RDP_SERVER_DISCONNECT` (502),
`RDP_SERVER_REJECTED` (502),
`RDP_SERVER_FAILURE` (502), `RDP_SECURITY_MODE_REQUIRED` (502) or the existing
`RDP_AUTHENTICATION_FAILED` (502). Pinned licensing ERRINFO values map to
`RDP_LICENSE_FAILURE` (502); unknown reasons remain `RDP_DISCONNECTED`.
Each error exposes only its stable code, status, fixed message and retryability.
Numeric FreeRDP diagnostics are not included. These selected mappings have unit
coverage; full remote reason/server-profile acceptance remains open. [Connection contract](CONNECTION_CORE.md),
[server reason evidence](history/iterations/301-350.md#iteration-338), [NLA-required evidence](history/iterations/301-350.md#iteration-345),
[public error evidence](history/iterations/301-350.md#iteration-335).

An optional trusted-host [worker RSS policy](WORKER_MEMORY_POLICY.md) adds fixed
native-backend failures `WORKER_MEMORY_LIMIT` (503, not retryable) and
`WORKER_RESOURCE_UNAVAILABLE` (503, retryable). It is disabled by default and
adds no public session-create fields. Public errors expose no sample/PID/OS
diagnostics. Full resource/connected acceptance remains separate.

The optional trusted Windows/Linux host [CPU policy](WORKER_CPU_POLICY.md) additionally
preserves `WORKER_CPU_LIMIT` (503, not retryable), with the fixed message
`Session worker CPU policy exceeded`. It uses the existing failure envelope;
there is no public create-policy field or wire layout change. Existing bundled
Release helpers are not CPU-enabled; the policy is verified with the current
Debug foundation and separately built current Release helpers. Existing
production artifacts/defaults are unchanged. Broader CPU/connected acceptance
remains separate.

The [native resource composition test](history/iterations/301-350.md#iteration-317) additionally verifies
an actual linked worker's OS RSS breach at a synthetic TLS certificate wait.
The native adapter preserves the exact memory failure; the manager retires
tokens and releases capacity after joined adapter close. The local TLS peer
does not implement a desktop. The same iteration's restored Windows lab run
also passes the named connected native-adapter/manager memory-failure, lease
and joined cleanup slice. Broader public resource profiles and connected sibling
isolation remain separate gates; the named public RSS slice is recorded below.

The [public native/TLS regression](history/iterations/301-350.md#iteration-318) also verifies actual
HTTP/control/media sockets while the synthetic certificate prompt is pending.
An OS RSS breach emits one fixed control error and closes both channels with
1000 / `session terminal`. GET retains HTTP 200 with the failed snapshot;
new tokens return 409 and a previously unused token cannot upgrade (401).
Native close/PID/runtime cleanup and known-value diagnostic redaction pass.
This peer does not implement a desktop; the separate connected public RSS
control follows below. Other resource/soak gates remain open.

The [connected Windows public RSS control](history/iterations/301-350.md#iteration-319) additionally
receives actual 1080p JPEG over media WS before sampling and observes the same
fixed error, terminal control/media closure, failed GET snapshot and token
retirement after an actual connected RSS breach. It uses a Node ACK receiver,
not browser rendering. This accepts the named connected memory-error transport
slice; the separate CPU failure control follows below. Connected siblings and
complete resource/soak acceptance remain open.

The [connected public CPU control](history/iterations/301-350.md#iteration-320) separately passes actual
Windows counter growth and bounded local IPC load after the first connected
baseline/public JPEG. Exactly one WORKER_CPU_LIMIT reaches control, both
channels close, GET retains the fixed failed snapshot and attach authority
retires with joined native/query/runtime cleanup. RSS default behavior passes
again. This is the named failure transport slice; complete CPU budgets,
connected siblings, browser terminal display, OS-failure and soak remain open.

## Hosting and authorization

createSessionServer accepts a trusted authenticate hook and explicit allowedOrigins.
The hook supplies the principal; request bodies cannot select an owner. The default
loopback CLI has no identity provider and denies protected routes with 401.
Without a connection backend, authenticated creation returns RDP_NOT_IMPLEMENTED (501).

Protected routes are POST /v1/sessions, GET/DELETE /v1/sessions/:id,
POST /v1/sessions/:id/attach-token and GET /metrics. Lookups are owner scoped;
foreign and unknown IDs produce the same 404. Health/build endpoints remain available.
Responses use Cache-Control: no-store.

Creation returns a snapshot and newly issued control/media attach credentials.
These are fresh server credentials, not echoes of supplied passwords or tokens.
This implements SPECIFICATION section 2.1 and interprets PROTOCOL section 2's
non-echo requirement as applying to caller-supplied secrets.

## Attach and bounds

Upgrades require an allowlisted Origin, subprotocol freerdp-bridge-v1,
and a channel-scoped single-use token. Authorization Bearer is preferred;
query tokens are supported without logging URLs. Cookies, ambiguous token sources,
extra query fields and replay are rejected.

IDs use 128 random bits; tokens use 256 random bits. Only SHA-256 digests are retained.
Default TTL is 60 seconds, maximum 300 seconds; at most four outstanding tokens per
session. One attachment per channel is supported. Detach does not close the session.

Default active limits are 32 globally and four per principal. Creation rate is five
per minute per principal and IP, with at most 1024 rate keys. Terminal retention is
bounded at 64 snapshots/five minutes. Worker startup/graceful-cleanup deadlines are
10 seconds/two seconds. After graceful failure/timeout the registry calls forced
termination. A trusted backend may return a termination-completion promise; the
registry retains active capacity while awaiting it for a separate bounded
`terminationTimeoutMs` (default two seconds). Thus cleanup has at most two phases
of two seconds, excluding event-loop scheduling. Legacy void termination gives
no completion guarantee. Rejected/hung termination is bounded and cannot expose
backend diagnostics; that fallback does not prove physical resource retirement.
An unconfirmed cleanup keeps its global/per-principal active reservation even
after the bounded close wait returns a logically `closed` snapshot. A fulfilled
graceful-close or forced-retirement completion releases that reservation once,
including a late completion after the waiting deadline. Rejection, a `void` /
non-promise termination return, or elapsed time alone is not retirement proof.
The retention sweep preserves these owned entries, bounded by admission limits;
`statistics().active` counts owned reservations rather than connected desktops.
This supersedes the historical deadline-release fallback in
[iteration 56](history/iterations/051-100.md#iteration-056). [Current controls](history/iterations/351-400.md#iteration-384).
Trusted-host `startupTimeoutMs`, `shutdownTimeoutMs` and `terminationTimeoutMs`
accept integer milliseconds from 1 through 2,147,483,647. The constructor refuses
larger values before starting the sweep timer or creating a worker: Node would
otherwise shorten an overflowing delay to one millisecond. Default budgets are
unchanged. [Admission and runtime control](history/iterations/351-400.md#iteration-382).
While the backend `start()` promise is pending, startup also owns a monotonic
absolute deadline. It is checked before backend invocation, before accepting
worker state callbacks and after completion, so a delayed timer callback cannot
admit late startup success. Expiry reports the existing `WORKER_START_TIMEOUT`
and uses normal abort/cleanup. Completion retires this startup-only deadline;
later connection progress keeps its separate existing lifecycle/transport rules.
[Stall, boundary and native lifecycle controls](history/iterations/351-400.md#iteration-383).
HTTP bodies are limited to 64 KiB; control records to 4 KiB, output
backlog to 64 KiB and all messages to 256 per second, with at most 32 non-input
commands per second. Socket/upgrade counts are bounded. Experimental connected
control input and its queue/release contract are documented in [INPUT.md](INPUT.md).

An additional native lifecycle test uses an explicit test-only registry adapter
with **40 global / 20 per-principal** limits and `framed-pipes` workers. It
verifies pre-factory overflow refusal, ten-slot replacement, heartbeat and joined
cleanup without CONFIGURE/SECRET/CONNECT or an RDP-connected state. This is
separate from the Linux packet addon's fixed 32-pair capacity and production
RDP/backend/resource acceptance. [Evidence](history/iterations/251-300.md#iteration-291).

A separate three-session native framed fixture force-terminates one owned C++
worker, observes its structured `WORKER_FAILED` state and joined slot/runtime
release, then starts a replacement while the two siblings keep heartbeat.
This remains unconnected lifecycle evidence through the test-only adapter,
separate from connected RDP/resource/soak acceptance. [Evidence](history/iterations/251-300.md#iteration-292).

Control currently emits state/error events and supports session.detach.
Native-backend control attachments now support certificate.prompt and certificate.response;
reattachment receives the pending prompt. certificate.response accepts optional
`remember: true` (only with `accept: true`) when `SessionManager` has a trusted
`certificateTrust` store and the worker advertises `certificateValidity`.
Persistence is keyed by canonical target host/port and expected certificate
name; stored matches auto-accept on reconnect, changed fingerprints fail with
`RDP_CERTIFICATE_CHANGED`, wrong-name or expired certificates are rejected
without a prompt, and invalid persistence fails with
`CERTIFICATE_TRUST_REFUSED`/`CERTIFICATE_TRUST_FAILED`. Use
`trustedFingerprint(target)` and `forgetTrustedFingerprint(target)` on the
manager; forgotten trust restores the ordinary prompt path. Interactive auth
responses remain unimplemented.

## Worker reconnect policy

`SessionCreate.reconnect` accepts `enabled` plus optional `maxAttempts`
(0..10, default 3) and `delayMs` (0..60000, default 1000). The manager consumes
this setting before worker startup; it is never forwarded as an unknown FreeRDP
field. When enabled, retryable transport, connect, server-disconnect/timeout or
worker/start failures transition through `reconnecting` and `connecting`
while a fresh worker replaces the failed one. Retryable codes are limited to the
documented transport/worker set; authentication, certificate, configuration and
other terminal failures fail immediately without retry. Attempts are cumulative
for the session, each replacement is delayed by `delayMs`, and each worker
start/connect retains the configured startup and connection deadlines. Exhausting
the attempts or a non-retryable failure produces the normal fixed failed snapshot
and cleanup.

Before retirement the manager invalidates all attach tokens and current
attachments, clears pending certificate/cursor/display/touch state and stops old
queued or in-flight input from reaching a replacement worker. The old worker is
joined by bounded graceful close, falling back to bounded termination; only then
is the fresh worker created. A replacement must re-run certificate policy and
trusted-host lookup before connecting, receives the same sanitized configuration
and frozen worker limits, and uses newly minted attach tokens. Old tokens and old
leases are refused, and clients reattach after observing the new state.

Passwords and proxy credentials needed for replacement are held only as bounded
in-memory byte buffers in the manager, restored per private worker start and
zero-filled when reconnect or session cleanup runs; no credential enters logs,
metrics, persistence, argv or environment. The manager refuses reconnect for
stateful or unsupported features at session creation with
`RDP_SETTING_NOT_IMPLEMENTED`: enabled Gateway routes, restricted-admin /
pass-the-hash target authentication (credentials are not retained for
replacement), managed files/drives (including spool),
printers, serial/parallel ports, clipboard, audio output/microphone, RemoteApp,
smartcards/USB/camera/WebAuthn and channel selections. Plain desktop, cursor,
media capture, certificate/TLS settings, proxy routes and policy-gated SSH jump
routes can reconnect; SSH jump starts a fresh tunnel for each replacement worker.
The native worker still persists nothing and a fresh worker receives no old lease.

## SSH jump transport

`ssh: { host, port?, username }` selects one explicit jump host only when the
trusted host supplies `SessionConfigPolicy.sshJump` (or
`SessionManagerOptions.sshJump`) with an exact allowed target, host-owned
private key file and strict `known_hosts` file. Untrusted session JSON can never
supply key paths or known-host files. Gateway, proxy, restricted-admin, target
IP-family preference/force and host printer/port bindings are refused; policy
admission is checked before worker startup and older workers lacking
`rdpServerName`/`rdpProxy`/`rdpProxyAuth` are refused with
`RDP_SETTING_NOT_IMPLEMENTED`. Node opens a single-use authenticated loopback
HTTP CONNECT tunnel (per-session token delivered only through private worker
IPC), runs OpenSSH key-only strict host-key verification (`-W` stdio mode,
isolated config/known-hosts, no TTY/local commands/forwardings) and preserves
the original worker target endpoint, server name and TLS validation. The tunnel
is closed with worker shutdown/failure/reconnect; no SSH key or tunnel state is
persisted and no session credential enters SSH argv or environment. One jump
host/public-key auth only; multi-hop chains, agent/password auth and
proxy/gateway chaining remain outside this slice. See
[SSH jump](SSH_JUMP.md) and [ADR-013](adr/ADR-013-ssh-jump-transport.md).

## Local RDP Gateway route

`gateway.enabled` selects an explicit RDP Gateway route (host, port default
443, transport `auto`/`http`/`rpc`) with same target credentials, separate
gateway username/password or an access token. `validateSessionConfig` enforces
the field and credential-mode rules before worker startup; Gateway is mutually
exclusive with an explicit proxy, and enabled Gateway is refused with host
printer cache/spool or reconnect. The worker advertises `rdpGateway` in HELLO
and `--capabilities`; older workers are refused with
`RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET. Gateway secrets travel
only in the private SECRET message, are redacted from FreeRDP logs and never
enter argv, environment, public errors or metrics. Gateway TLS is strictly
verified against the configured gateway host/port; target certificate policy
still applies to the RDP server inside the tunnel. Local schema/config/wire,
private IPC, certificate-refusal, timeout and cancellation checks pass; live
connection through a real Windows Server 2022 RD Gateway (HTTP/NTLM, same and
separate gateway credentials, desktop frames, authentication failure, timeout,
cancellation and cleanup) now passes for the named profile in
[Iteration 545](ITERATION_545.md). RPC transport, live PAA access-token and
wider profiles remain unclaimed.
See [connection core](CONNECTION_CORE.md) and [PROTOCOL](../PROTOCOL.md).

## Restricted-admin and pass-the-hash target authentication

`auth.mode: 'restricted-admin'` supports password (`auth.password`) or
pass-the-hash (`auth.passwordHash`, exactly 32 ASCII hex characters with
`auth.password` omitted) only when the host supplies an explicit
`restrictedAdmin: true` policy (`SessionConfigPolicy` to
`validateSessionConfig`/`WorkerProcess.connect`, or
`SessionManagerOptions.restrictedAdmin`). Untrusted session JSON, omitted or
false policy, conflicting credential combinations, enabled Gateway, any proxy
and TLS-only security are refused before worker startup. `SessionManager` also
refuses reconnect for these configurations so credentials are not retained for
worker replacement. The worker advertises `rdpRestrictedAdmin` in HELLO and
`--capabilities` (extension bit 536870912); older workers are refused with
`RDP_SETTING_NOT_IMPLEMENTED`. CONFIGURE schema 22 carries only the credential
mode; the password or NT hash travels only in the private SECRET message, is
redacted from native logs and wiped after connect settles. There is no
argv/environment/error/metric disclosure. Ordinary Windows workers keep native
SSPI; only restricted-admin workers set WinPR SSPI and the bundled legacy
provider path through non-secret sanitized environment variables
(`WINPR_NATIVE_SSPI=0`, `OPENSSL_MODULES=<worker directory>`). `NativeSessionWorker`
passes that mode automatically; direct `WorkerProcess` callers must start with
`start({ restrictedAdmin: true })` before a restricted-admin Windows connection
(otherwise connect refuses with `RDP_SETTING_NOT_IMPLEMENTED`). Linux workers
set `OPENSSL_MODULES=<prefix>/lib/ossl-modules` only when the installed
`legacy.so` exists and retain `HOME` for FreeRDP settings. Live verification
against a Windows 10 target joined to a Samba AD domain passes both
restricted-admin password and NT-hash modes for a domain administrator (including
explicit NLA and uppercase hashes) and a local administrator, with stable
nonblank desktop JPEG frames; wrong secrets end `RDP_AUTHENTICATION_FAILED`.
The target must allow Restricted Admin mode
(`HKLM\SYSTEM\CurrentControlSet\Control\Lsa\DisableRestrictedAdmin` DWORD 0); a
non-admin domain user reaches a Windows account-restriction screen (27,523-byte
frame) and is logged off by the server (native error 65548), not a desktop.
Linux-linked GCC 8.3.0 worker verification against the same Windows 10 target
passes the named modes with secrets absent from argv/environment/logs/outcomes
and cleaned runtimes. Iteration 512's 12,915-byte frame was the initial blank
framebuffer and is superseded by [Iteration 513](ITERATION_513.md); wider
Windows Server/domain OS profiles remain open. See
[connection core](CONNECTION_CORE.md) and [PROTOCOL](../PROTOCOL.md).

Live checks on Astra Linux 1.7.4/1.7.5 and RED OS 7.3 XRDP cover controlled
transport loss/restore, failed retry connects, bounded timeout exhaustion,
certificate-store recheck, new worker PIDs, old-token/lease refusal, fresh JPEG
and sibling-session survival with empty-runtime cleanup. Post-render explicit
reset release of inherited modifiers/buttons now passes on exact Astra Linux
1.7.5 and RED OS 7.3 XRDP ([Iteration 501](ITERATION_501.md)); legacy Astra
Linux 1.7.4 XRDP 0.9.21.1 aborts on input and is not counted. Live
authentication refusal now passes on the Windows 10 RDP lab target with
nonblank desktop evidence: correct credentials reached a stable 109,743-byte
desktop frame, a wrong password ended `RDP_AUTHENTICATION_FAILED` (native
error 131092) with one certificate prompt and empty-runtime cleanup, and a
second live session stayed connected with the same nonblank desktop frame
re-captured after the refusal and after the failed session closed
([Iteration 513](ITERATION_513.md); Iteration 512's 12,915-byte frames were the
blank initial framebuffer). Manager/linked tests cover fixed non-retryable
authentication refusal.

## Idle session timeout

`timeouts.idleSessionMs` accepts an integer 1000..86400000 or `null`
(disabled), defaulting to disabled. The manager consumes and strips this field
before worker startup; direct worker connection calls still reject it as
unsupported rather than silently ignoring a recognized field. While a session is
`connected` with zero active `control` and `media` attachments, the manager
runs one unref'd timer for this interval. Expiry transitions
`closing -> closed` and uses the ordinary joined worker close/force-termination
cleanup without emitting `session.error`.

Attaching either channel cancels the timer. Releasing the last attachment while
connected starts a fresh full interval; releasing one of two channels starts
none. Connecting, awaiting-user, reconnecting, failed and closed states do not
run the timer. A replacement worker reconnects and then starts a fresh interval
if no lease is attached. Explicit close, failure and shutdown cancel pending
timers, so they cannot close a retained snapshot or a second worker. Idle
closure is host-side attachment inactivity, not a measurement of remote keyboard
activity and not a server-side RDP idle policy.

Opt-in native media attachments support bounded H.264/JPEG negotiation, RWB1 records,
render credit and decoder-reset recovery described in MEDIA_H264.md and MEDIA_JPEG.md.
Cursor shapes use an optional independent media stream, with position/visibility
on control; attachment replays current state. See [cursor contract](CURSOR.md).
Experimental opt-in Display Control now forwards server-observed state to both
attachments and accepts resize only from the current control lease. One bounded
reservation drains earlier input, resets tracking and pauses new non-reset input;
detach does not transfer request authority. Transmitted media ACK credit survives
resize and the next epoch forces config/IDR. See [public wire contract](../PROTOCOL.md#experimental-display-control-v1-additive-extension)
and [Display Control limits](DISPLAY_CONTROL.md).
Experimental basic input is described in [INPUT.md](INPUT.md). Audio and full
usable-desktop capability remain unimplemented; fake backends do not imply
actual RDP/media support. Cursor records do not contribute to video credit metrics.

## Per-session FreeRDP diagnostic logging

Optional `diagnostics.freeRdpLogLevel` (`OFF`..`TRACE`) and
`diagnostics.freeRdpLogFilters` (at most 16 canonical `logger.path:LEVEL`
strings) select bounded worker FreeRDP diagnostics. Default is `OFF`; an
explicit `OFF` or nonempty filter still requires a worker advertising
`freeRdpLogging`. Older workers refuse with `RDP_SETTING_NOT_IMPLEMENTED`
before CONFIGURE/SECRET; empty diagnostics are omitted without requiring it.

`WorkerOptions.onFreeRdpLog(entry)` is an optional per-worker host sink receiving
frozen `{ level, text }` records parsed from the capped private stderr channel.
`SessionManagerOptions.onFreeRdpLog(entry)` is an optional manager-level host
sink receiving frozen `{ sessionId, level, text }` records for the active worker
epoch; reconnect replacement logs keep the session ID and stale old-worker logs
are ignored. Sink exceptions never alter session or worker state. Native
redaction removes exact configured passwords/proxy credentials and truncates
known secret-bearing keys before emission; it is bounded best-effort, not a
complete secret classifier. Raw worker stderr is discarded. These records are
never persisted by the bridge and never enter public snapshots, session events,
metrics or browser attachments. Live remote-server coverage is recorded in the
iteration evidence; broader server profiles remain open under CON-06.

## Backend and diagnostics

Prepared clipboard control-lease methods now require explicit policy and backend
read/write/revoke/source hooks. Immediate revocation, finite drain/native ACK and
late-content wiping are described in [CLIPBOARD_SESSION.md](CLIPBOARD_SESSION.md).
Only known scalar source fields reach metadata; fixed `CLIPBOARD_FAILED` fails
unsafe ownership, and `CLIPBOARD_NOT_IMPLEMENTED` refuses an absent backend.
Server control clipboard commands/credit are now implemented for explicit backend
hooks in [CLIPBOARD_CONTROL.md](CLIPBOARD_CONTROL.md). Native selection now requires
a matching numeric item reservation plus both clipboard HELLO capabilities;
missing reservations refuse before spawn, old peers before CONFIGURE/SECRET.
The [explicit reference browser client](CLIPBOARD_BROWSER.md) now passes scoped
Edge/fake-RDP fixtures; actual remote/browser/OS clipboard acceptance remains open.
Worker factories now receive frozen numeric `SessionWorkerLimits`, without
credentials/configuration references, to reserve explicit per-item IPC capacity.
[Reservation and prepared chunk format](CLIPBOARD_CHUNKS.md).

Iteration 116 prepares media-lease microphone methods bound to both current
control and media identities, with immediate revocation and observed native
epoch retirement before transfer. It introduces no socket/capture activation;
normal native creation still refuses non-off input. Fake-manager evidence and
typed backend methods are described in [the microphone contract](MICROPHONE_SESSION.md).

Current update — iteration 119: explicit media.hello PCM microphone selection
now routes source/grant metadata, start/stop and fixed binary packets with
independent ACKs, verified over actual loopback sockets with fake backends.
Legacy media remains unchanged. Native high-level input creation and browser
permission/capture remain gated. [Wire limits](MICROPHONE_SOCKET.md).

Current update — iteration 127: explicit reference-viewer PCM selection now
composes permission, prepared context, server grant and Worklet graph. Waiting
source metadata never acquires a device. Four synthetic Edge/viewer/socket
cases pass; native selection and actual AUDIN/device acceptance remain open.
[Viewer contract](MICROPHONE_VIEWER.md).

Current update — iteration 128: NativeSessionWorker now accepts explicit PCM
microphone only after both pcmInput/microphoneReset HELLO capabilities. Missing
capabilities refuse before configuration/credentials; Opus input refuses before
startup. Actual XRDP/API/Edge metadata replay is waiting at epoch 0 with no device
permission or PCM. Ready AUDIN/remote acceptance remains open.
[Evidence](history/iterations/101-150.md#iteration-128).

Each session owns a fresh trusted backend instance. Starting receives a cloned,
validated configuration and abort signal. Secrets are dereferenced after startup
settles or is aborted; this is not guaranteed zeroization of JS strings.
Failure/shutdown revoke tokens and attachments and bound cleanup time.
Stage 3 now supplies the opt-in NativeSessionWorker backend and private config/state
IPC; see CONNECTION_CORE.md. The default server still has no connection backend.
Native forced termination returns completion after pending startup settles and
worker child-close/runtime-directory cleanup. Startup checks cancellation after
filesystem awaits and HELLO, so termination before spawning cannot create a late
child. This does not establish simultaneous hard-kill/orphan reclamation, arbitrary
filesystem failure handling or forced cleanup beyond its deadline.
[Termination ownership evidence](history/iterations/051-100.md#iteration-056).

Pino omits URLs, bodies and headers and recursively redacts secret keys.
Public failures have fixed messages and do not forward backend diagnostics.
Prometheus labels are bounded state names, without session/principal/host/credential
labels. Rejection counters cover manager admission, not every HTTP validation error.

Media attachments add fixed `codec` (`h264`/`jpeg`) and `stage` labels to
`bridge_media_stage_duration_seconds`. The histogram stages are:

- `capture_changed`: successful worker capture request to changed encoded response,
  including native scheduling, encode, IPC and Node response validation;
- `capture_unchanged`: successful polls returning no changed image, kept separate;
- `forward`: from queuing RWB1 records until all configuration/image write callbacks
  finish successfully; a failure in any record excludes the entire frame group;
- `render_credit`: from holding credit before sending records to a valid frame ACK.

All intervals use the Node monotonic clock and are exported in seconds. Forwarding
completion is a local socket write, while render credit includes transport, browser
decode/draw and ACK return. These overlapping intervals must not be summed. Failed
captures/writes and reset/abandoned credit are excluded from successful timing samples.
The histogram has eleven fixed finite buckets plus infinity; no individual samples
or per-session labels are retained.

`bridge_media_frames_queued_total` counts changed frames;
`bridge_media_bytes_queued_total` counts their RWB1 configuration/image bytes.
Queued counters do not establish successful rendering or sustained FPS.
`bridge_media_frames_in_flight` counts frames currently holding render credit and
is decremented once on valid ACK, accepted decoder reset or server socket close.
These metrics aggregate all sessions on the server and retain `/metrics` authentication.
Fake transport regression evidence is in `tests/integration/media.test.mjs`.

Evidence: tests/unit/session-manager.test.mjs and
tests/integration/session-api.test.mjs; eight tests each.

## Typed PCM backend/media lease preparation

SessionWorker optionally exposes `onAudio(PcmSourceEvent)`; NativeSessionWorker
forwards private source events and accepts opt-in public PCM where advertised.
The lease foundation below was introduced before socket/browser activation;
the current public route is described under PCM media negotiation. No JSON audio
control event is introduced.

An explicit `media.audioOutput: 'pcm'` requires the backend listener before startup.
The manager uses the same bounded source/config/packet progress validation as
private WorkerProcess. Ready/config/samples require connected state; waiting/stop
metadata may describe a connecting source. Malformed/unselected/replayed output
fails that session with fixed WORKER_INVALID_STATE. Cleanup unsubscribes the backend
and clears metadata/listener ownership before asynchronous native close.

Only the current media lease can read `audio` (copied state/config metadata), read
`audioFailed`, or register `onAudio`. One subscriber per session/media lease is
allowed. Registration delivers future events only: detached PCM is validated and
discarded, never buffered/replayed. Consumers must copy borrowed sample bytes into
their own bounded handoff storage before returning if needed. A new attachment
uses status/config replay and an initial discontinuity in its wire owner.

Detach removes the subscriber immediately. Old unsubscribe/release cannot remove
a replacement registration, including replacement during a callback. A throwing
subscriber is removed and `audioFailed` becomes true for that lease; source/RDP
progress continues, and a new lease can recover. Resubscription on that failed lease
returns MEDIA_FAILED. No exception is propagated into the native parser callback.
Control, stale, terminal or closing leases return ATTACH_INVALID. No packet queue,
new timer/thread, public metrics, audible or browser acceptance is added.
[Fixture evidence](history/iterations/051-100.md#iteration-067).

## PCM media negotiation

Typed PCM backends can select the additive media hello/ready and `audio.ack`
extension in [PROTOCOL](../PROTOCOL.md#opt-in-pcm-media-socket-iteration-69).
The media route owns one record credit and one latest pending sample, unsubscribes
on close/fault and preserves RDP/control when only the consumer fails. No audio
records are sent to legacy viewers. The socket uses ordered binary stream 3, with
source stop/reset preceding fresh config/samples. Native PCM creation and the
reference harness gesture/Worklet admission path are implemented; audible RDP
acceptance remains open. [Socket evidence](history/iterations/051-100.md#iteration-069) uses a fake backend;
[public viewer evidence](history/iterations/051-100.md#iteration-071) distinguishes synthetic and actual tests.

## PCM media metrics

Iteration 94 adds fixed `codec="opus"` series alongside PCM, with the same
bounded label set. Public Opus selection requires source and epoch-reset backend
methods; native peers must advertise both Opus and audioReset before connect.
See [current public audio contract](AUDIO_OPUS_PUBLIC.md). The PCM sizes and
historical baseline below remain specific to PCM.

The existing authenticated `/metrics` endpoint aggregates fixed `codec="pcm"`
series. `bridge_audio_records_queued_total` and `bridge_audio_bytes_queued_total`
have `record=state|config|packet` and count local socket admission, not playback.
`bridge_audio_records_in_flight` and `bridge_audio_record_bytes_in_flight` describe
unacknowledged records; each attachment owns at most one (maximum 3,868 bytes).
`bridge_audio_pending_sample_bytes` describes the copied latest unsent packet
(maximum 3,840 bytes per attachment). These gauges sum across current consumers
and return to zero on ACK where applicable and on detach/fault.

`bridge_audio_packets_discarded_total` has fixed
`reason=replacement|source_reset|retirement`. It excludes already admitted bytes
which cannot be retracted. `bridge_audio_consumers_failed_total` has fixed
`reason=ack|protocol|receiver_deadline|admission_deadline|consumer`; shared socket
rate/session/transport failures retain their existing behavior and are not all
classified by this audio counter.

`bridge_audio_stage_duration_seconds` has `stage=forward|receiver_credit` and
eleven fixed finite buckets plus infinity. Forward measures successful active
local socket write callbacks; receiver credit measures valid exact ACK return.
Wrong/expired/abandoned ACKs do not count as successful credit observations.
The intervals overlap and must not be summed. Client ACKs indicate admission,
not audible completion or proof of actual Worklet behavior by an arbitrary client.
No identity, target, credential, revision/epoch/PTS or sample payload is a label.
Native/browser jitter and underflow metrics and measured LAN audio acceptance
remain open. [Evidence](history/iterations/051-100.md#iteration-072).

### Microphone transport metrics (iteration 145)

Protected `/metrics` now includes fixed PCM/Opus microphone packet/byte and local
decision counters, outstanding backend packet/explicit-stop gauges and Node
monotonic admission/retirement histograms. Outstanding operations remain counted
after detach until the backend promise settles; logical wire bytes are not heap
allocation or audio queue depth. Decisions and valid active timing do not prove
remote recording or physical permission. Labels are fixed codec/operation/result/
reason/bucket enums, without session/device/identity or source-clock metadata.
[Exact names, semantics and retained gaps](MICROPHONE_METRICS.md).

## Host-drive selection (development; driver-free RDPDR)

`SessionManagerOptions.hostDrives` accepts the trusted deployment binding list
`{ allow: [{ name, path, readOnly? }] }` (1..8 unique aliases; absolute host
directory or removable-volume root up to 1024 UTF-8 bytes; Windows drive-letter
paths such as `E:\` or `E:\Backup`, Linux absolute paths). Session JSON may only
request `redirection.drives: [{ name, source: { kind: 'host-drive' },
readOnly? }]` with an alias from that list. Session `host-path` sources, paths,
unknown aliases, duplicate aliases, `.`/`..` components and non-absolute paths
are refused. Descriptor validation enforces absolute paths, control-character
rejection, `.`/`..` component refusal, case-insensitive path/alias uniqueness
with combined DOS names across managed and host drives, and at most 32 total
RDPDR shares. `validateSessionConfig` enforces
`SessionConfigPolicy.hostDriveNames`; the resolved path never enters snapshots,
events, logs, errors or metrics, and a rejected request starts no worker.
Effective read-only is the OR of trusted policy and session request.

Selection resolves trusted descriptors before worker creation and passes them
only through private IPC. Workers advertise `hostDrives` through optional HELLO
extension schema 2 (requiring `connectCore` and schema-1 `managedDrives`);
older workers without that explicit capability are refused before
CONFIGURE/SECRET. Host drives do not require `filesPolicy` unless sandbox
drives are also selected. CONFIGURE schema 24 carries 1..8 descriptors after
the gateway/auth tail and a zero USB count in this host-drive-only build; the
native share backend validates handle-relative traversal, refuses
symlink/junction roots and reparse traversal, enforces read-only policy and
bounds its cached metadata. Reconnect and SSH jump remain unsupported with
selected host drives (`RDP_SETTING_NOT_IMPLEMENTED`). This is the driver-free
RDPDR drive-redirection path for local folders and removable flash volumes; it
does not use URBDRC or install host USB drivers.
