# Iteration 538 - Transfer/resource fairness with active desktop, input and audio (FILE-04)

Verification work on `test/file-04-fairness` (base `master` `15d3080`). No
product, wire, test or published artifact source changed. The workspace remains
**0.8.0**; the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. The master full-workspace result from Iteration 537 remains
applicable: **1,421 passed / 303 skipped / 0 failed / 0 cancelled** across 1,724
tests (`build/iteration-537-pnpm-check.log`).

## Method

`build/current-validation/file04-probe.mjs` (SHA-256
`12675ef71d09e4601241204cfccccaa36870511d557aad8f802bb637764c6306`) extends
the Iteration 535 combined-load probe with active input and private control
measurements. Each guest ran Node v24.21.0 and the pinned linked worker from
source commit `8acc0a201583a30af2c26a383f628f317263e556`
(source-files SHA-256
`f83e11a2777623f6e662c4ea5074627aad24c4a2e381e22f79b509dcb3a370ff`)
against its local XRDP server (`127.0.0.1:3389`):

| Item | Astra Linux 1.7.5 | RED OS 7.3 |
| --- | --- | --- |
| Worker compiler / SHA-256 | GCC 8.3.0 / `5896e64cd8728135df643562e351c4f898853f01efa9ae6b1e0cd613554c8829` | GCC 11.4.1 / `2da1920121e9c2dc95fe47a2e8a9ef424357eea082de971fdf945333d568e917` |
| XRDP | 0.9.23.1 | 0.10.6.1 |
| vCPU / RAM | 3 / 4,007,280 kB | 4 / 4,957,980 kB |
| CPU affinity | Node + worker `1-2`; glxgears `0` | Node + worker `1-3`; glxgears `0` |

The 1920 x 1080 32 bpp JPEG media profile and PCM `audioOutput='pcm'`
(120 ms native profile) were active throughout both windows:

- **Desktop:** `glxgears -geometry 900x650+100+100` on display `:18` (Astra)
  or `:10` (RED OS), with `media.captureFrame(lastRevision)` polled about every
  100 ms.
- **Audio:** a 440 Hz stereo 44.1 kHz S16LE PCM source injected in 882-frame /
  20 ms chunks directly into the live XRDP chansrv audio-out Unix socket;
  arrival gaps between worker PCM packets were recorded.
- **Input:** `control.sendInput({type: 'move', x, y})` moving the pointer across
  distinct screen coordinates about every 40 ms, one request in flight,
  recording request-to-response latency.
- **Control:** private `WorkerProcess.ping()` (heartbeat over worker IPC) about
  every 80 ms, recording request-to-response latency.
- **Transfer:** a 2 MiB seed was uploaded and verified through the managed
  `LOADRW` FUSE mount before measurement. A 16 MiB deterministic pattern was
  then written in 64 KiB chunks through `/home/sens/thinclient_drives/LOADRW/load-write.bin`
  from open to close. Remote and host download SHA-256 values were checked
  against the expected pattern.

Each platform first measured a 3.0 s **baseline** window with desktop, audio,
input, control pings and capture active but no large transfer, then an
immediately following **loaded** window while the 16 MiB redirected-drive
transfer ran. Queue/process snapshots used the existing 50 ms
`/proc/<pid>/status`, `/proc/<pid>/stat`, `/proc/stat` and Node memory sampling.
All latencies are milliseconds. Audio gaps are packet arrival gaps; input,
control and capture are request-to-response durations.

## Results

### Latency and queue delay (baseline vs loaded)

| Metric | Astra baseline | Astra loaded | Upper/lower | RED OS baseline | RED OS loaded |
| --- | ---: | ---: | ---: | ---: | ---: |
| Input pointer moves | 65 ok / 0 failed | 55 ok / 0 failed | - | 54 ok / 0 failed | 380 ok / 0 failed |
| Input latency p50 / p95 / max | 1.359 / 5.426 / 26.381 | 1.094 / 9.167 / 15.214 | - | 9.266 / 30.464 / 185.974 | 9.757 / 30.842 / 130.935 |
| Control ping p50 / p95 / max | 0.364 / 1.741 / 3.168 | 0.396 / 1.458 / 3.568 | - | 1.893 / 20.535 / 35.985 | 1.217 / 13.046 / 131.278 |
| Control pings | 35 ok / 0 failed | 29 ok / 0 failed | - | 35 ok / 0 failed | 244 ok / 0 failed |
| Capture changed frames | 27 / 27 requests, 0 failed | 23 / 23 requests, 0 failed | - | 24 / 24 requests, 0 failed | 137 / 207 requests, 0 failed |
| Capture latency p50 / p95 / max | 6.762 / 13.463 / 47.941 | 7.071 / 12.253 / 16.222 | - | 17.180 / 50.948 / 152.878 | 18.705 / 37.262 / 57.233 |
| Audio packets / nonzero | 150 / true | 116 / true | - | 130 / true | 981 / true |
| Audio arrival gap p50 / p95 / max | 20.033 / 21.669 / 34.398 | 19.999 / 26.783 / 43.763 | - | 21.986 / 39.693 / 202.950 | 20.119 / 41.189 / 201.672 |
| Loaded/baseline p95 ratio (input / ping / capture / audio) | - | 1.689 / 0.837 / 0.910 / 1.236 | - | - | 1.012 / 0.635 / 0.731 / 1.038 |

No request failed. The loaded p95 latency stayed within the probe's declared
non-starvation bounds (input and control p95 <= 250 ms, max <= 1,500 ms; audio
gap p95 <= 200 ms, max <= 1,500 ms; capture p95 <= 500 ms, max <= 2,000 ms),
and all baseline/loaded activity checks were true (9/9 checks per platform).
The transfer ran for 2,332.2 ms on Astra (6.86 MiB/s) and 21,594.9 ms on RED OS
(0.74 MiB/s); both completed all 16,777,216 bytes and passed remote/host
SHA-256 verification
(`f9be04180e771ba1d4a8a3acaa71d917e20fc0f87c1736c9e351b5a028d3fcbf`).

### Transfer, queues and resources during the loaded window

| Metric | Astra Linux 1.7.5 | RED OS 7.3 |
| --- | ---: | ---: |
| Transfer bytes / ms / MiB/s | 16,777,216 / 2,332.2 / 6.86 | 16,777,216 / 21,594.9 / 0.74 |
| Output remote and host SHA-256 verified | true | true |
| Measurement window | 2,398.3 ms | 21,672.3 ms |
| Max IPC pending requests (limit 32) | 2 | 3 |
| Max IPC write backlog | 0 | 0 |
| Max audio socket writable backlog | 0 | 0 |
| Max capture in flight | 1 | 1 |
| Max native read batch / batch time | 17 / 11,407 us | 30 / 178,764 us |
| Worker RSS start -> max -> end | 92,725,248 -> 92,725,248 -> 92,725,248 B | 184,786,944 -> 185,868,288 -> 185,868,288 B |
| Node RSS start -> max -> end | 89,403,392 -> 89,767,936 -> 89,767,936 B | 90,898,432 -> 93,605,888 -> 93,605,888 B |
| Worker CPU average | 99.24% of one core | 80.06% of one core |
| Node CPU average | 12.75% of one core | 13.76% of one core |
| System CPU average / steal | 83.45% / 0% | 87.70% / 0% |
| Resource samples | 48 | 398 |

Both probes recorded `failure: null`, `outputLeakedSecret: false`, matching
worker SHA-256 values, joined cleanup (`joined`, `audioClosed`,
`desktopStopped` all true) and `runtimeLeftover: 0`. Evidence:
`build/file04-astra-probe.log` / `.json` and
`build/file04-redos-probe.log` / `.json`.

## Scope

This closes FILE-04 for the named local Astra Linux 1.7.5 / RED OS 7.3 XRDP PCM
live load profiles with active pointer input, desktop capture, control pings
and a verified 16 MiB redirected-drive transfer. It does not claim other
Windows-server/application profiles, lossy-network fairness (Iteration 535
combined load covers 0/5/10% loss without active input), keyboard/text/IME
input, browser media rendering, microphone, 30-minute soak or the remaining
SYS-01/GFX-04/SYS-02 performance gates.
