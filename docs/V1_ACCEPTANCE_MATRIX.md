# V1.0.0 acceptance cases

This matrix lists the remaining release checks from [TODO](../TODO.md),
[SPECIFICATION](../SPECIFICATION.md), [device redirection](../DEVICE_REDIRECTION.md)
and [performance budgets](../PERFORMANCE.md). It is a test plan, not evidence
that the listed behavior is implemented or accepted.

The user has no local VMs or printer available for experiential testing.
Implementation can continue with unit, fake-worker, linked-native and automated
tests. Keep live RDP, OS-spooler, microphone and physical-device cases unchecked
until the named setup is actually exercised. A virtual printer queue can accept
the RDP-to-spooler job path; it does not prove a vendor printer or driver.

For every checked case, record the feature commit, exact product/native build
identity, OS/compiler, RDP server profile, command or steps, result and a
sanitized evidence path. Never include credentials, clipboard contents, device
serials or private print data in evidence. A simulated fixture cannot satisfy a
case marked **live** or **device**.

## Connection, security and settings

- [ ] **CON-01 — Gateway configuration and secret handling (local).** Validate
  valid and invalid gateway fields, same and separate gateway credentials, and
  policy refusal. Prove credentials arrive only over private IPC and are absent
  from argv, environment, logs, errors and metrics.
  The native adapter now refuses unimplemented gateway routes before
  starting the child. This covers the refusal path only.
- [ ] **CON-02 — Gateway connection (live).** Connect through a real supported
  Gateway with both credential modes; verify desktop traffic, authentication
  failure, timeout, cancellation and worker cleanup.
- [ ] **CON-03 — Proxy configuration and connection (local + live).** Validate
  every implemented proxy scheme and reject unsupported schemes before worker
  launch. Through a real proxy, verify success, proxy authentication refusal,
  timeout and no credential disclosure.
  Both unauthenticated routes reached live RED OS 7.3 XRDP with a verified
  certificate and returned a native 1024 × 768 JPEG. Linked loopback tests
  cover HTTP Basic, SOCKS5 username/password, and successful or rejected
  authorization. Both authenticated test proxies also reached the live
  RED OS 7.3 XRDP desktop and returned native JPEG frames. The browser
  viewer through authenticated loopback HTTP CONNECT and SOCKS5 proxies now
  renders non-blank 1024 x 768 JPEG and H.264 canvases with one tunnel each
  and exact guest certificate verification on both Astra Linux 1.7.4 and
  RED OS 7.3, with joined runtime cleanup. The same authenticated HTTP/JPEG and
  SOCKS5/H.264 headless Edge checks also pass against exact Astra Linux 1.7.5
  ([Iteration 498](ITERATION_498.md)). Independently deployed proxy profiles
  remain open. See [Iteration 492](ITERATION_492.md),
  [Iteration 494](ITERATION_494.md), [Iteration 495](ITERATION_495.md) and
  [Iteration 498](ITERATION_498.md).
- [x] **CON-04 — Persistent certificate trust (local + live).** Accept and
  persist one verified server identity, reconnect using that identity, then
  reject changed, expired, wrong-name and untrusted certificates. Removing trust
  must restore the strict first-connection decision path; no silent trust-on-first-use.
  [Iteration 497](ITERATION_497.md) implements the trusted-host certificate
  store and explicit `remember` decision. Linked Windows/GCC 8.3 tests and live
  Astra Linux 1.7.4 and RED OS 7.3 XRDP checks cover remembered reconnect,
  changed fingerprint, wrong-name, expired-before-prompt, strict-with-stored-
  trust refusal and removal back to the first-connection prompt. The full live
  flow also passes on exact Astra Linux 1.7.5 ([Iteration 498](ITERATION_498.md));
  wider Windows server profiles remain under SYS-06.
- [ ] **CON-05 — Reconnect after transport loss (live).** Drop the RDP transport,
  restore it, and verify bounded retry/deadline behavior, certificate recheck,
  new worker/session ownership, old-token refusal, input release and joined
  cleanup. Repeat with authentication refusal and a second session alive.
  [Iteration 499](ITERATION_499.md) implements the Node manager reconnect policy
  with bounded attempts/delay, joined old-worker retirement, token/lease
  invalidation, certificate-store recheck and stateful-channel refusal. Live
  controlled transport-loss/recovery, blocked-retry timeout exhaustion,
  old-token/lease refusal, fresh JPEG and independent sibling survival pass on
  Astra Linux 1.7.4, exact 1.7.5 and RED OS 7.3 XRDP with empty-runtime cleanup.
  Manager/linked tests cover non-retryable auth/certificate refusal. Owned-XRDP
  held-input release boundaries now pass under INPUT-03
  ([Iteration 501](ITERATION_501.md)). This stays open for live
  authentication-refusal evidence (XRDP presents an interactive login dialog
  rather than an RDP auth failure; the new win10 endpoint did not answer RDP
  and has no verified credentials).
- [ ] **CON-06 — Remaining RDP settings (local + live).** For each exposed
  setting, prove schema validation, bounded FreeRDP mapping and truthful
  capability/refusal behavior. Exercise security mode/TLS level, resolution and
  quality, audio, clipboard, device policy, timeout/retry and logging on a real
  server. Unknown settings must not become arbitrary FreeRDP arguments.
  [Iteration 496](ITERATION_496.md) adds capability-gated schema-19 mapping for
  explicit OpenSSL TLS security levels 0..5 and certificate server names with
  Windows linked, GCC 8.3 wire/compiler and live Astra 1.7.4 / RED OS 7.3 XRDP
  checks. The same explicit TLS settings also pass against exact Astra Linux
  1.7.5 ([Iteration 498](ITERATION_498.md)). [Iteration 500](ITERATION_500.md)
  adds the manager-level `timeouts.idleSessionMs` close policy with unit,
  config and live Astra 1.7.4/1.7.5 and RED OS 7.3 XRDP attach/detach/retirement
  checks. [Iteration 502](ITERATION_502.md) adds capability-gated schema-20
  per-session FreeRDP diagnostic logging with bounded native redaction and
  host-only callbacks; unit, native, linked-worker and live exact Astra 1.7.5 /
  RED OS 7.3 XRDP default-off, DEBUG, TRACE and filter checks pass. Remaining
  settings and wider server profiles remain open.
- [ ] **CON-07 — RemoteApp and custom channel policy (local + live).** Verify
  allowlist validation, refusal of disallowed VC/DVC names, successful launch of
  one configured RemoteApp, and cleanup when launch or channel setup fails.

## Graphics and display

- [ ] **GFX-01 — Server and codec profile matrix (live).** Record negotiated
  classic bitmap, RDPGFX and AVC420/AVC444 profiles for supported Windows and
  XRDP servers. For each profile, verify readable 1080p text, first frame,
  cursor overlay, resize/restoration and reattachment replay; report unsupported
  profiles explicitly.
- [ ] **GFX-02 — Decoder admission and resource caps (local + linked).** Test
  truncated and oversized PDU lengths, dimensions, surface/cache counts, nested
  counts and compressed input before allocation. Verify fixed refusal, no
  crash, bounded RSS and recovery of the next valid frame. Run parser fuzz and
  sanitizer targets where available.
- [ ] **GFX-03 — Resize and queue behavior (live).** Repeatedly resize and
  restore while scrolling and moving the cursor. Verify monotonic configuration
  generations, a fresh keyframe after reset, no stale-frame backlog, and bounded
  worker/browser queues and RSS.
- [ ] **GFX-04 — Latency and scene profile (performance lab).** Measure
  framebuffer-to-packet p95, browser decode/render p95, cursor LAN latency and
  media queue delay against [PERFORMANCE.md](../PERFORMANCE.md): 40 ms, 30 ms,
  35 ms and 150 ms respectively. Include static text and scrolling/video scenes.

## Input and touch

- [ ] **INPUT-01 — Keyboard layout matrix (local + live).** Exercise US, Russian
  and one additional non-US layout, left/right modifiers, AltGr, dead keys,
  keypad and lock keys in an actual remote editor. Confirm exact application
  readback rather than only local event emission.
- [ ] **INPUT-02 — IME and committed Unicode (live).** Compose text through an
  OS IME, then send committed multiline Unicode including supplementary
  characters. Verify exact remote readback and behavior on partial/uncertain
  delivery without automatic duplicate retry.
- [x] **INPUT-03 — Safe release (live).** Hold modifiers and mouse buttons,
  then blur, detach, close, lose transport and reconnect. Verify release or
  explicit reset at each supported boundary, stale lease refusal and no stuck
  input in the remote application.
  [Iteration 501](ITERATION_501.md) passes explicit reset, detach, close and
  controlled transport-loss/reconnect with Control+Shift and left/right mouse
  held, independent X11 readback, stale lease/token refusal and joined
  empty-runtime cleanup on exact Astra Linux 1.7.5 and RED OS 7.3 XRDP. Legacy
  Astra Linux 1.7.4 XRDP 0.9.21.1 aborts on input and is not counted; Windows
  application hard-loss, physical input and broader layout/touch gates remain
  separate.
- [ ] **INPUT-04 — Mouse and wheel matrix (live).** Verify absolute position,
  all supported buttons, captured drag and both wheel axes/directions at normal
  and resized layouts; record remote application readback.
- [ ] **INPUT-05 — Touch and pen (device).** With a real supported browser input
  device and negotiated RDPEI server, verify contact down/update/up/cancel,
  timestamps, orientation/pressure fields where supported, resize mapping,
  capability refusal and cleanup after detach/unplug.

## Audio and microphone

- [ ] **AUDIO-01 — Output profiles (live).** Verify PCM and Opus negotiation
  across named Windows and XRDP profiles. Capture first-audio time, underflow,
  overflow, reset/discard counters and a 30-minute observation; record user
  listening assessment separately from counters.
- [ ] **AUDIO-02 — Microphone source lifecycle (live).** Grant and deny browser
  permission, start and stop capture, test PCM and Opus, detach during capture,
  reconnect and confirm the remote recorder receives only the expected test
  signal and no samples after stop or denial.
- [ ] **AUDIO-03 — Delay and load (performance lab).** Measure end-to-end
  microphone/output delay and the media/audio queue under concurrent 1080p
  graphics. Record p50/p95/max, jitter, underflows and RSS/CPU; compare the
  measured queue with the 150 ms LAN target. Keep Node-only timings separate.
- [ ] **AUDIO-04 — Failure and recovery (local + live).** Inject malformed
  packets, stalled source, device removal, codec reset and worker failure. Verify
  bounded queues, no RDP-loop blocking, terminal state and joined resource
  cleanup.

## Managed files and clipboard

- [ ] **FILE-01 — Quota boundaries (local + linked).** For per-file and
  per-session quotas, test below, exactly at and one byte above the limit;
  concurrent uploads; replacement policy; cancellation; and quota return after
  success, refusal and worker termination.
  The source Windows linked-worker HTTP fixture covers 7/8/9-byte
  per-file boundaries and 11/12/13-byte total boundaries. It verifies
  duplicate-name refusal, explicit delete then replacement, stale locators,
  unchanged committed bytes, concurrent upload refusal, and quota reuse
  after cancellation. See [Iteration 482](ITERATION_482.md).
  The linked Windows FreeRDP client also fills a redirected file to the
  exact limit, receives `STATUS_DISK_FULL` with zero bytes written on the
  next byte, and can still overwrite inside the file without growing it.
  See [Iteration 486](ITERATION_486.md).
  A second file on that share cannot grow while the session quota is full.
  Truncating the first file by one byte lets the second file claim the
  returned capacity. See [Iteration 487](ITERATION_487.md).
- [ ] **FILE-02 — Disk-full and partial-write behavior (local + OS).** Force
  short writes, `ENOSPC`/quota exhaustion and failure during final commit.
  Verify atomic visibility, stable error, no partial destination, retained or
  released reservation as specified, and cleanup after restart.
  The Windows linked HTTP fixture checks a native COMMIT refusal after
  all chunks have been written. It verifies the original bytes, a joined
  abort and exact capacity reuse. See [Iteration 483](ITERATION_483.md).
  The Linux GCC 8.3 test injects ENOSPC at renameat2 after both files
  are written. It checks the old file, hidden staged entry, charged
  quota until abort and fresh IO after refund. See [Iteration 484](ITERATION_484.md).
  The Windows SafeRoot test uses an independent reader without delete
  sharing. It checks the OS refusal at replacement admission, quota
  return after abort and successful replacement after the reader closes.
  See [Iteration 485](ITERATION_485.md).
- [ ] **FILE-03 — Remote managed-drive CRUD (live).** From an actual remote
  application, upload, read, rename, replace and delete binary and Unicode paths
  through read-write and read-only shares. Verify traversal, symlink, hardlink,
  device-node, stale-handle and cross-session isolation refusals.
- [ ] **FILE-04 — Transfer/resource fairness (live + performance lab).** Run a
  large transfer while desktop, input and audio are active. Measure throughput,
  queue delay and resource use; prove control/audio are not starved.
- [ ] **CLIPFILE-01 — OS file clipboard remains explicitly disabled.** Verify
  the public capability and policy report `clipboardFiles: false`, file format
  requests are refused safely, and no host path or file contents are exposed.
  Enabling OS file clipboard requires a separate implementation and acceptance
  update; managed drives and HTTP files do not satisfy this case.
- [ ] **CLIP-01 — Remaining text/HTML/image matrix (live).** Exercise both
  directions, permissions, quotas, item limits, revoke, producer changes and
  the named server/application profiles; retain each format's existing bounded
  parser and fail-closed behavior.

## Printer redirection and spool API

- [ ] **PRINT-01 — Policy and peer binding (local + linked).** Verify
  disabled-by-default behavior, allowlisted selection, invalid/stale printer
  refusal, TLS peer verification before registration, bounded cache/resource
  snapshots and no names, IDs or secrets in public logs.
- [ ] **PRINT-02 — RDP printer protocol (linked + live).** Negotiate printer
  device announce and complete a real RDPDR create/write/close job. Verify
  supported formats, item/byte limits, malformed request refusal and exact
  completion/error status.
- [ ] **PRINT-03 — Linux CUPS spool path (live, virtual queue allowed).** From a
  remote print application, submit a known test document to a selected CUPS
  queue. Verify the queue receives the expected bytes/job state, cancellation,
  timeout and queue-unavailable behavior on Astra 1.7.5 and RED OS 7.3 where
  available.
- [ ] **PRINT-04 — Windows Winspool path (live, virtual queue allowed).** Repeat
  the remote application job through a Windows local spool queue. Verify broker
  start/stop, exact job completion, failure propagation and supported generic
  driver behavior.
- [ ] **PRINT-05 — Cancellation and crash ownership (local + live).** Cancel
  before, during and after spooling; disconnect RDP; kill worker and helper at
  each phase. Verify no orphan job/process/runtime, bounded retained-job count,
  joined cleanup and unaffected sibling sessions.
- [ ] **PRINT-06 — Physical printer/driver claims (device, if advertised).**
  If release notes claim physical or vendor-specific behavior, print and cancel
  on that actual device/driver and record the precise model/driver/profile.
  A virtual spool queue does not pass this case.

- [ ] **PRINT-07 — Virtual printer with a Windows driver (live).** Configure
  `sessions.browserSpool` with a known installed generic driver. Request one
  `mode: "spool"` printer. On each supported Windows server version, verify
  the selected printer and default flag. Print a fixed one-page document,
  record driver/version and output format, and compare the downloaded bytes
  with the driver output. Confirm no physical queue or helper was opened.
- [ ] **PRINT-08 — Download and ownership (local + live).** Watch control for
  exactly one `printer.job.ready` per completed job. Disconnect and reattach
  control, list jobs and download twice. Compare sizes and bytes. Check that
  unfinished jobs, drive browsing, ordinary file IDs, other sessions, other
  principals, HEAD, ranges and post-close downloads yield no content.
  Test a second download while the first is running and abort mid-stream.
- [ ] **PRINT-09 — Limits and recovery (local + live).** Fill the print job
  count and per-job, session and shared file quotas independently. Exercise
  disk full and a blocked control queue. Verify no truncated successful job,
  no duplicate notice and no stale locator. Kill the worker during write and
  after close. Confirm verified recovery removes only the owned runtime.
  Repeat with strict certificate refusal and an older worker lacking the
  spool extension. Neither case may fall back to host printing.

## Smartcard, serial, parallel and USB

- [ ] **DEVICE-01 — Smartcard (device).** With a real PC/SC reader/card, verify
  policy selection, reader/card lifecycle, remote operation, PIN prompt and
  cancellation, removal/reinsert, worker cleanup and redaction of PIN/ATR/card
  data from every diagnostic surface.
- [ ] **DEVICE-02 — Serial/parallel (device).** Verify explicit allowlist,
  permissions, open/read/write/close, policy refusal, disconnect, unplug and
  reconnect against a loopback peer and a real supported port. Confirm no
  arbitrary host path or port is accepted.
  [Iteration 464](ITERATION_464.md) records the local baseline,
  [Iteration 465](ITERATION_465.md) covers the linked client channel.
  [Iteration 466](ITERATION_466.md) adds local Linux serial admission and
  [Iteration 467](ITERATION_467.md) wires it into the linked Linux worker.
  [Iteration 468](ITERATION_468.md) covers exclusive PTY ownership, TLS refusal
  and deferred printer binding. [Iteration 469](ITERATION_469.md) covers
  Windows pipe IO with simulated serial settings, Linux PTY line control and
  the manual COM probe's success and mismatch paths. [Iteration 470](ITERATION_470.md)
  covers Linux ppdev admission, bounded parallel transfers and the linked
  Linux `hostParallel` capability with simulated ppdev IO.
  [Iteration 471](ITERATION_471.md) returns fixed Error code 12 for a refused
  host-port CONFIGURE and maps it in Node to `RDP_SETTING_NOT_IMPLEMENTED`.
  [Iteration 472](ITERATION_472.md) bounds Windows COM synchronous driver calls
  with a two-second fail-stop watchdog and tests a stalled call in a child.
  [Iteration 473](ITERATION_473.md) does the same for Linux tty admission and
  termios/close calls. [Iteration 474](ITERATION_474.md) records an emulated
  Windows 10 VM run with a com0com `COM10`/`COM11` pair covering the
  foundation loopback echo, non-echo refusal and COM test binary including
  stalled-call child exits; it is not physical COM, real-driver latency or
  remote RDP qualification. [Iteration 475](ITERATION_475.md) records Astra
  Linux 1.7.4 and RED OS 7.3 VM runs of the GCC 8.3 linked binaries,
  including 55/55 executed foundation cases per VM (`compiler-policy-tests`
  skipped), linked worker capabilities and Node 24 host-port integration with
  a real Linux PTY (3/3 per VM). Run each remaining case separately for every
  supported host and RDP server profile.
  - [ ] **DEVICE-02a — Deployment policy (local + live).** Request COM alone,
    LPT alone, both, then both alongside a sandbox drive. Compare announced
    names with the authorized aliases. Refuse duplicates, DOS-name collisions,
    unlisted names, request paths, driver overrides, symlinks, regular files,
    missing permissions and a device already held by a different session.
    With no capability, verify refusal before secret transfer or device open.
    Compare HELLO with `rdp-worker --capabilities`. Add one cached printer
    with COM1, with and without a drive. Verify both devices appear and
    opening COM1 creates no print job. Repeat with alias `prn01` and require
    refusal before any device announcement. On Windows bind alias `COM7`
    to an authorized device above COM9. Refuse a second alias for the same
    number using the `\\.\COMn` spelling, leading zeros, named pipes, UNC
    paths and devices that cannot return serial state and timeouts.
    Linked Linux workers advertise `hostParallel` for canonical
    `/dev/parport0`..`/dev/parport15` and refuse invalid/duplicate aliases,
    device paths, drive collisions and admission failures before opening a
    device. Windows workers keep `hostParallel` absent and refuse LPT and
    mixed COM/LPT before admission. A linked worker refusal replies with
    Error code 12 and Node surfaces `RDP_SETTING_NOT_IMPLEMENTED` without the
    rejected path. Live LPT and mixed hardware arms remain open.
  - [ ] **DEVICE-02b — Serial loopback (live).** Bind a dedicated PTY slave
    or COM loopback to one test session. From the remote application exchange
    bytes including NUL, CR/LF and high bits in both directions. Compare the
    exact counts and bytes. Check partial reads/writes, idle reads, speed
    changes, unsupported control codes, timeouts, close/reopen and restored
    terminal settings. A stale FileId must fail without affecting the new one.
    Repeat the server announcement during logon. Ensure the old handle is
    closed and a fresh PORT capability and device announcement are required.
    Repeat with PORT missing and verify no device IO occurs.
    - [ ] **Windows local preflight.** Use only an authorized, isolated
      TX/RX loopback with no production peripheral attached. Record the
      initial baud, line settings and timeouts. From the Windows test build
      directory run `.\host-port-com-loopback.exe --confirm-dedicated-loopback COM107`
      after replacing the example name with that dedicated port. Require
      exit 0, exclusive admission, 9600 8N1, a matching 16-byte binary echo,
      stale handle refusal and reacquisition. Independently compare original
      settings and timeouts after exit. Repeat without echo on the isolated
      fixture and require failure with no replay or diagnostic payload.
      Synthetic coverage also requires a stalled synchronous COM driver call
      to exit 205 before returning; real-driver latency qualification remains
      separate. A local pass leaves the remote application case above open.
    - [ ] **Line settings over RDP.** On each supported driver test 8N1,
      8N2 and a supported parity profile. Compare GET, OS settings and peer
      bytes. Reject invalid stop-bit combinations and unsupported requests.
      A silently changed profile must fail the SET and retire the device.
  - [ ] **DEVICE-02c — Parallel (device).** Use an isolated LPT test peer.
    Verify the selected alias, write a known binary block, check peer bytes
    and returned length, exercise supported reads and refuse serial controls.
    Repeat with denied permissions and a disconnected peer. Local Linux
    ppdev identity/claim/transfer and stalled-claim fail-stop coverage is
    synthetic; a real `/dev/parportN` peer, Windows LPT backend and remote
    application remain required.
  - [ ] **DEVICE-02d — Retirement (device).** End a session during active IO
    and check the original terminal settings on a surviving peer.
    With a second worker verify busy before disconnect and successful reuse
    after the first terminal state while IPC still answers heartbeats.
    Repeat with an untrusted TLS certificate. Confirm zero application bytes
    reach the test server. In separate runs unplug the device, disconnect
    RDP and terminate the worker. Require
    bounded shutdown, no replay of uncertain writes, no leaked handles or
    cross-session data and no automatic access to a replacement device.
    Replug and reauthorize in a fresh session. Verify logs exclude paths,
    transferred bytes and credentials. On Windows exercise a pending write
    during disconnect and device removal. Check cancellation completion,
    handle counts and worker exit. A driver that never completes cancellation
    must cause worker termination before the borrowed IO buffer is reused.
- [ ] **DEVICE-03 — USB/URBDRC (device).** Verify explicit device selection,
  attach, representative transfers, concurrent device/session isolation,
  unplug/replug, timeout, worker crash and capability refusal when runtime
  permissions or channel support are absent.
- [ ] **DEVICE-04 — Sensitive-device audit (local + live).** Verify audit events
  for allow, deny, attach, use, cancel and detach. Events must identify the
  policy outcome without PINs, serials, payloads or unbounded user-supplied text.
  For serial and parallel policy decisions, configure the trusted
  `sessions.hostPortAudit` callback. Test an allowlisted selection, an
  unknown alias and a duplicate alias. Check that a rejected request never
  starts a worker and that the callback receives only the fixed event type,
  device class and outcome. A policy allow records an approved selection.
  Device attachment and IO need separate lifecycle evidence.
  Verify graceful shutdown with an all-zero activity summary, then repeat
  with a worker crash or cleanup timeout. The latter cases must emit
  `host-port.activity-unavailable` once per affected class without zero
  counters. Reject a late report for a finalized class.
  With a Windows serial driver that supports overlapped cancellation, stall
  a pending read and write separately. On confirmed cancellation require
  one `cancelledIo` in the retired serial summary and no replay of the write.
  Disconnect the device separately and confirm the IO retirement does
  not increment `cancelledIo`. Repeat with a worker that supports only the
  first activity format and require the field to be absent.

## Stage 10 reliability, security and release

- [ ] **SYS-01 — Network impairment (performance lab).** Run 5% and 10% packet
  loss with controlled RTT/jitter while video, audio, input and file transfer
  are active. Record bounded queue delay, stale-frame drops, reconnect/error
  behavior, CPU/RSS and recovery after impairment clears.
- [ ] **SYS-02 — Session capacity (load lab).** Soak at least 30 idle sessions
  and 4 simultaneous active media sessions, then exercise configured global and
  per-principal limits, startup failure, sibling survival and complete cleanup.
- [ ] **SYS-03 — Crash and orphan recovery (local + installed OS).** Kill
  parent, worker and service at startup, connected and resource-retirement
  phases. Verify deterministic capacity accounting, no live-owner deletion,
  bounded orphan cleanup and restart on each supported packaging platform.
- [ ] **SYS-04 — Complete performance report.** Record every metric in
  [PERFORMANCE.md](../PERFORMANCE.md), include exact test source/build identity,
  p50/p95/max where applicable, resource limits and deviations. Do not combine
  independent stage timings into end-to-end latency.
- [ ] **SYS-05 — Security boundary regression (automated + live).** Search
  sanitized logs/errors/metrics and process argv/environment for test secrets;
  test strict certificate rejection, parser/queue caps, arbitrary argv refusal,
  per-session isolation, non-root operation and documented sandbox profile.
- [ ] **SYS-06 — Final build and RDP matrix.** Run full `pnpm check`, native
  linked CTest and packaging/consumer checks for Windows/MSVC, GCC 8.3/Astra
  target, and RED OS 7.3/GCC 11. Include actual Windows and XRDP desktop
  profiles, reconnect, clipboard, managed drives, audio and each enabled device.
  Record unavailable profiles as open; do not infer distro acceptance from a
  container foundation build. The current GCC 8.3 linked bundle executes 56/57
  planned cases on exact Astra Linux 1.7.5 (`compiler-policy-tests` skipped on
  the guest; [Iteration 498](ITERATION_498.md)); exact RED OS native GCC 11.4.1
  linked CTest 57/57 passes ([Iteration 509](ITERATION_509.md)). Fresh hosted
  Windows Server 2025/Ubuntu 24.04 standalone acceptance and wider
  Windows/XRDP/platform application profiles remain open.
- [ ] **SYS-07 — Release provenance and versioning.** Bind the v1.0.0 candidate
  to exact source commit, worker/addon/package hashes, reproducible test logs,
  dependency/license inventory, upgrade predecessor and install/uninstall
  results. Keep 0.7.0 artifacts immutable. The scoped v0.8.0 candidate scope
  and gates are in [RELEASE_0_8_0.md](RELEASE_0_8_0.md); its explicit standalone
  upgrade predecessor is v0.7.0 (seed/manifest controls pass in
  [Iteration 503](ITERATION_503.md); candidate `release/0.8.0` baseline,
  frozen scope and CON-03/CON-05 release limitations are recorded in
  [Iteration 504](ITERATION_504.md) and [Iteration 505](ITERATION_505.md))
  while product manifests, CMake and both standalone locks are aligned at
  0.8.0 (Iteration 506, exact local archives bound; unpublished; no tag or
  public artifacts). Iteration 507 records local exact consumers, Windows SBOM
  and known-secret audit, and local Windows standalone candidates;
  [Iteration 508](ITERATION_508.md) records Linux standalone candidates and
  actual installed 0.7.0-to-0.8.0 upgrades on exact Astra Linux 1.7.5 and RED
  OS 7.3. Iteration 509 records full Linux `pnpm check`, MSI policy extraction,
  Linux SBOM/runtime-image/secret audits and exact RED OS GCC 11.4.1 linked
  CTest 57/57, plus test-only cross-platform fixes (`c06a589`). Fresh hosted
  Windows Server 2025/Ubuntu 24.04 acceptance, wider V1 profiles and
  publication remain open; no v1.0.0 or v0.8.0 release provenance claim is made
  yet.

## Optional Stage 11

Camera, WebAuthn and companion-agent USB/smartcard/serial are not v1.0.0 gates
under the current plan. If started later, keep them on separate feature branches
with their own threat model, capability contract and E2E cases.
