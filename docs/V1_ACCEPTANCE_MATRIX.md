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

- [x] **CON-01 — Gateway configuration and secret handling (local).** Validate
  valid and invalid gateway fields, same and separate gateway credentials, and
  policy refusal. Prove credentials arrive only over private IPC and are absent
  from argv, environment, logs, errors and metrics.
  [Iteration 511](ITERATION_511.md) implements capability-gated CONFIGURE schema
  21 and private SECRET envelopes for same target credentials, separate gateway
  username/password and gateway access token. Typed config and native decoder
  tests validate fields, routes and policy; unit/native/fake-backend tests cover
  gateway/proxy exclusivity, enabled-gateway reconnect refusal,
  printer-cache/spool and peer-scope refusal, and absence from argv, environment,
  logs, errors and metrics. Linked loopback tests cover strict untrusted
  gateway-certificate refusal without target contact, timeout, close
  cancellation and joined cleanup. This closes only the local CON-01 case.
- [x] **CON-02 — Gateway connection (live).** Connect through a real supported
  Gateway with both credential modes; verify desktop traffic, authentication
  failure, timeout, cancellation and worker cleanup.
  [Iteration 545](ITERATION_545.md) verifies this against a real Windows Server
  2022 Standard Evaluation RD Gateway role (`10.0.20348`) over HTTP/NTLM from
  an Astra Linux 1.7.5 Linux-linked worker: same-credentials and separate
  gateway-credential sessions both returned nonblank 1024 × 768 Windows Server
  desktop frames after exact target-certificate prompt acceptance; wrong
  gateway and target credentials failed `RDP_AUTHENTICATION_FAILED`; a stalled
  target through the Gateway failed `RDP_CONNECT_TIMEOUT` at 5.2 s; cancel at
  the target certificate prompt and mid-connect closed cleanly; every scenario
  left zero workers, runtime entries, leases/tokens and server test state.
  This named profile closes the gate; RPC transport, live PAA access-token and
  wider Windows Server/domain profiles remain unclaimed.
- [x] **CON-03 — Proxy configuration and connection (local + live).** Validate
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
  ([Iteration 498](ITERATION_498.md)). [Iteration 514](ITERATION_514.md)
  independently deployed real **Squid 6.14** HTTP CONNECT and **Dante 1.4.4**
  SOCKS5 proxies on RED OS 7.3: both Linux-linked GCC 8.3.0 and Windows bundled
  workers connected with exact certificate verification and JPEG frames, wrong
  proxy authentication failed `RDP_CONNECT_FAILED` without direct fallback,
  Linux-worker timeouts failed `RDP_CONNECT_TIMEOUT`, and proxy/RDP secrets were
  absent from argv/environment/logs/outcomes with empty runtimes. Other proxy
  products, versions and platform combinations remain outside this named claim.
  See [Iteration 492](ITERATION_492.md),
  [Iteration 494](ITERATION_494.md), [Iteration 495](ITERATION_495.md),
  [Iteration 498](ITERATION_498.md) and [Iteration 514](ITERATION_514.md).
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
- [x] **CON-05 — Reconnect after transport loss (live).** Drop the RDP transport,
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
  ([Iteration 501](ITERATION_501.md)). [Iteration 512](ITERATION_512.md)
  initially recorded live Windows 10 RDP authentication refusal, but its
  12,915-byte frames were only the initial blank framebuffer and did not alone
  establish desktop/refusal evidence. [Iteration 513](ITERATION_513.md)
  revalidated live Windows 10 authentication refusal with nonblank desktop
  frames: correct credentials connected and reached a stable 109,743-byte
  desktop frame (SHA-256 `e65efc646ac350770e85f1b37c4986a434e887859d4f06e2a155f29ee63721f7`),
  a second session with the wrong password ended `RDP_AUTHENTICATION_FAILED`
  (native error 131092) after one certificate prompt, and the first session
  stayed connected with the same nonblank desktop frame re-captured after the
  refusal and after the failed worker closed; both runtimes were empty. This
  closes CON-05; FreeRDP auto-reconnect cookie handling remains open under
  Stage 9.
- [x] **CON-06 — Remaining RDP settings (local + live).** For each exposed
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
  RED OS 7.3 XRDP default-off, DEBUG, TRACE and filter checks pass.
  [Iteration 530](ITERATION_530.md) adds a fresh live Windows 10 superset
  session exercising NLA/TLS security level 1/minimum TLS 1.2, explicit IPv4
  target selection, 1920x1080 dynamic resolution, touch capability, low-bandwidth
  quality/FPS/bitrate and appearance booleans, PCM 200 ms audio, text/HTML/image
  clipboard at 65,536-byte cap, managed drive, connect/tcpAck/idle timeouts and
  DEBUG filtered logging (nonblank frame, clipboard ready, 220 sanitized log
  entries, empty runtime), plus a 24-case validation/refusal matrix covering
  unknown keys, unsupported display/media/security/auth/channel/device settings
  and policy denials before certificate prompts. Focused unit suites pass 51/51.
  Wider Windows Server SKUs and independent server visual-effect/device
  interpretations remain under separate gates.
- [ ] **CON-07 — RemoteApp and custom channel policy (local + live).** Verify
  allowlist validation, refusal of disallowed VC/DVC names, successful launch of
  one configured RemoteApp, and cleanup when launch or channel setup fails.

## Graphics and display

- [x] **GFX-01 — Server and codec profile matrix (live).** Record negotiated
  classic bitmap, RDPGFX and AVC420/AVC444 profiles for supported Windows and
  XRDP servers. For each profile, verify readable 1080p text, first frame,
  cursor overlay, resize/restoration and reattachment replay; report unsupported
  profiles explicitly.
  [Iteration 522](ITERATION_522.md) records live Windows 10 classic-24
  (no RDPGFX negotiation) and RDPGFX CAPVERSION_81/CAVIDEO-32 profiles, owned
  XRDP 0.9.21 classic fallback and XRDP 0.10.1 RDPGFX CAPVERSION_81/
  CAPROGRESSIVE+PLANAR profiles. For each profile the probe verified a readable
  1080p first frame, cursor shape/visibility state and reattachment replay,
  1280x720 resize/1920x1080 restoration, replayed display/cursor lease
  snapshots and empty runtime cleanup. AVC420 was not negotiated on these
  targets; AVC444/v2 remains explicitly disabled/`ERROR_NOT_SUPPORTED` and true
  scaled output remains unsupported. Wider Windows Server and other XRDP
  profiles remain under SYS-06/CON-06; cursor position is a local client/browser
  overlay concern (server position stays `(0,0)` when no server warp occurs).
- [x] **GFX-02 — Decoder admission and resource caps (local + linked).** Test
  truncated and oversized PDU lengths, dimensions, surface/cache counts, nested
  counts and compressed input before allocation. Verify fixed refusal, no
  crash, bounded RSS and recovery of the next valid frame. Run parser fuzz and
  sanitizer targets where available.
  [Iteration 518](ITERATION_518.md) verifies Windows MSVC linked and Linux GCC
  8.3 linked CTest suites (6/6 each; DVC bounds 148 cases/8,838 assertions,
  GFX/Avc admission 5+6 cases/177 assertions, Gfx message gate 9 cases/896
  assertions, GDI 13 cases/36,398 assertions); Windows linked peak RSS was
  95.5 MiB for the largest suite while Linux Clang 18 ASan/UBSan helper tests
  peaked at 20.7 MiB. Both Clang libFuzzer admission targets ran for 61 seconds
  without a crash/sanitizer report (865,865 AVC runs and 3,717,269 GFX PDU
  runs; peak 261/265 MiB under a 512 MiB limit). Recovery of the next valid
  frame is covered by the GDI/Gfx tests after malformed/oversized refusal and
  after rebinding. This closes the local+linked native verification gate, not
  negotiated server codec compatibility or long-soak total allocations.
- [x] **GFX-03 — Resize and queue behavior (live).** Repeatedly resize and
  restore while scrolling and moving the cursor. Verify monotonic configuration
  generations, a fresh keyframe after reset, no stale-frame backlog, and bounded
  worker/browser queues and RSS.
  [Iteration 515](ITERATION_515.md) adds the repeatable `--resize-loop-test` to
  the reference browser harness and records six cycles across `1280x720`,
  `1600x900` and `1920x1080` while sending 12 wheel events and 13 mouse moves on
  RED OS 7.3 XRDP, Astra Linux 1.7.5 XRDP and Windows 10. All runs had strictly
  monotonic display generations/configurations, fresh keyframes after every
  reset, zero queued/decoder/buffered bytes at every sample, max worker RSS
  229.5 / 145.2 / 214.8 MiB respectively (<= 256 MiB), cursor/display replay
  and empty runtime cleanup. Wider Windows Server profiles and 30-minute soak
  remain under separate gates.
- [ ] **GFX-04 — Latency and scene profile (performance lab).** Measure
  framebuffer-to-packet p95, browser decode/render p95, cursor LAN latency and
  media queue delay against [PERFORMANCE.md](../PERFORMANCE.md): 40 ms, 30 ms,
  35 ms and 150 ms respectively. Include static text and scrolling/video scenes.
  [Iteration 539](ITERATION_539.md) records the missing framebuffer
  dirty-to-send/cursor instrumentation and the absent controlled
  static/scrolling/video browser scene harness. [Iteration 541](ITERATION_541.md)
  adds the native paint-to-send pipeline diagnostic and live Astra XRDP browser
  scenes: browser decode/render p95 (H.264 1.6-2.0 ms, JPEG 19.9-22.3 ms),
  browser queue p95 (0.2 / 0.9-2.3 ms) and same-host Node-to-browser cursor
  state p95 (2 / 5-6 ms) pass, but framebuffer-to-packet p95 misses the 40 ms
  budget on static-text/scrolling (H.264 49.64/44.40 ms; JPEG 81.56/51.49 ms;
  video passes 35.69/36.04 ms). [Iteration 542](ITERATION_542.md) adds bounded
  `MEDIA_DIRTY` wakeups, a short paint-settle window, faster BGRA conversion,
  and latency-oriented OpenH264 flags: the named Astra XRDP primary H.264 path
  now records paint-to-send p95 35.687/35.098/34.165 ms (static-text/scrolling/
  video; repeat 37.211/36.974/32.028 ms) with browser decode/render 1.6-2.2 ms
  and queue p95 0.2 ms, while the JPEG fallback remains over budget on
  static-text/scrolling (51.182/44.688 ms; video 38.508 ms). The gate stays
  open for the JPEG fallback, wider profiles and the 30-minute soak.

## Input and touch

- [x] **INPUT-01 — Keyboard layout matrix (local + live).** Exercise US, Russian
  and one additional non-US layout, left/right modifiers, AltGr, dead keys,
  keypad and lock keys in an actual remote editor. Confirm exact application
  readback rather than only local event emission.
  [Iteration 519](ITERATION_519.md) verifies the named live owned-XRDP/GTK3
  profile with remote `setxkbmap` layout changes and public physical scancode
  input: US `hello!`, US sided Shift/Ctrl/Alt events plus Ctrl-left/right
  selection readback, Russian `приветПФ`, German `yzé@€` including dead-key
  composition and AltGr, CapsLock/NumLock/ScrollLock and keypad `ABc789+` with
  NumLock-off empty readback. Physical hardware, additional languages/OS IME
  and wider server/application profiles remain separate gates.
- [x] **INPUT-02 — IME and committed Unicode (live).** Compose text through an
  OS IME, then send committed multiline Unicode including supplementary
  characters. Verify exact remote readback and behavior on partial/uncertain
  delivery without automatic duplicate retry.
  [Iteration 521](ITERATION_521.md) verifies OS IME composition on the named
  owned XRDP/GTK3 + IBus Hangul profile (physical Dubeolsik keys compose and
  commit `한글 ` in the real GTK text buffer), and committed multiline text on
  a live Windows 10 WinForms TextBox with Cyrillic/Japanese/combining/U+1F600/
  U+1F680/tab/LF read back exactly (Windows edit control normalizes LF to CRLF;
  all other codepoints including supplementary pairs match). Native Unicode
  partial-failure tests (3 cases/73 assertions) and focused Node input tests
  (16/16) verify no following unit/automatic duplicate retry after uncertain
  failure. The same committed non-ASCII batch was dropped by Debian 12 XRDP
  0.9.21 and Debian 13 XRDP 0.10.1 (ASCII-only delivery) and is recorded as an
  explicit platform limitation rather than a supported claim.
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
- [x] **INPUT-04 — Mouse and wheel matrix (live).** Verify absolute position,
  all supported buttons, captured drag and both wheel axes/directions at normal
  and resized layouts; record remote application readback.
  [Iteration 517](ITERATION_517.md) verifies the owned XRDP/Openbox/Tk live
  profile at 1920 x 1080, 1280 x 720 and restored 1920 x 1080: remote Tk readback
  matches requested coordinates, all DOM buttons 0..4 produce X press/release
  pairs `1,2,3,8,9`, captured drag press/motion/release pass, and vertical and
  horizontal wheel directions each deliver one event. Physical mouse/trackpad,
  additional server/application profiles and arbitrary content scrolling remain
  separate gates.
- [ ] **INPUT-05 — Touch and pen (device).** With a real supported browser input
  device and negotiated RDPEI server, verify contact down/update/up/cancel,
  timestamps, orientation/pressure fields where supported, resize mapping,
  capability refusal and cleanup after detach/unplug.

## Audio and microphone

- [ ] **AUDIO-01 — Output profiles (live).** Verify PCM and Opus negotiation
  across named Windows and XRDP profiles. Capture first-audio time, underflow,
  overflow, reset/discard counters and a 30-minute observation; record user
  listening assessment separately from counters.
- [x] **AUDIO-02 — Microphone source lifecycle (live).** Grant and deny browser
  permission, start and stop capture, test PCM and Opus, detach during capture,
  reconnect and confirm the remote recorder receives only the expected test
  signal and no samples after stop or denial.
  [Iteration 546](ITERATION_546.md) verifies the named live Windows Server
  2022 (`10.0.20348`) / Edge `159.0.4402.78` profile using the actual host
  microphone and no generated audio, PCM and Opus capture, grant and denial,
  start/stop, detach during capture, fresh-token reattach and remote WinMM
  recording: each lifecycle run produced three isolated remote bursts
  separated by silence and both denial runs were silent (max RMS 0.000011).
  Wider Windows/XRDP device profiles remain under SYS-06; AUDIO-01 and
  AUDIO-03 remain open.
- [ ] **AUDIO-03 — Delay and load (performance lab).** Measure end-to-end
  microphone/output delay and the media/audio queue under concurrent 1080p
  graphics. Record p50/p95/max, jitter, underflows and RSS/CPU; compare the
  measured queue with the 150 ms LAN target. Keep Node-only timings separate.
  [Iteration 535](ITERATION_535.md) records PCM output arrival-gap
  p50/p95/max, packetizer epoch/config resets, capture latency, CPU and RSS
  under concurrent 1080p JPEG capture and 16 MiB redirected-file transfer at
  0/5/10% packet loss on Astra 1.7.5 and RED OS 7.3. It is a combined-load
  subset only: microphone/end-to-end listening delay, the 150 ms media/audio
  queue comparison, full underflow/overflow counters and the 30-minute
  observation remain open.
- [x] **AUDIO-04 — Failure and recovery (local + live).** Inject malformed
  packets, stalled source, device removal, codec reset and worker failure. Verify
  bounded queues, no RDP-loop blocking, terminal state and joined resource
  cleanup.
  [Iteration 537](ITERATION_537.md) verifies local native/Node coverage and
  fresh Astra Linux 1.7.5 / RED OS 7.3 XRDP PCM live sessions: a malformed
  RDPSND `SNDC_WAVE` type injected through a local TLS fault-injection proxy
  reaches terminal `RDP_PROTOCOL_ERROR`; a stalled source keeps changing
  capture responsive (maximum 18.2/29.9 ms) with zero pending IPC or socket
  backlog and resumes nonzero PCM; public codec reset, RDPSND Close/reopen and
  `SIGKILL` worker failure recover or reach `WORKER_FAILED` with invalidated
  leases, joined workers, zero runtime entries and preserved foreign sentinel.
  No product source changed.

## Managed files and clipboard

- [x] **FILE-01 — Quota boundaries (local + linked).** For per-file and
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
  [Iteration 523](ITERATION_523.md) revalidates the complete named boundary
  matrix at current HEAD: unit quota/file-backend controls 14/14, actual
  HTTP/native worker fixture 12/12 (including cancellation and worker
  termination replacement), Windows linked CTest `rdpdr-device-tests`
  7,353 assertions / 32 cases, Linux GCC 8.3 linked `rdpdr-device-tests`
  7,461 assertions / 33 cases, and native quota/safe-root/recovery suites.
  Per-session and per-file limits, concurrent-transfer refusal, replacement,
  cancellation refund and quota return after success/refusal/worker
  termination are closed for these named profiles.
- [x] **FILE-02 — Disk-full and partial-write behavior (local + OS).** Force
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
  [Iteration 524](ITERATION_524.md) revalidates the named local/OS matrix at
  current HEAD: current HTTP/native commit-refusal fixture 12/12,
  `files-retirement` 3/3, Linux GCC 8.3 bounded tmpfs hidden short-write/ENOSPC
  controls (102 assertions / 2 cases) and a fresh 1 MiB tmpfs HTTP/native
  framed-pipe run (12 `FILE_DISK_FULL` refunds, 12,020,789 confirmed native
  write bytes across the 8 MiB quota, zero free bytes, clean fresh IO and close).
  The previously accepted Windows NTFS VHD/LocalService MSI, installed Astra
  and RED OS full-volume checks, and Linux bounded tmpfs/RWS1 profiles remain
  recorded in [FILES.md](FILES.md). The ad hoc Linux RWS1 run was not repeated
  because the Linux packet addon was unavailable in that host-mounted test
  container; failed logs remain local. Broader resource/soak and FILE-04
  fairness remain open.
- [x] **FILE-03 — Remote managed-drive CRUD (live).** From an actual remote
  application, upload, read, rename, replace and delete binary and Unicode paths
  through read-write and read-only shares. Verify traversal, symlink, hardlink,
  device-node, stale-handle and cross-session isolation refusals.
  [Iteration 529](ITERATION_529.md) verifies a fresh Windows 10 RDP session with
  bundled linked worker and `F03RW`/`F03RO` redirected shares: remote app read
  seeds and host-uploaded binary with exact SHA-256; created/wrote/read a
  131,111-byte Unicode path; renamed into a nested directory; replaced with a
  65,599-byte document verified by host HTTP/native download; deleted Unicode
  and host-uploaded files; all five read-only mutations returned access denied
  with the seed intact; traversal, real NTFS hardlink, directory junction and
  `NUL.txt` device-name attempts were refused (errors 2/87) without exposing
  content; runtime cleanup left zero entries. Retained two-server HTTP/RDP
  isolation evidence covers cross-session/principal/stale-locator refusals,
  and native SafeRoot/DriveDevice suites cover stale resolved IDs, FIFO/device
  nodes and symlink/hardlink paths on Windows/GCC 8.3. Wider Windows Server
  and arbitrary third-party applications remain open; FILE-04 fairness is
  recorded separately in Iteration 538. Separate driver-free mstsc-style
  policy-gated host-drive redirection is recorded under that TODO item and
  [Iterations 550](ITERATION_550.md)/[551](ITERATION_551.md); it does not change
  the named sandbox FILE-03 scope. The physical Windows removable-volume profile
  (JetFlash Transcend NTFS root) passes, and
  [Iteration 552](ITERATION_552.md) adds GCC 8.3 linked build/tests plus live
  Astra Linux 1.7.5 framed-pipe host-drive CRUD/read-only verification;
  [Iteration 553](ITERATION_553.md) closes active physical removal/reinsertion
  with same-session recovery after identity-checked reopen and non-terminal
  transient I/O errors.
- [x] **FILE-04 — Transfer/resource fairness (live + performance lab).** Run a
  large transfer while desktop, input and audio are active. Measure throughput,
  queue delay and resource use; prove control/audio are not starved.
  [Iteration 538](ITERATION_538.md) verifies fresh Astra Linux 1.7.5 and RED OS
  7.3 local XRDP PCM sessions with active `glxgears` JPEG capture, active
  pointer input, private control pings, PCM audio injection and a verified
  16 MiB redirected-drive transfer. Baseline versus loaded p95 latency stayed
  bounded (Astra input 9.2 ms, ping 1.5 ms, audio gap 26.8 ms; RED OS input
  30.8 ms, ping 13.0 ms, audio gap 41.2 ms), with zero request failures, IPC
  pending <= 3, zero IPC/audio socket backlog, verified transfer hashes,
  joined cleanup and empty runtime. Wider Windows-server/application,
  keyboard/IME, lossy-network and 30-minute soak profiles remain separate.
- [x] **CLIPFILE-01 — OS file clipboard remains explicitly disabled.** Verify
  the public capability and policy report `clipboardFiles: false`, file format
  requests are refused safely, and no host path or file contents are exposed.
  [Iteration 514](ITERATION_514.md) revalidates the explicit deferral: focused
  unit/integration tests pass (17 passed / 5 unrelated skips, 0 failed),
  `clipboard.files: true` in every enabled direction is refused with
  `RDP_SETTING_NOT_IMPLEMENTED` before native process start, and the clipboard
  protocol exposes only text/HTML/image formats with no host path or file
  content channel. Enabling OS file clipboard remains a separate unimplemented
  feature and requires its own implementation and acceptance update; managed
  drives and HTTP files do not satisfy this case.
- [x] **CLIP-01 — Remaining text/HTML/image matrix (live).** Exercise both
  directions, permissions, quotas, item limits, revoke, producer changes and
  the named server/application profiles; retain each format's existing bounded
  parser and fail-closed behavior.
  [Iteration 526](ITERATION_526.md) verifies a fresh Windows 10 live matrix
  through the bundled linked worker against an owned remote Win32 clipboard
  fixture: bidirectional text/HTML/`CF_DIBV5`, two remote producer revisions
  per format with stale-revision refusal, pre-start/media-lease permission
  refusal, exact text boundary `16384` accepted and over-quota text/HTML/image
  (`invalid`) refused, accepted revoke clearing both local state and remote
  text/HTML/image, empty runtime and secret-free logs. Current clipboard unit
  suites pass 127/127. Retained named XRDP 0.10.1/Tk text, XRDP negative HTML
  peer and headed Edge OS/RDP text/HTML/image profiles remain recorded in
  `CLIPBOARD_BROWSER.md` and clipboard history. OS file clipboard remains
  intentionally disabled; XRDP HTML/image, arbitrary third-party applications
  and total clipboard resource budgets remain outside this named matrix.

## Printer redirection and spool API

- [x] **PRINT-01 — Policy and peer binding (local + linked).** Verify
  disabled-by-default behavior, allowlisted selection, invalid/stale printer
  refusal, TLS peer verification before registration, bounded cache/resource
  snapshots and no names, IDs or secrets in public logs.
  [Iteration 525](ITERATION_525.md) verifies the named policy/peer-binding
  slice: unit suites 59/59; actual linked-worker integration 17 passed / 0
  failed / 12 RWS1-only Windows skips (framed pipes and actual owned
  strict-TLS cache/peer scope pass); Windows linked CTest 7/7, Windows
  foundation 6/6 and Linux GCC 8.3 linked 7/7 printer/spool targets. It covers
  default-deny admission, allowlist/selection bounds, invalid/stale lease and
  scope refusal, verified TLS peer binding before cache setup, bounded
  cache/seed/resource snapshots and content-free public diagnostics/errors.
  Host printing remains opt-in/experimental; actual print jobs and OS spooling
  stay under PRINT-02 through PRINT-09.
- [x] **PRINT-02 — RDP printer protocol (linked + live).** Negotiate printer
  device announce and complete a real RDPDR create/write/close job. Verify
  supported formats, item/byte limits, malformed request refusal and exact
  completion/error status.
  [Iteration 527](ITERATION_527.md) records a live Windows 10 session with the
  bundled linked worker and `browserSpool`: redirected default `Virtual`
  printer on RDPDR port `TS001` with the installed `Microsoft Print To PDF`
  driver completed a real remote `Out-Printer` job, emitted exactly one
  `printer.job.ready` (54,802 bytes), listed one opaque job and returned
  byte-identical twice-downloaded `%PDF-` output with empty runtime cleanup.
  Current linked native tests pass `printer-rdpdr-device-tests` 838 assertions /
  19 cases on Windows MSVC and GCC 8.3, `browser-spool-tests` 118 assertions /
  7 cases, and the browser-spool integration suite 4/4, covering formats,
  byte/item limits, malformed request refusal and exact completion/error
  status. Windows Server versions, CUPS/Winspool driver matrices and
  PRINT-03..09 remain separate gates.
- [x] **PRINT-03 — Linux CUPS spool path (live, virtual queue allowed).** From a
  remote print application, submit a known test document to a selected CUPS
  queue. Verify the queue receives the expected bytes/job state, cancellation,
  timeout and queue-unavailable behavior on Astra 1.7.5 and RED OS 7.3 where
  available.
  [Iteration 543](ITERATION_543.md) verifies the named Astra Linux 1.7.5 and
  RED OS 7.3 profiles through temporary raw CUPS virtual queues: both captured
  a 54,798-byte one-page `%PDF-1.7` whose extracted text exactly matched
  `Bridge PRINT-03 fixed document`/`0123456789` (SHA-256 `c5a23d08...` and
  `b41bea86...`); queue removal, cupsd freeze/resume timeout and job
  cancellation produced no capture, kept sessions connected, bounded retained
  uncertain accounting and left empty runtimes.
- [x] **PRINT-04 — Windows Winspool path (live, virtual queue allowed).** Repeat
  the remote application job through a Windows local spool queue. Verify broker
  start/stop, exact job completion, failure propagation and supported generic
  driver behavior.
  [Iteration 543](ITERATION_543.md) verifies the named Windows 10 host profile
  with a `BridgePrint04` queue using the installed `Generic / Text Only` driver
  and file-backed local port: the remote job produced a 54,800-byte one-page
  PDF (SHA-256 `048816c0...`) with exact extracted fixed text, helper resource
  diagnostics and no retained jobs; the broker PID appeared during the job and
  disappeared after cleanup. Missing queue and queue-removed-after-connect
  scenarios captured no bytes, kept the session connected and cleaned the
  helper/runtime. This is a virtual generic-driver queue, not a physical-printer
  claim.
- [x] **PRINT-05 — Cancellation and crash ownership (local + live).** Cancel
  before, during and after spooling; disconnect RDP; kill worker and helper at
  each phase. Verify no orphan job/process/runtime, bounded retained-job count,
  joined cleanup and unaffected sibling sessions.
  [Iteration 543](ITERATION_543.md) combines the actual Windows Winspool
  process/Job Object suite (30/30: limits, partial/false IO, finish/close
  failures, hangs, crash, shutdown/slow cleanup, stalled launcher and
  parent-death custody) and native spool/printer suites with live Windows 10
  Winspool scenarios: cancel before/during/after spooling, RDP disconnect,
  hard-kill worker and hard-kill helper while active (bounded active=1/
  uncertain=1, retired/joined helper, 65,536 charged bytes), no leftover
  process/queue job/runtime, and a live Astra XRDP sibling session that stayed
  connected while the printer worker was killed. Physical-device and Windows
  Server driver-matrix claims remain under PRINT-06/07.
- [ ] **PRINT-06 — Physical printer/driver claims (device, if advertised).**
  If release notes claim physical or vendor-specific behavior, print and cancel
  on that actual device/driver and record the precise model/driver/profile.
  A virtual spool queue does not pass this case.

- [x] **PRINT-07 — Virtual printer with a Windows driver (live).** Configure
  `sessions.browserSpool` with a known installed generic driver. Request one
  `mode: "spool"` printer. On each supported Windows server version, verify
  the selected printer and default flag. Print a fixed one-page document,
  record driver/version and output format, and compare the downloaded bytes
  with the driver output. Confirm no physical queue or helper was opened.
  [Iteration 547](ITERATION_547.md) verifies the named Windows 10 and Windows
  Server 2022 profiles with the installed `Generic / Text Only` Windows x64
  driver (`prnge001.inf`): `Virtual*` was default on `TS001` with that driver,
  one `printer.job.ready` and one listed job were observed, and the 69-byte
  downloaded body matched the reference driver output byte-for-byte (SHA-256
  `a04b7aa9...`) and contained the fixed document text. No host queue or print
  helper was opened; temporary reference queues, ports, files and scheduled
  tasks were removed. PRINT-06 physical/vendor printers and wider server SKUs
  under SYS-06 remain open.
- [x] **PRINT-08 — Download and ownership (local + live).** Watch control for
  exactly one `printer.job.ready` per completed job. Disconnect and reattach
  control, list jobs and download twice. Compare sizes and bytes. Check that
  unfinished jobs, drive browsing, ordinary file IDs, other sessions, other
  principals, HEAD, ranges and post-close downloads yield no content.
  Test a second download while the first is running and abort mid-stream.
  [Iteration 528](ITERATION_528.md) verifies the live Windows 10 HTTP/control
  WebSocket profile with a 157,638-byte PDF job: one ready event, control
  reattach, one listed job, byte-identical sequential downloads, concurrent
  download refused with 429 `FILE_BUSY`, mid-stream abort releasing the
  transaction, other session/principal/HEAD/range/post-close refusals, ordinary
  files route and file-id access yielding no print content, and empty runtime.
  Native `browser-spool-tests` cover unfinished-job cancellation/no notice,
  private draft isolation and ordinary-drive separation; browser-spool
  integration 4/4 covers the public HTTP/WS ownership boundaries. CUPS/Winspool
  live matrices and PRINT-03..07/09 remain separate.
- [x] **PRINT-09 — Limits and recovery (local + live).** Fill the print job
  count and per-job, session and shared file quotas independently. Exercise
  disk full and a blocked control queue. Verify no truncated successful job,
  no duplicate notice and no stale locator. Kill the worker during write and
  after close. Confirm verified recovery removes only the owned runtime.
  Repeat with strict certificate refusal and an older worker lacking the
  spool extension. Neither case may fall back to host printing.
  [Iteration 536](ITERATION_536.md) verifies the named local/live Windows 10
  browser-spool profile: native `browser-spool-tests` (360 assertions / 11
  cases; actual bounded-tmpfs `ENOSPC` 57 assertions / 1 hidden case; Windows
  foundation 36/36, Windows linked 56/56, GCC 8.3 linked 57/57 CTest) cover
  active/retained job counts, per-job/session/shared byte/entry/file quotas,
  full 64-slot control queue retention and disk-full rollback. Node
  integration 7/7 covers missing spool seams, an older worker lacking the
  extension, slow-consumer control termination and retained download. Nine
  live scenarios verify old-worker refusal (`RDP_SETTING_NOT_IMPLEMENTED`),
  strict certificate refusal (`RDP_CERTIFICATE_REJECTED`) with no host-print
  fallback, per-job/session/shared quotas with complete PDFs and ordinary
  seed bytes, paused control without duplicate notices, worker hard-kill
  during an active spool draft and after a closed 157,670-byte job with stale
  locator refusal, and recovery preserving a foreign sentinel while removing
  only the owned runtime. Physical devices and PRINT-03..07 platform/driver
  matrices remain separate.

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

- [x] **SYS-01 — Network impairment (performance lab).** Run 5% and 10% packet
  loss with controlled RTT/jitter while video, audio, input and file transfer
  are active. Record bounded queue delay, stale-frame drops, reconnect/error
  behavior, CPU/RSS and recovery after impairment clears.
  [Iteration 535](ITERATION_535.md) records a six-phase combined active
  desktop/PCM audio/16 MiB RDPDR file-transfer run at 0/5/10% loopback RDP
  packet loss on Astra Linux 1.7.5/GCC 8.3 and RED OS 7.3/GCC 11, bound to
  source commit and exact worker SHA-256, with capture and audio-gap
  percentiles, bounded queue depths, CPU/RSS and clean impairment teardown.
  [Iteration 539](ITERATION_539.md) records the earlier PATH/absence check and
  unfilled impairment harness. [Iteration 540](ITERATION_540.md) closes the
  named profile with real loopback `tc` netem on TCP port 3389 (10 ms base +
  0-5 ms jitter one-way, 5% and 10% loss) on both guests: active 320x240
  `glxgears`, PCM audio injection, pointer input/control pings and verified
  2 MiB redirected-drive transfer passed all fairness/recovery checks with
  zero session errors/reconnects, bounded IPC/audio queues, coalesced stale
  revisions, worker RSS <= 184.6 MB, and same-session recovery after qdisc
  removal. Wider server profiles, full-screen/high-bandwidth scenes and longer
  soaks remain open (the diagnostic full-screen congestion limitation is
  recorded in Iteration 540).
- [x] **SYS-02 — Session capacity (load lab).** Soak at least 30 idle sessions
  and 4 simultaneous active media sessions, then exercise configured global and
  per-principal limits, startup failure, sibling survival and complete cleanup.
  [Iteration 544](ITERATION_544.md) verifies the named live profile on Astra
  Linux 1.7.5 and RED OS 7.3 XRDP with 34 temporary independent accounts
  (17 per guest) and the linked Windows worker: 33 sessions admitted first
  (29 idle + 4 active media), per-principal fifth create refused
  `SESSION_LIMIT` with zero worker factory calls, a live stalled-endpoint
  connect failure returned `RDP_CONNECT_TIMEOUT` while all 33 siblings stayed
  connected, replacement restored 34, global 35th create refused
  `SESSION_LIMIT` with zero worker factory calls, 60.115 s soak passed 120
  checks with all 34 connected, and the four active sessions delivered 278-347
  JPEG frames each with zero capture errors. Manager cleanup ended with active/
  retained/tokens/attachments/rateKeys/states all zero, 34 live workers closed
  and one failed attempt recorded, runtime leftovers zero; all temporary guest
  accounts/homes/helper processes were removed and host worker count was zero.
  [Iteration 539](ITERATION_539.md) retains the earlier local synthetic manager
  soak and blocker history.
- [x] **SYS-03 — Crash and orphan recovery (local + installed OS).** Kill
  parent, worker and service at startup, connected and resource-retirement
  phases. Verify deterministic capacity accounting, no live-owner deletion,
  bounded orphan cleanup and restart on each supported packaging platform.
  [Iteration 531](ITERATION_531.md) reruns the current runtime ownership,
  recovery, cancellation, managed-file retirement and capacity suites (**43
  passed / 2 Linux-only skips**), native ownership/recovery tests on Windows
  MSVC and Linux GCC 8.3, Windows standalone supervisor/live-worker crash modes
  with the built 0.8.0 payload (**10/10**), and Windows portable startup orphan
  recovery/joined shutdown (**1/1**). Retained public 0.8.0 installed-service
  crash recovery/restart evidence covers Windows MSI/ZIP, Linux DEB/RPM and
  portable artifacts on Astra 1.7.5, RED OS 7.3, Windows Server 2025 and Ubuntu
  24.04 plus npm consumers; retained connected-crash runs on Astra/RED OS cover
  hard-kill cleanup, old-authority refusal, sibling survival and replacement
  RDP connection. Runtime-recovery code is unchanged after 0.8.0. Wider
  multi-user service isolation and new packaging targets remain outside this
  named closure.
- [ ] **SYS-04 — Complete performance report.** Record every metric in
  [PERFORMANCE.md](../PERFORMANCE.md), include exact test source/build identity,
  p50/p95/max where applicable, resource limits and deviations. Do not combine
  independent stage timings into end-to-end latency.
  [Iteration 535](ITERATION_535.md) records a source/worker-bound combined load
  subset (capture request-to-response and native encode latency, PCM gap
  percentiles, queue maxima, CPU/RSS and deviations) on both Linux targets;
  [Iteration 541](ITERATION_541.md) adds private worker paint-to-send
  diagnostics and live Astra XRDP browser decode/render, browser queue and
  cursor-state measurements for static-text/scrolling/video scenes, with the
  40 ms framebuffer-to-packet p95 miss recorded. [Iteration 542](ITERATION_542.md)
  adds event-driven dirty wakeups and encoder/conversion improvements; primary
  H.264 now passes all three named scenes (p95 34.165–35.687 ms; repeat
  32.028–37.211 ms), while the JPEG fallback remains over budget on
  static-text/scrolling (44.688–51.182 ms). The complete PERFORMANCE.md metric
  matrix, 30-minute soak and wider profiles remain open.
- [x] **SYS-05 — Security boundary regression (automated + live).** Search
  sanitized logs/errors/metrics and process argv/environment for test secrets;
  test strict certificate rejection, parser/queue caps, arbitrary argv refusal,
  per-session isolation, non-root operation and documented sandbox profile.
  [Iteration 520](ITERATION_520.md) adds the linked-worker security-boundary
  regression test (fixed `INVALID_SESSION_CONFIG` refusal, strict TLS
  `RDP_CERTIFICATE_REJECTED` with zero application bytes and secret-free
  TRACE logs/argv/env/outcome) and reruns 80 focused tests (71 passed / 9
  platform skips / 0 failed) plus capacity suites (6 passed / 1 Linux skip).
  A live owned-XRDP TRACE session with a random password reports
  `secretsAbsent`, `argvOnlyAllowed`, no leaked password and empty runtime.
  The documented restricted Docker runtime baseline was measured at UID 1000,
  read-only root, CapDrop ALL / CapEff 0, NoNewPrivs 1, Seccomp mode 2, bounded
  noexec runtime tmpfs, health/build 200 and unauthenticated session creation
  401. AppArmor/SELinux enforcement is unavailable on the WSL2 Docker kernel and
  remains a host deployment recommendation, not a claimed tested profile.
- [ ] **SYS-06 — Final build and RDP matrix.** Run full `pnpm check`, native
  linked CTest and packaging/consumer checks for Windows/MSVC, GCC 8.3/Astra
  target, and RED OS 7.3/GCC 11. Include actual Windows and XRDP desktop
  profiles, reconnect, clipboard, managed drives, audio and each enabled device.
  Record unavailable profiles as open; do not infer distro acceptance from a
  container foundation build. The current GCC 8.3 linked bundle executes 56/57
  planned cases on exact Astra Linux 1.7.5 (`compiler-policy-tests` skipped on
  the guest; [Iteration 498](ITERATION_498.md)); exact RED OS native GCC 11.4.1
  linked CTest 57/57 passes ([Iteration 509](ITERATION_509.md)). Final hosted
  Windows Server 2025/Ubuntu 24.04 standalone acceptance, fresh public
  registry-only consumers and final public DEB/RPM Astra/RED OS 0.7.0-to-0.8.0
  upgrades pass for public 0.8.0 bytes ([RELEASE_0_8_0](RELEASE_0_8_0.md#public-delivery));
  public 0.9.0 hosted standalone build/verify/publish and final file hash
  read-back pass ([RELEASE_0_9_0](RELEASE_0_9_0.md#public-delivery)), but the
  exact public 0.9.0 Windows MSI post-publication Windows Server 2025 loopback
  NLA qualification remains **failed/open** (diagnosed forced
  `WINPR_NATIVE_SSPI=0`; diagnostic native-SSPI override passes); fresh public
  0.9.0 registry-only consumer and final public Astra/RED OS upgrade suites were
  not run; wider Windows/XRDP/platform application profiles remain open.
  [Iteration 539](ITERATION_539.md) re-records the physical device, wider
  Windows Server/application and related open blockers; [Iteration 545](ITERATION_545.md)
  closes the named live CON-02 Windows Server 2022 RD Gateway profile; the
  final matrix stays open.
- [ ] **SYS-07 — Release provenance and versioning.** Bind the v1.0.0 candidate
  to exact source commit, worker/addon/package hashes, reproducible test logs,
  dependency/license inventory, upgrade predecessor and install/uninstall
  results. Keep 0.7.0 and 0.8.0 artifacts immutable. The scoped 0.8.0 release is
  published and verified in [RELEASE_0_8_0.md](RELEASE_0_8_0.md#public-delivery);
  its explicit standalone upgrade predecessor is v0.7.0 (seed/manifest controls
  pass in [Iteration 503](ITERATION_503.md); baseline, frozen scope and
  CON-03/CON-05 limitations are recorded in [Iteration 504](ITERATION_504.md)
  and [Iteration 505](ITERATION_505.md)). Product manifests, CMake and both
  standalone locks were aligned at 0.8.0 (Iteration 506). Iteration 507 records
  prepublication exact consumers, Windows SBOM and known-secret audit, and local
  Windows candidates; [Iteration 508](ITERATION_508.md) records Linux candidates
  and candidate installed 0.7.0-to-0.8.0 upgrades on exact Astra Linux 1.7.5 and
  RED OS 7.3; [Iteration 509](ITERATION_509.md) records full Linux `pnpm check`,
  MSI policy extraction, Linux SBOM/runtime-image/secret audits, exact RED OS GCC
  11.4.1 linked CTest 57/57 and test-only fixes (`c06a589`). Iteration 510 and
  final public delivery record hosted public standalone/source CI and public
  npm/provenance/standalone identities; fresh public registry-only consumers and
  final public DEB/RPM Astra/RED OS 0.7.0-to-0.8.0 upgrades also pass on final
  public bytes. Prepublication exact-archive consumers, CTest and SBOM evidence
  remain separately recorded source/build evidence. Scoped 0.9.0 preparation
  starts on candidate `release/0.9.0` from shared `master` `9b0d2d1`: scope,
  claims, limitations and open V1 gates are in
  [RELEASE_0_9_0.md](RELEASE_0_9_0.md), with explicit v0.8.0 predecessor seed
  and baseline recorded in [Iteration 556](ITERATION_556.md). Product manifests
  and CMake/native project are aligned at 0.9.0 on the unpublished branch, and
  both standalone locks bind exact local archives from clean `811d616`
  ([Iteration 557](ITERATION_557.md)). [Iteration 558](ITERATION_558.md) closes
  local prepublication verification: full `pnpm check` 1437/303/0/0 (1740
  total), bundled CTest 56/56, GCC 8.3 CTest 57/57, foundation CTest 36/36,
  four exact-archive Windows consumers, SBOM/known-secret audits, ten npm
  dry-runs and Windows standalone candidates/lifecycle checks pass.
  [Iteration 559](ITERATION_559.md) records public 0.9.0 delivery: five GitHub
  Releases/tags, ten exact npm latest/SRI/provenance packages, public core main
  `2cb0fda` (tag remains `514d11e`), hosted foundation/GCC 8.3 success, hosted
  standalone build/verify/publish, and final public standalone file/manifest/
  checksum hash verification. The retained post-publication exact Windows MSI
  loopback NLA qualification failure and diagnostic native-SSPI isolation remain
  an open gate; public 0.9.0 bytes are immutable and require a separate aligned
  follow-up release. Public 0.8.0 artifacts/tags remain immutable; V1 profiles
  and v1.0.0 provenance remain open. [Iteration 539](ITERATION_539.md) confirms
  no v1.0.0 candidate is declared.

## Optional Stage 11

Camera, WebAuthn and companion-agent USB/smartcard/serial are not v1.0.0 gates
under the current plan. If started later, keep them on separate feature branches
with their own threat model, capability contract and E2E cases.
