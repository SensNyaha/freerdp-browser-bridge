# Changelog

Product release versions follow [the version policy](docs/VERSIONING.md).

## Unreleased

No changes after the 0.9.1 release.

## 0.9.1 - 2026-12-30

Patch release fixing the retained 0.9.0 public Windows MSI qualification
regression. Ordinary Windows workers once again use native SSPI; WinPR SSPI
(`WINPR_NATIVE_SSPI=0`) and the bundled OpenSSL legacy provider
(`OPENSSL_MODULES`) are enabled only for restricted-admin workers. Direct
`WorkerProcess` callers select restricted-admin at `start({ restrictedAdmin: true })`;
ordinary Windows Server NLA/loopback connections no longer fail with
`RDP_CONNECT_FAILED` after the accepted certificate prompt. Prepublication
gates pass (full `pnpm check` 1438/303/0/0, Windows CTest 56/56, GCC 8.3 CTest
57/57, exact archives/locks, 4/4 exact consumers, SBOM/secret/dry-run audits
and local standalone candidates); see
[RELEASE_0_9_1.md](docs/RELEASE_0_9_1.md). Published 0.9.0 and 0.8.0
tags/artifacts remain immutable; V1 limitations stay open.

## 0.9.0 - 2026-12-30

Scoped **0.9.0** was prepared on `release/0.9.0` from shared `master` `9b0d2d1`
and is publicly released: five GitHub Releases/tags and all ten exact npm
packages are public/latest with matching SRI and provenance subject digests;
hosted public source CI and standalone build/verify/publish pass, and the seven
final public standalone files, manifest and checksum list were downloaded and
hash-verified. Public 0.8.0 artifacts/tags remain immutable. Candidate scope,
named claims, limitations and open V1 gates are recorded in
[RELEASE_0_9_0.md](docs/RELEASE_0_9_0.md). The explicit standalone upgrade
predecessor is **v0.8.0**; future unassigned minors (for example 0.10.0) still
refuse. The ten manifests and CMake/native project are aligned at 0.9.0, exact
local archives were built from clean `811d616`, and both standalone production
locks are bound to those archives (Iteration 557). Iteration 558 closes local
prepublication verification: full versioned `pnpm check` 1437 passed / 303
skipped / 0 failed / 0 cancelled (1740 total), exact-archive Windows consumers
4/4, SBOM/known-secret audits, ten npm dry-runs, and Windows standalone
candidates/lifecycle checks pass. Iteration 559 records public delivery,
exact public hashes/provenance and the retained post-publication exact Windows
MSI qualification failure: the 0.9.0 worker forces `WINPR_NATIVE_SSPI=0`, and
Windows Server 2025 loopback NLA fails with `RDP_CONNECT_FAILED` after an
accepted certificate prompt; a diagnostic native-SSPI override passes the same
installed flow. Public 0.9.0 bytes are not replaced; the correction requires a
separate aligned release. [Iteration 556](docs/ITERATION_556.md) records the
baseline and seed controls.

- Add policy-gated, driver-free RDPDR host-drive redirection for trusted
  directories and removable-volume roots (Iteration 550): trusted
  `hostDrives.allow` alias bindings (`{ name, path, readOnly? }`), alias-only
  session `source: { kind: 'host-drive' }` selection with `hostDriveNames`
  policy, private CONFIGURE schema 24 (schema-20 fixed fields plus gateway/auth
  tail, zero USB count and 1..8 host-drive descriptors), immutable monotonic
  read-only enforcement, native handle-relative reparse-refusing host share
  backend with bounded metadata, and worker root preflight before CONFIGURE
  acknowledgement. Windows Server 2022 live verification over RDPDR confirms
  remote list/read/create/write/rename/directory/delete CRUD with host
  visibility, read-only refusal (Win32 error 5), missing-path refusal before
  certificate prompt, path/secret non-disclosure and empty runtime cleanup.
  Follow-up [Iteration 551](docs/ITERATION_551.md) verifies an actual physical
  JetFlash Transcend 32GB USB flash drive (NTFS removable root `F:\`): remote
  root listing, exact seed read, CRUD visible on the flash, read-only
  create/write/open-write/delete refusals (Win32 error 5), no path/secret leak
  and zero flash leftovers. [Iteration 552](docs/ITERATION_552.md) adds the
  GCC 8.3.0 linked build fix/tests (`safe-root-tests` host-drive cases and
  linked CTest) and live Astra Linux 1.7.5 framed-pipe host-drive CRUD/read-only
  verification against Windows Server 2022. Follow-up [Iteration
  553](docs/ITERATION_553.md) closes active physical removal/reinsertion:
  transient volume loss maps to retryable I/O instead of terminal RDPDR
  retirement, the RDP session stays connected while the flash is absent, and
  same-volume reinsertion reopens the trusted root only after identity match
  and resumes remote list/read/write in the active session. Published 0.8.0
  artifacts/tags are unchanged. [Iteration 554](docs/ITERATION_554.md)
  extracts the host-drive feature cleanly from `master` without the unmerged
  USB/URBDRC commits and applies audit hardening: schema-2 `hostDrives`
  capability gating, parity validation across policy/protocol/native decoders,
  bounded directory continuation/cache pruning, identity-aware records,
  creation rollback, non-terminal metadata errors, handle-based volume queries,
  preserve-time handling and regression tests. [Iteration
  555](docs/ITERATION_555.md) closes the remaining host-drive edge findings:
  64-bit wire test accumulation, two-phase full-cache directory refresh,
  retained-state reporting on failed creation rollback, explicit I/O failure
  for timestamp restoration errors and corrected focused-test counts.
- Close PRINT-07 for the named Windows 10 and Windows Server 2022 generic
  browser-spool profiles ([Iteration 547](docs/ITERATION_547.md)): with the
  installed `Generic / Text Only` Windows x64 driver, the default `Virtual*`
  printer on `TS001` produced one `printer.job.ready` event and one listed job;
  the 69-byte downloaded body matched the temporary same-driver reference
  output byte-for-byte (SHA-256
  `a04b7aa98f578b2d617dc3e79ea15536cedf4f004a386ebfba3604a16c5f6bab`) and
  contained the fixed document text. No host print queue or broker helper was
  opened; temporary reference queues/ports/files/tasks and runtimes were
  removed. PRINT-06 physical/vendor printers and wider server SKUs remain open.
- Close AUDIO-02 for the named live Windows Server 2022 (`10.0.20348`) /
  Edge `159.0.4402.78` microphone profile
  ([Iteration 546](docs/ITERATION_546.md)): the actual host microphone captured
  real room/music input without generated audio; PCM and Opus passed grant and
  denial, start/stop, detach during capture and fresh-token reattach; remote
  WinMM recording contained three isolated bursts separated by silence (PCM
  2.96/2.24/2.92 s, Opus 3.10/2.26/3.50 s) and silent denial recordings.
  Extend the guarded worker AUDIN profile to consistent PCM16 mono/stereo
  48/44.1 kHz (rate-aware 10 ms minimum, 960->882 rational streaming
  resampling, exact rational cadence) for the Windows Server offer, and accept
  Edge WebCodecs Opus output timestamp rounding within +/-1 us while preserving
  canonical PTS (fixes browser capture terminating after 13 packets). Native
  audio 84 cases / 556,194 assertions and AUDIN 59 cases / 6,953 assertions
  pass, foundation CTest 36/36 and bundled CTest 56/56 pass, and full
  `pnpm check` passes 1,424 tests / 303 skipped / 0 failed; wider
  Windows/XRDP profiles and AUDIO-01/AUDIO-03 remain open. Fix the pre-existing
  MSVC `/analyze` C6262 clean-build warning in the RDPDR replay test by keeping
  its fixture off the stack. Published 0.8.0 artifacts/tags remain immutable.
- Close CON-02 for the named live Windows Server 2022 Standard Evaluation
  (`10.0.20348`) RD Gateway profile over HTTP/NTLM
  ([Iteration 545](docs/ITERATION_545.md)): an Astra Linux 1.7.5 Linux-linked
  worker connected with same and distinct separate gateway credentials,
  captured nonblank 1024×768 Windows Server desktop frames after exact target
  certificate prompts, failed `RDP_AUTHENTICATION_FAILED` for wrong gateway
  and target passwords (gateway/RDP 4625 events), timed out
  `RDP_CONNECT_TIMEOUT` through the real Gateway to a stalled target at 5.2 s,
  cancelled cleanly at the target certificate prompt and mid-connect, and left
  zero workers, runtime entries, manager leases/tokens or temporary Gateway
  test state. Gateway RPC transport, live PAA access-token and wider Windows
  Server/domain profiles remain unclaimed. Published 0.8.0 artifacts/tags
  remain immutable.
- Close SYS-02 for the named live capacity profile on Astra Linux 1.7.5 and
  RED OS 7.3 XRDP ([Iteration 544](docs/ITERATION_544.md)): 34 temporary
  independent accounts (17 per guest), 30 idle + 4 active media sessions,
  per-principal and global `SESSION_LIMIT` refusals with zero worker allocation,
  a live stalled-endpoint `RDP_CONNECT_TIMEOUT` failure with 33 siblings
  surviving and replacement restoring 34, 60.115 s soak (120 checks), active
  sessions delivering 278-347 JPEG frames each with zero errors, manager/
  worker/runtime cleanup empty and all temporary guest accounts/processes
  removed. Published 0.8.0 artifacts/tags remain immutable.
- Close PRINT-03, PRINT-04 and PRINT-05 for the named live/local profiles
  ([Iteration 543](docs/ITERATION_543.md)): Astra Linux 1.7.5 and RED OS 7.3
  raw CUPS virtual queues captured exact fixed 54,798-byte one-page PDFs and
  passed queue-unavailable/timeout/cancellation checks; the Windows 10
  Winspool `Generic / Text Only` file-backed queue completed an exact
  54,800-byte PDF, started/stopped its broker and contained missing/removed
  queue failures; cancellation before/during/after spooling, RDP disconnect,
  worker/helper kill ownership, bounded retained jobs, joined cleanup and live
  sibling-session survival passed. Local Winspool process 30/30 and focused
  Node/native checks passed. PRINT-06 physical printers and PRINT-07 Windows
  Server driver matrix remain open; published 0.8.0 artifacts/tags remain
  immutable.
- Add private `MEDIA_DIRTY` event wakeups (kind 70, HELLO extension bit
  `mediaDirtyNotify`), bounded 4 ms quiet / 8 ms maximum capture settling,
  faster direct-row BGRA-to-I420 conversion and latency-oriented OpenH264
  options, and update the named Astra Linux 1.7.5 XRDP GFX-04 scenes
  ([Iteration 542](docs/ITERATION_542.md)). Two fresh 8 s H.264 runs record
  worker paint-to-send p95 35.687/35.098/34.165 ms (static-text/scrolling/
  video; repeat 37.211/36.974/32.028 ms), browser decode/render 1.6–2.2 ms and
  browser queue 0.2 ms; the existing 4-thread Windows/MSVC 1080p encoder
  benchmark improves from 33.730–39.882 ms total p95 to 19.381–27.069 ms. The
  JPEG fallback remains over budget on static-text/scrolling (51.182/44.688 ms;
  video 38.508 ms), so GFX-04/SYS-04 stay open; wider profiles, soak and full
  performance report remain pending. Published 0.8.0 artifacts/tags remain
  immutable.
- Add bounded worker paint-to-send timing to the private 96-byte
  `PIPELINE_STATS` diagnostic and measure live Astra Linux 1.7.5 XRDP
  static-text/scrolling/video scenes in Edge with a rebuilt bundled worker
  ([Iteration 541](docs/ITERATION_541.md)). Browser decode/render p95
  (H.264 1.6-2.0 ms, JPEG 19.9-22.3 ms), browser queue p95 (0.2 / 0.9-2.3 ms)
  and same-host cursor-state transport p95 (2 / 5-6 ms) pass, but
  framebuffer-to-packet p95 misses the 40 ms budget on static-text/scrolling
  (H.264 49.64/44.40 ms; JPEG 81.56/51.49 ms; video passes 35.69/36.04 ms).
  GFX-04/SYS-04 stay open; published 0.8.0 artifacts/tags remain immutable.
- Close SYS-01 for the named Astra Linux 1.7.5 / RED OS 7.3 XRDP PCM profiles
  with real loopback `tc` netem on TCP port 3389 (10 ms base + 0-5 ms jitter
  one-way, 5%/10% packet loss) and active 320x240 `glxgears`, PCM audio
  injection, pointer input, control pings and verified 2 MiB redirected-drive
  transfer on both guests. All four runs passed fairness/recovery checks with
  zero lifecycle errors/reconnects, bounded IPC/audio queues, coalesced stale
  revisions, worker RSS <= 184.6 MB and same-session recovery after qdisc
  removal; diagnostic full-screen congestion limitation (existing 2 s RDPSND
  ingress deadline) is recorded in [Iteration 540](docs/ITERATION_540.md).
  Published 0.8.0 artifacts and tags remain immutable.
- Record remaining V1 gate assessment in
  [Iteration 539](docs/ITERATION_539.md): local synthetic manager soak for
  30 idle + 4 active media sessions (15.06 s, limit/startup/sibling/cleanup
  checks; `build/sys02-local-soak.json`) with live XRDP capacity still blocked
  by same-user reconnect policy/account constraints; explicit blockers for
  SYS-01 controlled impairment, GFX-04 scene/browser instrumentation, SYS-06
  physical/server matrix and SYS-07 v1.0.0 candidate provenance. Remaining
  gates stay unchecked. Published 0.8.0 artifacts and tags remain immutable.
- Close FILE-04 for the named local Astra Linux 1.7.5 / RED OS 7.3 XRDP PCM
  live profiles: baseline and loaded windows with active `glxgears` capture,
  pointer input, private control pings, PCM audio injection and a verified
  16 MiB redirected-drive transfer passed all fairness checks (input, control,
  audio-gap and capture latencies bounded with zero failures, IPC pending <= 3,
  zero IPC/audio backlog, verified remote/host SHA-256, joined cleanup and
  empty runtime). Evidence is in [Iteration 538](docs/ITERATION_538.md);
  published 0.8.0 artifacts and tags remain immutable.
- Close AUDIO-04 for the local native/Node suites and named Astra Linux 1.7.5 /
  RED OS 7.3 XRDP PCM live profiles: added Node cases for actual PCM/Opus
  fixture worker `SIGKILL`/`WORKER_FAILED` joined cleanup, stalled-source
  responsiveness before correlated reset, device Close/reopen clearing and
  stale epoch refusal; native `audio-tests` pass 496,167 assertions / 82 cases
  on Windows MSVC foundation/linked and GCC 8.3, focused Node suites pass
  39/44 with 5 explicit skips, and fresh live probes pass 24/24 checks per
  Linux platform with responsive capture during source stalls (max
  18.2/29.9 ms), zero queue backlog, public reset and Close/reopen recovery,
  worker hard-kill terminal cleanup, and malformed RDPSND PDU terminal failure
  through a local fault-injection proxy with empty runtime and preserved
  sentinel. Full Windows `pnpm check` passed 1,421 / 303 skipped / 0 failed
  across 1,724 tests ([Iteration 537](docs/ITERATION_537.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Close PRINT-09 for the named local/live Windows 10 browser-spool profile:
  native `browser-spool-tests` cover active/retained job counts, independent
  per-job/session/shared file quotas, a full bounded control queue and actual
  bounded-tmpfs `ENOSPC` rollback (360 assertions / 11 cases; hidden disk-full
  57 / 1; Windows CTest 36/36 + 56/56 and GCC 8.3 CTest 57/57), Node
  integration 7/7 covers missing worker seams, an older worker without the
  spool extension, slow control backpressure and stale locators, and nine
  live Windows 10 scenarios verify quota refusal without truncated jobs or
  duplicate notices, paused control delivery, worker hard-kill during an
  active spool draft and after a closed 157,670-byte job with stale locator
  refusal, strict certificate refusal and older-worker refusal without host
  printing; only owned worker runtime is removed and the foreign sentinel is
  preserved; full Windows `pnpm check` passed 1,417 / 303 skipped / 0 failed
  across 1,720 tests ([Iteration 536](docs/ITERATION_536.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Fix managed RDPDR drive announcement on older XRDP servers (Astra Linux
  1.7.5 / XRDP 0.9.23.1): the static gate now replays an early `Server User
  Logged On` after the capability exchange so redirected drives appear and
  transfer; normal ordering is unchanged. Added five-section gate regression
  (76 assertions; `rdpdr-device-tests` 7,537 assertions / 34 cases and GCC 8.3
  linked CTest 57/57), full `pnpm check` 1414 passed / 303 skipped / 0 failed,
  and the six-phase source/worker-bound combined desktop/audio/file load
  benchmark at 0/5/10% packet loss on Astra Linux 1.7.5/GCC 8.3 and RED OS
  7.3/GCC 11 ([Iteration 535](docs/ITERATION_535.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Add automatic pre-merge FreeRDP-built smoke coverage: a `freerdp-smoke`
  workflow builds the pinned 3.32.1 worker on Windows/MSVC and Linux/GCC 8.3
  for connection/IPC/protocol/native/build changes and runs worker start,
  strict/prompt certificate refusal and joined close/runtime cleanup checks
  ([Iteration 534](docs/ITERATION_534.md)).
- Harden SSH jump tunnel client ownership before release: the loopback
  listener now accepts only an exact HTTP CONNECT request authenticated by a
  per-session 256-bit token delivered through private worker IPC; foreign,
  unauthenticated, wrong-target and malformed clients are rejected before
  OpenSSH spawn/target contact. SSH jump requires
  `rdpServerName`/`rdpProxy`/`rdpProxyAuth`, preserves the original target
  identity and refuses restricted-admin combination. Isolation and linked
  worker checks pass 18/18 + 3/3
  ([Iteration 533](docs/ITERATION_533.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Fix `WorkerProcess.connect()` concurrent-attempt race: reserve the single
  connection attempt immediately before the first `await` after synchronous
  validation, reject later calls with `INVALID_STATE`, preserve retry after
  rejected capability/settings validation, and keep inventory/printer-cache
  preparation out of an in-flight connection. Focused regression passes 14/14
  (including appearance/IP retry checks in
  [Iteration 533](docs/ITERATION_533.md);
  [Iteration 532](docs/ITERATION_532.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close SYS-03 for the named local/installed/standalone profiles: revalidated
  runtime ownership/recovery/capacity/retirement suites (43 passed / 2
  Linux-only skips), native ownership/recovery tests, Windows standalone
  crash/recovery modes 10/10 and portable orphan recovery 1/1; retained public
  0.8.0 installed-service and connected-crash evidence covers Windows MSI/ZIP,
  Linux DEB/RPM/portable, Astra/RED OS, Windows Server 2025/Ubuntu 24.04 and
  npm consumers ([Iteration 531](docs/ITERATION_531.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Close CON-06 for the exposed settings and named live server categories: a
  Windows 10 superset session verifies NLA/TLS level/minimum TLS, IPv4 target
  selection, 1920x1080 dynamic resolution, touch, low-bandwidth quality/appearance,
  PCM 200 ms audio, text/HTML/image clipboard cap, managed drive, timeouts and
  DEBUG filtering together (nonblank frame, clipboard ready, sanitized logs,
  empty runtime); a 24-case matrix confirms unknown keys and unsupported
  display/media/security/auth/device/channel settings refuse with fixed codes
  before prompts. Focused unit suites pass 51/51
  ([Iteration 530](docs/ITERATION_530.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close FILE-03 for the named live managed-drive profile: Windows 10 remote
  application CRUD over `F03RW`/`F03RO` redirected shares (Unicode 131,111-byte
  create/read, nested rename, 65,599-byte replacement verified by host
  download, delete, read-only refusals with intact seed) plus traversal,
  NTFS hardlink, directory junction and device-name refusals; retained
  Astra/RED OS two-server isolation and native stale-handle/link evidence
  ([Iteration 529](docs/ITERATION_529.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close PRINT-08 for the named local/live Windows 10 browser-spool profile:
  24-page 157,638-byte PDF job with exactly one `printer.job.ready`, control
  disconnect/reattach, one listed job, byte-identical repeat downloads,
  concurrent 429 `FILE_BUSY`, mid-stream abort recovery, other
  session/principal/HEAD/range/post-close refusal, ordinary file-route
  isolation and empty runtime; native spool tests cover unfinished-job and
  private-draft separation
  ([Iteration 528](docs/ITERATION_528.md)). Full Windows `pnpm check` after
  Iterations 523-528 passed 1,412 / 299 skipped / 0 failed across 1,711 tests.
  Published 0.8.0 artifacts and tags remain immutable.
- Close PRINT-02 for the named linked/live RDP printer protocol scope: a live
  Windows 10 RDPDR redirected default printer on `TS001` with the installed
  `Microsoft Print To PDF` driver completed a real remote print job
  (54,802-byte PDF, single ready notice, one job, byte-identical repeat
  download, empty runtime); linked native printer/RDPDR and browser-spool
  suites pass, covering bounds, malformed refusal and completion/error status
  ([Iteration 527](docs/ITERATION_527.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close CLIP-01 for the named live clipboard matrix: fresh Windows 10 linked
  worker <-> owned remote Win32 clipboard fixture verifies bidirectional
  text/HTML/CF_DIBV5, two producer changes per format, stale-revision refusal,
  permission/lease boundaries, exact text quota and over-quota HTML/image
  refusals, accepted revoke clearing local and remote formats, secret-free logs
  and empty runtime; current clipboard unit suites 127/127; retained XRDP/Tk
  text and Edge OS/RDP profiles remain recorded
  ([Iteration 526](docs/ITERATION_526.md)). OS file clipboard remains disabled;
  published 0.8.0 artifacts and tags remain immutable.
- Close PRINT-01 for the named local/linked policy and peer-binding profiles:
  default-deny host-printer admission, bounded allowlist selection,
  invalid/stale cache/lease refusal, strict-TLS peer scope before cache setup,
  bounded cache/resource snapshots and content-free public diagnostics; unit
  59/59, linked integration 17 passed / 0 failed (12 Windows RWS1-only skips),
  Windows/Linux printer CTest targets pass; actual print jobs and OS spooling
  remain open ([Iteration 525](docs/ITERATION_525.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Close FILE-02 for the named local/OS disk-full profiles: current commit
  refusal, sharing refusal, renameat2 ENOSPC injection, bounded tmpfs partial
  short writes, 12 real native write failures with `FILE_DISK_FULL` refunds and
  fresh IO, plus verified retirement/recovery cleanup; retained Windows NTFS
  VHD/MSI and installed Astra/RED OS acceptance remain recorded
  ([Iteration 524](docs/ITERATION_524.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close FILE-01 for the named local and linked quota-boundary profiles: real
  HTTP/native per-file and per-session below/at/above limits, concurrent
  upload refusal, replacement, cancellation refund and quota return after
  success, refusal and worker termination; linked FreeRDP RDPDR exact-limit
  writes and shared-session refund; current Windows MSVC and Linux GCC 8.3
  CTest plus unit/integration reruns
  ([Iteration 523](docs/ITERATION_523.md)). Published 0.8.0 artifacts and
  tags remain immutable.
- Close GFX-01 for the named live server/codec profile matrix: Windows 10
  classic-24 and RDPGFX CAPVERSION_81/CAVIDEO-32, owned XRDP 0.9.21 classic
  fallback and XRDP 0.10.1 RDPGFX CAPVERSION_81/CAPROGRESSIVE+PLANAR, verifying
  readable 1080p text/first frame, cursor state/replay, 1280x720 resize and
  1920x1080 restoration, lease reattachment replay and empty runtime cleanup.
  AVC420 was not negotiated; AVC444/v2 is explicitly disabled/unsupported and
  true scaled output remains unsupported
  ([Iteration 522](docs/ITERATION_522.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close INPUT-02 for named live profiles: IBus Hangul OS IME composition on
  owned XRDP/GTK3 composes/commits `한글 ` in the real text buffer; Windows 10
  WinForms TextBox readback matches a committed multiline batch with Cyrillic,
  Japanese, U+1F600/U+1F680, combining acute, tab and LF-to-CRLF edit-control
  normalization; native Unicode partial-failure tests (3 cases/73 assertions)
  and focused Node input tests (16/16) verify no following unit/automatic retry.
  XRDP 0.9.21/0.10.1 non-ASCII committed events dropped, retained as explicit
  platform limitation ([Iteration 521](docs/ITERATION_521.md)). Published 0.8.0
  artifacts and tags remain immutable.
- Close SYS-05 for the named automated + live security-boundary regression:
  new linked-worker strict-certificate/argv/env/log/outcome sentinel test,
  71/80 focused tests passed (9 platform-gated skips, 0 failed), 6/7 capacity
  tests passed (1 Linux-only skip, 0 failed), live owned-XRDP TRACE session
  secret scan (`secretsAbsent`, `argvOnlyAllowed`, no leaked password, empty
  runtime) and measured restricted Docker baseline (UID 1000, read-only root,
  CapDrop ALL/zero caps, NoNewPrivs 1, Seccomp mode 2, bounded runtime tmpfs,
  401 unauthenticated sessions). AppArmor/SELinux is host-dependent and remains
  a recommendation, not a claimed tested profile
  ([Iteration 520](docs/ITERATION_520.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close INPUT-01 for the named live owned-XRDP/GTK3 keyboard layout matrix:
  public physical scancode input with remote XKB `us`/`ru`/`de` layouts yields
  exact editor readback (`hello!`, `AB`, Ctrl-left/right selection `z`/`y`,
  Russian `приветПФ`, German `yzé@€` with dead-key composition and AltGr),
  CapsLock/NumLock on-off keypad digits, ScrollLock, all left/right modifier
  keycodes, accepted certificate prompt, sanitized worker argv/environment, no
  credential leakage and empty runtime cleanup
  ([Iteration 519](docs/ITERATION_519.md)). Published 0.8.0 artifacts and tags
  remain immutable.
- Close GFX-02 for linked native and sanitizer/fuzz verification: Windows MSVC
  and Linux GCC 8.3 linked CTest admission/Gfx/GDI/DRDYNVC suites pass (6/6
  each), Windows linked peak RSS <= 95.5 MiB, Linux Clang 18 ASan/UBSan
  admission tests pass (peak <= 20.7 MiB) and both AVC/GFX-PDU libFuzzer
  targets complete 61 seconds with 865,865/3,717,269 runs, no crash or
  sanitizer report and peak 261/265 MiB under a 512 MiB limit; recovery of the
  next valid frame after refusal/rebinding is covered by existing GDI/Gfx
  tests ([Iteration 518](docs/ITERATION_518.md)). Published 0.8.0 artifacts and
  tags remain immutable.
- Close INPUT-04 for the named live owned-XRDP pointer/wheel matrix:
  independent Tk application readback confirms absolute coordinates, all five
  DOM buttons (`1,2,3,8,9` X press/release pairs), captured drag and one event in
  each vertical/horizontal wheel direction at 1920x1080, 1280x720 and restored
  1920x1080, with certificate prompt acceptance, sanitized argv/environment,
  no credential leakage and empty runtime cleanup
  ([Iteration 517](docs/ITERATION_517.md)). No product/wire code changed;
  published 0.8.0 artifacts and tags remain immutable.
- Add policy-gated SSH jump transport via `ssh` session route and trusted
  `SessionConfigPolicy.sshJump`/`SessionManagerOptions.sshJump`: exact allowed
  targets, host-owned private key and strict known-hosts files, single-use
  Node-managed OpenSSH `-W` loopback tunnel, strict host-key/key-only auth,
  preserved original target certificate/server-name validation, worker port
  normalization, lifecycle cleanup and manager reconnect with fresh tunnels.
  Refuses missing/mismatched policy, Gateway/proxy/IP-family selection and host
  printer/port bindings; no CONFIGURE/HELLO wire change or credential/key
  material in argv/environment/logs. Config unit tests, native-adapter
  admission, linked TLS-fixture tunnel tests and live RED OS jump-host XRDP
  verification pass; published 0.8.0 artifacts/tags remain immutable
  ([Iteration 516](docs/ITERATION_516.md)). See [SSH jump](docs/SSH_JUMP.md).
- Add capability-gated RDP Gateway configuration and private credential
  transport on `feature/rdp-gateway`: CONFIGURE schema 21, SECRET envelope limit
  8196 bytes, HELLO/`--capabilities` `rdpGateway` bit, same/separate/access-token
  modes, strict gateway certificate verification, gateway/proxy exclusivity and
  printer-cache/reconnect refusal. Local config, wire, native IPC and linked
  loopback TLS refusal/timeout/cancellation checks pass; live connection through
  a real supported Gateway remains open under CON-02. Published 0.8.0 artifacts
  and tags are unchanged.
- Add privileged policy-gated restricted-admin / pass-the-hash target
  authentication on `feature/restricted-admin`: CONFIGURE schema 22, private
  SECRET password or 32-hex NT hash, HELLO `rdpRestrictedAdmin` bit, native
  FreeRDP RestrictedAdmin/ConsoleSession/NLA/PasswordHash mapping with log
  redaction and secret wipe, Windows WinPR SSPI plus bundled legacy-provider
  environment, and Linux installed-worker legacy-provider discovery when
  `lib/ossl-modules/legacy.so` exists. Live Windows 10 checks with Samba AD
  domain/local administrators pass password, NT-hash, explicit NLA and
  uppercase-hash logons with stable nonblank desktop frames for both Windows
  and Linux-linked GCC 8.3.0 workers, and wrong secrets end
  `RDP_AUTHENTICATION_FAILED`; the target requires `DisableRestrictedAdmin=0`
  and a non-admin domain account gets the Windows account-restriction screen
  and logoff, not a desktop. Iteration 512's 12,915-byte frame was the initial
  blank framebuffer; corrected in [Iteration 513](docs/ITERATION_513.md). Wider
  Windows Server/domain OS profiles remain open. Published 0.8.0 artifacts and
  tags are unchanged.
- Add the repeatable live viewer `--resize-loop-test` mode and close GFX-03 for
  named RED OS 7.3 XRDP, Astra Linux 1.7.5 XRDP and Windows 10 profiles:
  six resize/restore cycles across three sizes while sending wheel/pointer
  input, strictly monotonic display generations/configurations, fresh
  keyframes, zero queued/decoder/buffered bytes and max worker RSS
  229.5/145.2/214.8 MiB with cursor/display replay and empty runtimes
  ([Iteration 515](docs/ITERATION_515.md)). No product/wire code changed;
  published 0.8.0 artifacts and tags remain immutable.
- Record independent proxy and explicit file-clipboard verification closing
  CON-03 and CLIPFILE-01: live **Squid 6.14** HTTP CONNECT and **Dante 1.4.4**
  SOCKS5 on RED OS 7.3 accepted authenticated Linux-linked GCC 8.3.0 and Windows
  bundled worker sessions with exact XRDP certificate verification and JPEG
  frames, rejected wrong proxy credentials without direct fallback, timed out
  cleanly on both Linux-worker schemes, kept proxy/RDP secrets out of
  argv/environment/logs/outcomes and cleaned runtimes. Focused linked proxy
  tests passed 14/14; file clipboard remains explicitly disabled with
  `clipboardFiles: false` and pre-start refusal in every direction (17 focused
  tests passed, 5 unrelated skips). No wire code changed; published 0.8.0
  artifacts and tags remain immutable
  ([Iteration 514](docs/ITERATION_514.md)).
- Record live Windows 10 authentication-refusal and sibling-session survival
  evidence closing CON-05 after nonblank desktop revalidation: correct local
  credentials reached a 109,743-byte desktop frame, wrong password ended
  `RDP_AUTHENTICATION_FAILED`, the sibling stayed connected with the nonblank
  desktop frame recaptured after refusal and after the failed worker closed,
  and both runtimes were empty ([Iteration 513](docs/ITERATION_513.md)).
  Iteration 512's 12,915-byte captures were blank initial frames and are not
  counted as desktop evidence; FreeRDP auto-reconnect cookie handling remains
  open.

## 0.8.0 - 2026-12-25

Scoped connection-core capability release published in ten exact npm packages,
five GitHub Releases and final standalone distributions. Registry provenance,
public repository/tag identities, final standalone hashes, hosted Windows Server
2025/Ubuntu 24.04 installed acceptance, post-publication Windows MSI resource
qualification, eight fresh public registry-only consumers and final public
DEB/RPM Astra Linux 1.7.5/RED OS 7.3 0.7.0-to-0.8.0 upgrades pass on final
public bytes. Prepublication exact-archive consumers, SBOM/secret/MSI-policy
audits and native/compiler CTest remain separately recorded source/build
evidence.
[Accepted scope, exact archives and limits](docs/RELEASE_0_8_0.md#public-delivery).

- Add explicit authenticated HTTP CONNECT and SOCKS5 RDP proxy routes with IPv4
  and IPv6 endpoint/target validation and ambient-proxy suppression. Local
  fixture proxies and live lab XRDP checks pass; independently deployed proxy
  products and live proxy refusal/timeout profiles remain explicit CON-03
  limitations.
- Add explicit OpenSSL TLS security level and certificate server-name
  configuration with pre-start validation and capability gating.
- Add persistent certificate trust with explicit remember/forget decisions,
  strict changed/expired/wrong-name refusal and bounded private directory
  storage.
- Add bounded worker-replacement reconnect with joined old-worker retirement,
  token/lease invalidation, certificate-store recheck and sibling survival.
  Live authentication-refusal evidence and FreeRDP auto-reconnect cookies stay
  excluded under the explicit CON-05 limitation.
- Add optional manager idle-session timeout for inactive attachments and safe
  input release across reset, detach, close and reconnect; live owned-XRDP X11
  release checks pass on exact Astra 1.7.5 and RED OS 7.3.
- Add per-session FreeRDP diagnostic logging with native bounded redaction,
  default-off behavior and host-only callbacks.
- Keep inherited host printer/serial/parallel/Stage 8 paths experimental/private,
  opt-in and outside accepted 0.8.0 claims; physical redirection, OS file
  clipboard, RemoteApp/RAIL and remaining V1 matrices stay open.

## 0.7.0 - 2026-10-30

Bridge-host metadata inventory is published in ten exact npm packages,
five GitHub Releases and final standalone distributions. Eight fresh registry
consumers and final public installer/0.6.0 upgrade checks pass on Windows,
Ubuntu, Astra and RED OS. See [accepted scope and exact archives](docs/RELEASE_0_7_0.md#public-delivery).

- Add bounded bridge-host device inventory to the private worker and Node SDK,
  with CUPS/PCSC/libusb/device-node providers, explicit incomplete/refusal states,
  single-use discovery lifecycle and matching exports in all four adapters.
  Physical device redirection remains separately gated.
- Add an operator-only standalone inventory command, verified in exact portable
  and installed 0.7.0 distributions, including Linux service-account inventory.
- Join native download closure before completing HTTP responses, including
  empty files, so a following operation can reuse the session's file service.
- Prepare SHA-512-pinned source companions when dependency binaries are restored
  from cache; preserve strict source/SBOM verification in native npm packaging.

## 0.6.0 — 2026-10-29

Managed files and redirected drives are published in ten exact npm packages,
five GitHub Releases and final standalone distributions. Fresh Windows/Linux
registry consumers, four-platform installer acceptance and actual final
Astra/RED OS installed-service file/RDP checks pass.
[Accepted scope and exact archives](docs/RELEASE_0_6_0.md).

- Add opt-in session-managed storage and streaming HTTP file routes with
  authenticated ownership, opaque locators, bounded quotas, cancellation and
  worker-owned cleanup. Configure the policy in each Node adapter or the
  standalone server.
- Redirect selected sandbox scopes through guarded RDPDR drives, including
  the `thinclientDrives` alias and independently enforced read-only shares.
  Preserve Unicode file paths/content and bounded full share names.
- Support the tested Windows and XRDP file workflows: create/read/write,
  resize, rename, directory operations and deletion. Windows compatibility
  handles empty-root CREATE, standard NO_RECALL/no-follow opens and terminated
  preferred aliases. With audio off, Windows receives a guarded zero-format
  RDPSND companion without host sound, sample queues or audio publication.
- Keep OS file-manager Ctrl+C/Ctrl+V explicitly deferred:
  `clipboardFiles: false`. Managed drives and HTTP transfer do not implement
  file clipboard. Whole Stage 7, arbitrary-server compatibility and exact
  public 0.6.0 delivery acceptance remain open.

[Configuration, API and limits](docs/FILES.md),
[source and application evidence](docs/DEVELOPMENT.md#prepared-windows-managed-file-application-check).

## 0.5.0 — 2026-10-27

All ten exact npm packages are public as latest 0.5.0; five GitHub Releases and
OIDC workflows pass. Four fresh registry-only consumers pass per OS. All seven
final standalone files are public/downloaded/hash-verified; final public DEB/RPM
0.4.0 upgrades pass Astra/RED OS, separately from Windows/Ubuntu hosted acceptance.
Versioned checks retain eight desktop profiles and three actual PNG application
profiles with exact published native bytes. [Accepted scope and delivery](docs/RELEASE_0_5_0.md#public-delivery).

- Preserve Windows extended-length executable paths when launching the verified
  runtime recovery helper. A deeply installed npm runtime can be readable after
  canonicalization but fail CreateProcess with ENOENT without its path prefix.
  Recovery ownership, cohort hashes, deadlines and joined cleanup are unchanged.

- Add opt-in negotiated image clipboard alongside text/HTML. Allocation-free
  packed DIB/DIBV5 inspection and RGBA8 conversion, canonical DIBV5 writes,
  bounded C++/TypeScript inner records and versioned worker negotiation feed
  typed public image read/write operations over RWC1. Formats share controller
  authority, one transfer flight, item quotas, revision and joined revoke.
  Native DIBV5 write admission includes its header under the 16 MiB item cap.
  [Native contract](docs/CLIPBOARD_TEXT.md#shared-native-image-owner-in-development),
  [private IPC](docs/CLIPBOARD_IPC.md#private-image-handoff-in-development),
  [public control](docs/CLIPBOARD_CONTROL.md#image-control-extension-in-development).
- Add explicit image ClipboardItem Paste/Send/Get/Copy/Clear actions, bounded
  previews and independent image selection in the reference connection form.
  The browser byte client shares text/HTML credit, deadlines and cleanup. PNG
  conversion uses one disposable worker with cancellation and a finite deadline.
  Automatic conversion profiles cover non-square opaque pixels, representable
  alpha and near-16-MiB input; this does not promise arbitrary alpha/color-space
  fidelity or universal browser Clipboard API availability.
  [Actions and limits](docs/CLIPBOARD_BROWSER.md#explicit-image-actions-in-development).
- Verify named real Edge opaque PNG OS and RDP application roundtrips through
  Windows and Linux workers, including Linux RWS1/framed IPC, exact pixels in
  both directions, a newer remote revision, strict approved certificate and
  joined cleanup. Hosted and versioned npm/standalone acceptance remain separate;
  published 0.4.0 does not contain this image capability.
  [Actual application scope](docs/CLIPBOARD_BROWSER.md#actual-image-rdp-application-checkpoint).

## 0.4.0 — 2026-10-26

HTML implementation and versioned distribution acceptance pass. All ten exact
npm packages, five GitHub Releases and stable standalone installers are public.
Four fresh registry-only consumers pass on each OS; final public DEB/RPM upgrades
from 0.3.0 pass Astra 1.7.5 and RED OS 7.3.
[Public delivery and retained CI failures](docs/CLIPBOARD_BROWSER.md#040-public-delivery).

The source feature is merged at `6f21ce7`. Ten exact archives pass independent
Windows/Linux consumers and npm dry runs. Installed upgrades from 0.3.0 pass
Windows/Linux CI, Astra 1.7.5 and RED OS 7.3. Eight actual desktop profiles and
the actual Windows 0.4.0 HTML application roundtrip pass separately.
[Acceptance, exact archives and remaining delivery gates](docs/CLIPBOARD_BROWSER.md#040-versioned-distribution-acceptance).

- Add opt-in HTML clipboard alongside Unicode through native CLIPRDR, private
  IPC, public session/control API and explicit browser Paste/Send/Get/Copy
  actions. Preserve selected byte ranges and bounded static formatting without
  importing unselected context or executing markup. Both formats share one
  flight, quota, revision and revocation owner.
- Verify named Windows/Edge OS and remote-application roundtrips through Windows
  and Linux workers, including Linux RWS1/framed carriers, a new remote revision
  and cleanup. Verify explicit HTML refusal against the owned Unicode-only XRDP
  peer. These source profiles do not establish published 0.4.0 artifact support.
  [Contract, profiles and limits](docs/CLIPBOARD_BROWSER.md#html-selection-conversion-and-clipboarditem-actions-in-development).

- Add actual cross-principal runtime privacy gates to CI: Windows LocalService
  and distinct Linux UIDs cannot access or recover another owner's private
  live/sibling/orphan directories. Owner liveness and joined cleanup survive.
  This is test/CI acceptance; 0.3.0 archive bytes remain unchanged.
  [Evidence and limits](docs/RUNTIME_RECOVERY.md#cross-principal-acceptance).

## 0.3.0 — 2026-10-25

- Add bounded orphan runtime recovery to Node and all four adapters, with
  independent Node ownership endpoints, native exclusive marker locks and a
  verified worker/helper cohort. Live, uncertain, legacy and unknown content
  is preserved; no recursive deletion or process termination is used.
- Run standalone recovery before readiness. Support Windows elevated marker
  ownership without broadening directory or ACL grants. Preserve Linux helper
  executable permissions after npm installation and regenerate installed ELF
  cohort hashes after RPATH transformation.
- Keep physical helper capacity until confirmed close, with finite scanning,
  admission and cancellation budgets. Add exact installed-consumer recovery
  checks and explicit 0.2.5-to-0.3.0 installer upgrade acceptance.

Full linked checks pass Windows 1044/70 skips and Linux 1024/92; native CTest
38/39, eight exact adapter consumers, both portable formats, four installed OS
upgrade profiles and eight actual desktop profiles pass. Source, sanitizer/fuzz,
GCC8.3 and combined installer CI pass. All ten archive bytes are frozen.
[Exact acceptance, limitations and retained failures](docs/RUNTIME_RECOVERY.md#030-local-release-acceptance).
All ten exact npm archives and five GitHub Releases are public. Five OIDC
workflows, fresh registry-only consumers on both OSes, final standalone downloads
and public DEB/RPM upgrades on Astra/RED OS pass.
[Public delivery](docs/RUNTIME_RECOVERY.md#030-public-delivery).
The full original Stage 1/V1 and expanded Node/addon sanitizer matrix remain open.

### Preparation history (superseded by the acceptance above)

- Keep recovery-helper child capacity reserved through confirmed process/stdio
  close, including after a close deadline. At most four helper children can
  remain outstanding; logical failure or `exit` alone cannot admit another.
- Regenerate the worker/recovery-helper cohort from installed executable bytes
  after ELF RPATH replacement. Verify both staged and flattened cohorts before
  creating a native npm archive; mismatched installed artifacts are refused.
- Admit the bounded standalone recovery report before service readiness and
  leave managed directories to SDK recovery during Windows host restart.
  Windows supervisor and portable checks pass; Linux/installer release
  acceptance remains pending.
- Verify the native worker/helper cohort before enabling managed session
  directories. Add bounded `recoverRuntimeSessions` to Node and all four server
  adapters; preserve live/uncertain/legacy objects and join helper cancellation.
  Standalone invokes it before listening; installed startup/release acceptance
  remains pending.
- Add an internal native runtime recovery helper: independently check Node
  ownership, native marker locks, safe directory metadata and bounded contents;
  remove only known orphan metadata and an empty directory. Build/install a
  SHA-256 cohort manifest for the worker/helper. SDK activation remains pending.
- Add native schema-1 runtime ownership locks before worker HELLO. A concurrent
  worker cannot claim the same marker; malformed, linked and unsafe metadata
  is refused. SDK activation and automatic crash recovery remain in development.
- Refuse unsafe Linux runtime roots before starting a worker: foreign UID,
  group/other write permission and symlink roots now return the fixed
  `RUNTIME_DIRECTORY_REFUSED`. Existing directories are never repaired. Broader
  multi-user isolation and simultaneous crash recovery remain in progress.
- Use browser-compatible loopback ports consistently in adapter, external npm
  consumer and standalone tests. This removes intermittent Fetch `bad port`
  failures on hosts with low ephemeral port ranges; generated GitHub adapter
  tests include the shared helper and retain independent package imports.

## 0.2.5 — 2026-10-24

Accepted local standalone web service release: bounded public config/JWT owner
identity and approved RDP targets, private Node runtime, Windows supervisor,
portable ZIP/TGZ and MSI/DEB/RPM service installers. Windows/Ubuntu/Astra/RED OS
0.2.4→0.2.5 upgrade/lifecycle checks, eight actual desktop profiles and all four
exact npm adapter consumers on both platforms pass. Full linked checks:
Windows 1002/63 skips, Linux 977/90, zero failures; fresh native CTest36/37.
Hosted source/sanitizer/fuzz and combined installer verification pass.

Stable npm/GitHub/main installer publication and fresh registry-only consumers
remain separate gates; the unstable candidate is not the stable release.
[Local acceptance](docs/ITERATION_455.md), [service contract](docs/STANDALONE.md).
The original full V1 TODO remains open. Following delivery, cleanup and docs
consolidation, feature development continues in new tested/released branches
under the user’s updated instruction.

## 0.2.4 — 2026-10-23

Accepted local Express release with root middleware and same-port HTTP/HTTPS/WS.
Full checks: Windows 951 pass / 61 skips, Linux 928 / 87, zero failures. Fresh
CTest passes MSVC 36/36 and exact GCC 8.3 37/37. Ten exact README-complete
archives pass bounded audit, SensNyaha repository binding and npm dry-run;
all four external consumers/reinstall matrices and all eight versioned
Astra/RED OS Express desktop profiles pass. All ten exact npm archives and five
GitHub Releases are now public; hosted workflows and four fresh registry-only
consumers pass Windows/Linux. Nine existing names publish via OIDC; Express
uses its separately authorized initial approval and verified trust setup.
The old 0.2.3 approval queue remains stopped.
[Local release acceptance](docs/ITERATION_438.md),
[publication acceptance](docs/history/iterations/401-450.md#iteration-441).

- Implement Express 5 root middleware on the accepted HTTP core, retaining
  strict raw-body limits, selective upgrades and joined lifecycle. Add public
  type/browser exports, independent consumer checks and real-project guides.
  Feature checks pass Windows 951/61 and Linux 928/87, external/reinstall 11/11
  on both and all eight actual Astra/RED OS desktop profiles. Separate aligned
  release checks also pass; public publication remains separate.
  [Feature evidence](docs/history/iterations/401-450.md#iteration-435).

## 0.2.3 — 2026-10-23

Accepted node:http/node:https distribution with explicit same-port HTTP/WS
dispatch. Fresh aligned CTest: MSVC 36/36, exact GCC 8.3 37/37. Full checks:
Windows 941 passed / 61 skipped, Linux 918 / 87. Nine exact README-complete
archives pass audits/dry-run, external HTTP/NestJS/Fastify consumers and reinstall;
all eight versioned Astra/RED OS HTTP desktop profiles pass. Registry publication
remains separate. [Release acceptance](docs/ITERATION_433.md).

- Add the node:http/node:https adapter on its own branch:
  explicit same-port request delegation, selective WS ownership, bounded mounts
  and joined host-owned lifecycle. Windows/Linux external consumers and full
  checks, HTTPS/WSS and eight installed-package Astra/RED OS desktop profiles
  pass. Aligned release checks pass; registry publication remains separate;
  [feature evidence](docs/history/iterations/401-450.md#iteration-431).

## 0.2.2 — 2026-10-22

Accepted NestJS distribution with Express and FastifyAdapter. Fresh aligned
native CTest: MSVC 36/36, exact GCC 8.3 37/37. Full checks: Windows 932 passed /
61 skipped, Linux 909 / 87. Exact Windows/Linux NestJS and Fastify consumers,
uninstall/reinstall and eight versioned Astra/RED OS H.264/JPEG profiles pass.
Eight README-complete archives pass integrity audits and npm dry-run; registry
publication is pending. [Release acceptance](docs/ITERATION_429.md).

Subsequent publication is complete: all eight exact archives are public and
fresh registry-only Windows/Linux NestJS consumers pass strict TypeScript and
15/15 each. [Publication acceptance](docs/history/iterations/401-450.md#iteration-437).

- Add NestJS module on its separate feature branch: DI
  configuration, shared-port Express/FastifyAdapter routing and existing native
  session/media core. Windows/Linux external npm consumers, strict declarations,
  HTTPS/WSS, lifecycle/admission and real installed-package Astra/RED OS desktop
  profiles pass for both adapters. Aligned release checks pass; publication remains separate;
  [feature acceptance](docs/history/iterations/401-450.md#iteration-427).

- Add explanatory root README files to every publishable JS package and both
  native runtime templates. Check discovered packages during `pnpm check` and
  actual tarballs during native packaging/external Fastify consumer acceptance.
  The immutable 0.2.1 artifacts predate this requirement; README changes ship
  in 0.2.2 without changing earlier accepted bytes or the reserved adapter versions.

## 0.2.1 — 2026-10-22

Accepted Fastify distribution, immutable `v0.2.1`. Final full checks: Windows
915 passed / 61 skipped, Linux 892 / 87 skipped; clean linked native CTest
MSVC 36/36, GCC 8.3 37/37. Exact Windows npm/Linux pnpm consumers and current
Astra/RED OS installed-package desktop profiles pass.
[Final acceptance and registry publication status](docs/ITERATION_424.md).

All seven exact accepted archives are now published to npm as 0.2.1. Public
integrity checks and fresh registry-only Windows/Linux consumers pass, including
strict declarations, host HTTP/WS coexistence and actual native TLS rejection.
[Publication evidence and package links](docs/history/iterations/401-450.md#iteration-426).

- Fastify 0.2.1 embedding with encapsulated prefixed HTTP/WS,
  host-owned upgrade dispatch, bounded optional session diagnostics and packaged
  reference browser assets. External npm/pnpm consumers and actual Astra/RED OS H.264/JPEG,
  resize/restoration and reattachment pass with installed native npm packages.
  [Implementation/evidence](docs/history/iterations/401-450.md#iteration-419), [usage](docs/FASTIFY_USAGE.md).
- Matching native runtime packages include ready worker/IPC components,
  private FreeRDP dependencies, notices and pinned LGPL corresponding sources
  with their exact build recipes/patches. Installation requires no compiler
  or system FreeRDP. Windows x64 and Linux x64/glibc are the supported package
  profiles; this does not imply arbitrary OS/CPU support or new device support.
  [Runtime installation](docs/NATIVE_NPM_RUNTIME.md).
- MIT license for project-owned code, as selected by the user. Third-party
  dependency notices retain their own terms.

## 0.2.0 — 2026-10-22

Stable `v0.2.0`. Final checks: Windows 905 passed / 61 skipped; Linux 882 /
87 skipped; native CTest MSVC 36/36 and GCC 8.3 37/37. Full V1 and installer
acceptance remain open. Fastify same-port npm integration targets **0.2.1**
on its own feature branch under the explicit [0.2.x delivery policy](docs/VERSIONING.md).

- Product/native versions and package/runtime/SBOM archive selectors agree on
  the release version; current archive selection preserves older releases.
  [Release preparation and artifact evidence](docs/ITERATION_418.md).
- GCC 8.3.0 source support for the required Astra Linux 1.7.5 target, retaining
  C++20 mode and bounded compatibility facilities in `bridge::compat`.
  Mandatory RED OS 7.3/GCC 11 and MSVC linked checks pass. Private CUPS,
  numactl and libfuse build corrections preserve the pinned dependency versions.
- Actual Astra and RED OS public Edge H.264/JPEG desktop, resize/restoration,
  viewer reattachment and cleanup. A bounded legacy XRDP format proposal is
  validated before pinned RDPSND ignores it; microphone policy remains gated.
  [Current evidence and retained failures](docs/history/iterations/401-450.md#iteration-417).
- Exact GCC 8.3 container foundation CI recipe, locally verified with CTest
  20/20; hosted execution remains separate. Strict installed Linux runtime
  closure and relocation pass. [Build/package evidence](docs/history/iterations/401-450.md#iteration-411),
  [CI scope](docs/history/iterations/401-450.md#iteration-413).

- Named owned XRDP 0.10.1 / prepared Tk / headed Edge Unicode Clipboard API
  roundtrip acceptance, including emoji/multiline text, repeated Copy and new
  RDP connections, permission refusal, revoke and joined cleanup. Adds an
  independent fixed Unicode-capable lab profile and a fixture Copy ownership
  notification; production code, native artifacts and dependency pins are
  unchanged. Full check: 900 passed / 61 skipped. [Evidence](docs/history/iterations/401-450.md#iteration-404).
  Old XRDP 0.9.x surrogate conversion and wider Stage 7 gates remain open.

## 0.1.0 — 2026-10-21

Stable practical MVP for the [named accepted profiles](docs/MVP_ACCEPTANCE.md).
All product manifests already declare 0.1.0; this release formalizes the stable
MVP boundary and adds a version consistency gate.

- Public Node API with one native FreeRDP worker per session; Windows and XRDP
  desktop, H.264/JPEG, cursor, resize and viewer reattachment.
- Actual Windows Unicode Clipboard API ↔ CLIPRDR ↔ Notepad in both directions,
  explicit permission/refusal/revoke and cleanup; keyboard/mouse acceptance.
- User-accepted Windows Opus/200 ms listening, including the joint 30-minute
  H.264/input/Clipboard observation. Measured discontinuities remain visible.
- Fresh-controller inherited-button recovery and bounded XRDP zero-trailer
  CLIPRDR normalization, with strict certificate verification and pinned inputs.
- Active owned-XRDP 30-minute observation, named CPU/RSS failure/cleanup cases
  and short two-account coexistence. Windows/Linux linked regression passes.

Evidence: [joint Windows](docs/history/iterations/401-450.md#iteration-403),
[active XRDP/current Release](docs/history/iterations/401-450.md#iteration-401),
[Windows/Linux regression](docs/history/iterations/401-450.md#iteration-402).
Run: [MVP runbook](docs/MVP_RUNBOOK.md).

Known limits include nonzero audio epoch/underflow counters, an earlier
unclassified Get failure, unaccepted repeatable XRDP Clipboard ownership and
the deferred full V1 device/drive/advanced-connection/platform matrix. These
remain recorded; stable MVP does not mean all V1 requirements are complete.
