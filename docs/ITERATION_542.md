# Iteration 542 - Event-driven media scheduling and GFX-04 H.264 latency closure on named scenes

Development work on `perf/gfx-04-event-latency` (base `master` `d2fd4c5`).
No public browser/HTTP/WebSocket wire contract or product version changed.
Workspace remains **0.8.0**; immutable `v0.8.0`
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. **GFX-04 and SYS-04 remain unchecked**: the primary H.264 path now
meets the 40 ms worker paint-to-send p95 budget on all three named Astra Linux
1.7.5 XRDP 8 s scenes, but the JPEG fallback still exceeds it on
static-text/scrolling, and wider profiles, 30-minute soak and the complete
performance report remain open.

## Changes

- **Private event wakeup:** HELLO extension bit **1073741824**
  (`mediaDirtyNotify`, requiring `connectCore`) and kind **70** `MEDIA_DIRTY`
  (requestId 0, 8-byte big-endian nonzero dirty revision). Linked workers emit
  at most one outstanding wakeup after the first capture when the dirty revision
  advances with no capture pending. Node validates strict increasing revisions
  and exposes `onMediaDirty` only for capable workers; older workers keep the
  legacy polling path and older Node peers refuse the extended worker before
  connection. Known extension mask is now **2147483647**.
- **Bounded wakeup slot:** `OutputQueue` adds one coalesced latest `MEDIA_DIRTY`
  slot before video; new updates replace unsent wakeups and increment
  `replaced_media_dirty`; malformed/uncorrelated wakeups are refused. Queue
  maximum is now 89 records / 26,091,227 wire bytes plus the in-flight writer
  record, covered by `output_queue_tests`.
- **Event-driven Node media:** `installMedia` subscribes to the media lease's
  optional `onMediaDirty`, pulls immediately when render credit is free and
  defers one dirty flag while a frame is in flight or a display epoch is
  changing. A 1 s unchanged poll is only a missed-wakeup fallback; legacy
  workers retain the existing capped polling schedule. The native FPS interval
  still applies to every capture.
- **Bounded capture settling:** after the FPS interval is satisfied, a changed
  non-forced capture waits for up to 4 ms of paint quiet (8 ms maximum request
  age) before snapshotting the latest GDI state. Initial revision zero, forced
  IDR, unchanged replies and ending captures skip the settle. Paint revisions
  remain monotonically coalesced; no raw-frame queue was added.
- **H.264 conversion/encode latency:** BGRA-to-I420 conversion uses direct row
  pointers without per-pixel clamp branches while preserving limited-range
  Rec.601 values; OpenH264 keeps screen-content real-time Baseline CAVLC with
  frame skipping/discontinuity, but disables scene-change detection, background
  detection and adaptive quantization. No codec/dependency changed.
- Updated unit/integration coverage: `native/ipc/tests.cpp` (kind 70 payload and
  correlation bounds), `output_queue_tests.cpp` (wakeup validation/coalescing
  and full queue bounds), `tests/unit/protocol.test.mjs` (build bit/kind 70
  bounds), `tests/integration/media.test.mjs` (event pull without polling,
  coalescing while render credit is pending), and session-manager/media lease
  wiring. Documentation updated in `IPC_FOUNDATION.md`, `PROTOCOL.md`,
  `VIDEO_QUALITY.md`, `MEDIA_H264.md`, `MEDIA_JPEG.md`, `PERFORMANCE.md`,
  `DEVELOPMENT.md`, `TODO.md`, `CHANGELOG.md` and the acceptance matrix.

## Live Astra XRDP measurement

- Host Windows x64, Edge 159 headless, rebuilt Release bundled worker
  `build/bundled/rdp-worker.exe` SHA-256
  `7d422bbfe87b603a05a603a1c241c546ed56ffa74c34745057a8d28b8669144b`
  with regenerated runtime manifest, connecting to restored Astra Linux 1.7.5
  XRDP VM via `127.0.0.1:13392`.
- 1920x1080; fresh local API server, session and browser page per scene; 1.2 s
  warm-up then 8 s; certificate prompt accepted with the existing confirmed
  fingerprint. Scenes: static-text and scrolling `xterm` 120x45, video
  (`glxgears` 900x650). Same probe as Iteration 541, unchanged probe SHA-256
  `4a8cb5e2afb9d5d713814aab6845d4885af590dff25810b12e5cad257b37b973`;
  local runner `build/current-validation/gfx04-run-542.py` remains ignored.
- All runs: `failure: null`, `secretLeaked: false`, joined cleanup and zero
  runtime leftovers. Astra VM was returned to `VMState="saved"` after probes.

### Primary H.264 (two fresh runs)

| Scene | Run 1 (542c) paint-to-send mean / p95 / max | Worker encode p95 | Browser decode/render p95 | Browser queue p95 | Cursor transport p95 | Run 2 (542b) paint-to-send p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| static-text | 22.95 / **35.687** / 39.524 ms | 24.280 ms | 1.8 ms | 0.2 ms | 2 ms | **37.211 ms** |
| scrolling | 22.35 / **35.098** / 50.512 ms | 24.130 ms | 1.7 ms | 0.2 ms | 2 ms | **36.974 ms** |
| video | 21.68 / **34.165** / 37.166 ms | 27.699 ms | 1.6 ms | 0.2 ms | not triggered | **32.028 ms** |

Run 1 frames: 99 static-text / 223 scrolling / 234 video. Run 2 frames: 86 /
218 / 228. Both runs meet the 40 ms worker paint-to-send p95, 30 ms browser
decode/render p95 and 150 ms browser queue p95 budgets on the named scenes.

### JPEG fallback (informational; still over budget)

| Scene | Frames | Worker encode p95 | Paint-to-send mean / p95 / max | Browser decode/render p95 | Browser queue p95 | Cursor transport p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| static-text | 84 | 9.042 ms | 20.48 / **51.182** / 55.016 ms | 19.2 ms | 1.6 ms | 3 ms |
| scrolling | 174 | 8.227 ms | 20.83 / **44.688** / 53.190 ms | 19.2 ms | 2.1 ms | 6 ms |
| video | 176 | 7.902 ms | 18.72 / 38.508 / 44.234 ms | 15.9 ms | 0.8 ms | not triggered |

The JPEG fallback remains over 40 ms on static-text and scrolling. Raising
the JPEG cap was prototyped and rejected: the single-in-flight render credit
(~16–20 ms JPEG decode) plus 20–60 FPS scheduling and capture settling still
stack past 40 ms; the fallback retains its documented 20 FPS ceiling. Its
video scene passes paint-to-send, and all three scenes pass browser
decode/render (<=30 ms) and browser queue (<=150 ms).

### Encoder benchmark

Windows/MSVC Release `h264-benchmark.exe` on the same host, three runs x 40
frames at 1920x1080 (test-only executable; not browser latency):

| Threads | Total p95 range | Convert p95 range | Compress p95 range |
| ---: | ---: | ---: | ---: |
| 4 | 19.381–27.069 ms (median 25.942) | 2.732–4.290 ms | 15.398–22.881 ms |

Iteration 331's released benchmark total p95 range was 33.730–39.882 ms
(convert 12.764–13.561 ms, compress 24.837–26.785 ms). These are encoder-stage
samples, not full bridge or browser latency.

### Evidence files (ignored local artifacts)

- H.264 run 1: `build/gfx04-542c-astra-h264-{static-text,scrolling,video}.json`
  (`4a9c039b...`, `7e321f87...`, `fc114b3f...`) and `build/gfx04-542c-h264.log`.
- H.264 run 2: `build/gfx04-542b-astra-h264-{static-text,scrolling,video}.json`
  (`fe7e8879...`, `ee520f9c...`, `d469dd49...`) and `build/gfx04-542b-h264.log`.
- JPEG: `build/gfx04-542-astra-jpeg-{static-text,scrolling,video}.json`
  (`6283790f...`, `6793ffd1...`, `c2845e91...`) and `build/gfx04-542-jpeg.log`.
- Encoder benchmark: `build/iteration-542-h264-benchmark.log`.

## Checks

- Windows/MSVC `build/foundation` complete CTest: **36/36 passed**
  (`build/iteration-542-foundation-ctest.log`); `ipc-tests` **160,099
  assertions / 152 cases**, `h264-tests` **224 assertions / 5 cases**
  (`build/iteration-542-ipc-tests.log`, `build/iteration-542-h264-tests.log`).
- Focused Node suites (`protocol`, `config`, `media`, `worker`,
  `viewer-pipeline-observation`): **73/73 passed** (`build/iteration-542-focused-node.log`).
- GCC 8.3.0 container `bridge-gcc83-linux-linked`: rebuilt `ipc-tests` passed
  CTest 1/1, `h264-tests` passed CTest 1/1, and the linked `rdp-worker`
  rebuilt successfully (`build/iteration-542-gcc83-ipc.log`,
  `build/iteration-542-gcc83-h264.log`, `build/iteration-542-gcc83-worker.log`).
- Windows/MSVC Release `h264-benchmark`: three runs, 4-thread total p95
  19.381 / 25.942 / 27.069 ms (`build/iteration-542-h264-benchmark.log`);
  rebuilt bundled worker SHA-256
  `7d422bbfe87b603a05a603a1c241c546ed56ffa74c34745057a8d28b8669144b`.
- Full Windows `pnpm check` passed exit 0: **1,423 passed / 303 skipped / 0
  failed / 0 cancelled** across 1,726 tests, 744,378 ms
  (`build/iteration-542-pnpm-check.log`).
- No product version/tag or published artifact changed; version check reports
  `0.8.0` across 10 manifests and immutable `v0.8.0` remains
  `4448823340a0a20d68781d71bc1753ee34f113d0`.

## Outcome

Primary H.264 worker paint-to-send now passes all three named Astra XRDP scenes
in two fresh runs with the rebuilt worker; the previous static-text/scrolling
miss is resolved for this named profile. GFX-04 and SYS-04 remain unchecked
because the JPEG fallback still exceeds 40 ms on two scenes, wider Windows and
XRDP profiles are not measured, the 30-minute soak is not run, and the complete
PERFORMANCE.md report is not assembled. No unsupported capability or gate
closure is claimed.
