# Iteration 541 - GFX-04 latency instrumentation and live browser scenes

Instrumentation and live scene measurement on `perf/gfx-04-latency` (base
`master` `5eba7ad`). Product/native/wire code and tests now add framebuffer
paint-to-send timing to the private worker pipeline diagnostic and measure
browser decode/render, browser media queue delay and cursor-state transport on
a named Astra Linux 1.7.5 XRDP live profile. **GFX-04 remains unchecked**
because the 40 ms framebuffer-to-packet p95 budget was exceeded on
static-text and scrolling scenes; the measured results are recorded rather
than rounded to a pass. SYS-04 also remains open. The workspace remains
**0.8.0**; immutable `v0.8.0`
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged.

## Instrumentation change

Private worker diagnostic `PIPELINE_STATS` (IPC_FOUNDATION.md) previously had
eight u64 fields (64-byte ACK). It now returns twelve big-endian u64 fields
(96-byte ACK) by appending:

1. `paintToSendFrames`: changed frames with a paint-to-send sample (the initial
   attachment frame with requested revision zero is excluded);
2. `paintToSendMeanUs`: lifetime mean microseconds;
3. `paintToSendP95Us`: nearest-rank p95 over at most 128 recent samples;
4. `paintToSendMaxUs`: lifetime maximum microseconds.

The native worker records the latest FreeRDP paint timestamp when the dirty
revision actually changes (`begin/end paint`, initial post-connect revision,
layout resize). For each changed capture and actual dirty revision after the
initial attachment frame, the sample runs from that latest paint timestamp
through capture wait/scheduling, encode, frame payload serialization and
completion of the worker IPC frame send. It excludes Node/WebSocket/browser
time and unchanged/forced-only replies. Node and the viewer pipeline
observation helper validate the 96-byte payload and bounds (count <= encoded
frames, mean/p95 <= max, zero timings for zero count); unit and integration
tests were updated.

No public HTTP/WebSocket wire contract changed. `docs/DEVELOPMENT.md`,
`docs/IPC_FOUNDATION.md`, media docs and PERFORMANCE.md were updated to
describe the new diagnostic and its limits.

## Live scene probe

Ignored helper scripts (not committed): `build/current-validation/gfx04-probe.mjs`
(SHA-256 `4a8cb5e2afb9d5d713814aab6845d4885af590dff25810b12e5cad257b37b973`),
`gfx04-run.py` (`5b08cb642aa2c95fd4f4d3a741e8172f5fbb522b6d4288c81711205b0b7b7b73`)
and `gfx04-cursor.py` (`370556f9de05f43b2d191b5cd80af13570f504fb84196c1f69db967a893896f1`).

- Host: Windows x64, Edge 159.0.4402.78 headless via `playwright-core`, rebuilt
  Release bundled worker `build/bundled/rdp-worker.exe` (worker SHA-256
  `4bc9bfbb2ebc32a476e35756b61212ce0192d48b79b05051a2cda1800c1faf09`
  with regenerated runtime manifest) connecting to the restored Astra Linux
  1.7.5 XRDP VM via host NAT `127.0.0.1:13392`.
- Display: 1920x1080, fresh local API server on `127.0.0.1:47998`, fresh
  session and fresh browser page per scene; certificate prompt accepted with
  the existing confirmed fingerprint `sha256:39c8101e3ea293e11ab1536bbfea18c87903624d302bd569c8bd396545a40e5f`.
- Scenes on Astra display `:18`: **static-text** (`xterm` 120x45 printing a
  fresh line every ~120 ms), **scrolling** (`xterm` 120x45 rapidly scrolling
  fresh lines) and **video** (`glxgears` 900x650).
- Measurement: 1.2 s warm-up, then 8 s; per-scene fresh browser/session, trace
  and worker diagnostics collected before detach. A guest XTEST pointer-move
  helper generated server-side cursor shape changes for cursor-state transport
  pairing.
- Browser media queue delay: page-side WebSocket/API wrappers timestamp RWB1
  frame-message arrival and record `createImageBitmap` (JPEG) or
  `VideoDecoder.decode` (H.264) invocation time; difference is the browser
  queue delay. Browser decode/render p95 is the reference harness's existing
  `decodeP95Ms` (decode start through draw and bitmap close/frame output).
- Cursor transport: Node `onCursor` callback arrival (`Date.now()`) matched to
  browser `cursor.visibility` receipt (`Date.now()`) on the same host (1 ms
  clock resolution) for server-originated shape/visibility changes; this is
  the Node-to-browser cursor-state channel scope, not RDP server-to-worker
  time or a second physical LAN host.
- All six runs exited 0 with `failure: null`, `secretLeaked: false`, detached
  client, closed session/server, joined worker cleanup and zero runtime
  leftovers. Evidence: `build/gfx04-astra-{h264,jpeg}-{static-text,scrolling,video}.json`
  (raw logs `build/gfx04-astra-*.log` / `build/gfx04-final-*.log`).

## Results

### H.264 (primary path, browser WebCodecs, `decodeP95Ms`)

| Scene | Frames | Browser decode/render p95 ms | Browser queue p95 / max ms | Cursor transport p95 / max ms (samples) | Worker encode p95 ms | Paint-to-send mean / p95 / max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| static-text | 86 | 2.00 | 0.2 / 0.2 | 2 / 2 (21) | 31.91 | 29.19 / **49.64** / 61.10 |
| scrolling | 222 | 1.60 | 0.2 / 0.3 | 2 / 3 (22) | 29.23 | 28.68 / **44.40** / 52.06 |
| video | 213 | 1.80 | 0.2 / 0.4 | not triggered (no shape change) | 31.25 | 32.76 / **35.69** / 51.40 |

### JPEG (fallback path, `createImageBitmap`, `decodeP95Ms`)

| Scene | Frames | Browser decode/render p95 ms | Browser queue p95 / max ms | Cursor transport p95 / max ms (samples) | Worker encode p95 ms | Paint-to-send mean / p95 / max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| static-text | 77 | 22.30 | 0.9 / 2.7 | 6 / 6 (19) | 10.59 | 35.37 / **81.56** / 91.64 |
| scrolling | 117 | 20.40 | 2.3 / 2.5 | 5 / 6 (21) | 8.75 | 23.80 / **51.49** / 75.50 |
| video | 116 | 19.90 | 0.9 / 1.0 | not triggered (no shape change) | 11.18 | 17.19 / **36.04** / 62.54 |

### Against GFX-04 budgets

| Metric | Budget | Measured | Verdict |
| --- | ---: | ---: | --- |
| Browser decode/render p95 | <= 30 ms | H.264 1.6-2.0 ms; JPEG 19.9-22.3 ms | Pass on named profile |
| Browser media queue delay p95 | <= 150 ms | H.264 0.2 ms; JPEG 0.9-2.3 ms (max 2.7 ms) | Pass |
| Cursor state transport p95 | <= 35 ms | 2 ms H.264, 5-6 ms JPEG (same-host Node-to-browser control event) | Pass on measured scope |
| Framebuffer-to-packet p95 | <= 40 ms | H.264 35.69 video, **44.40 scrolling, 49.64 static-text**; JPEG 36.04 video, **51.49 scrolling, 81.56 static-text** | **Fail** for static-text/scrolling scenes |

The failure is in the bridge worker paint-to-send stage for low-update text
and scrolling scenes: software H.264 encode alone is ~29-32 ms p95 and the
20 FPS JPEG cap/poll scheduling plus encode is ~9-11 ms but paint wait is
larger; the fixed 40 ms budget cannot be met at 1080p on this named host with
the current latest-state pull scheduler/software encoder. Video scene passes
both codecs. These results are independent stages; they are not summed into
an end-to-end latency. Wider profiles (Windows server, other hardware/browser,
30-minute soak, full PERFORMANCE.md report and microphone/end-to-end metrics)
remain open.

## Checks and scope

- Native `build/foundation` complete build + CTest passed **36/36** on
  Windows/MSVC, including the updated `ipc-tests` and `pipeline_stats_tests`
  (`build/iteration-541-native-ctest.log`). GCC 8.3 container
  (`bridge-gcc83-linux-linked`) rebuilt the changed `ipc-tests` (passed) and
  the linked `rdp-worker` successfully (`build/iteration-541-gcc83-ipc.log`,
  `build/iteration-541-gcc83-worker.log`).
- Rebuilt Windows Release bundled worker for live measurement; bundled build
  requires regenerated runtime manifest after the worker hash changed.
- The Astra lab VM was resumed from saved state only for the probe and returned
  to `VMState="saved"` afterwards; no unrelated VM was touched.
- Full Windows `pnpm check` passed exit 0: **1,421 passed / 303 skipped / 0
  failed / 0 cancelled** across 1,724 tests, 714,188 ms
  (`build/iteration-541-pnpm-check.log`). No product version/tag or published
  artifact changed.

## Outcome

GFX-04 and SYS-04 remain open. The added diagnostic removes the previous
"dirty-to-send age not instrumented" blocker and supplies live static-text,
scrolling and video browser measurements for the other three budgets, while
explicitly recording the remaining framebuffer-to-packet p95 miss and follow-up
options (faster hardware/optimized encoder, scheduler wait reduction or
explicit bounded max-FPS policy change).
