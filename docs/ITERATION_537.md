# Iteration 537 - Audio failure and recovery (AUDIO-04)

Verification work on `test/audio-04-failure-recovery` (base `master`
`21dcbc7`). No product, wire or published artifact source changed. The
workspace remains **0.8.0**; the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged.

## Local coverage

Existing native suites already cover malformed RDPSND ingress, sink
malformed/over-capacity packet rejection and reset, bounded PCM queues,
blocked publication, source Close/reopen, suspend/resume and linked reset
ownership. Existing Node tests cover malformed fake PCM/Opus peers, reset
ordering and browser PCM/Opus recovery. Focused additions close the explicit
AUDIO-04 local gaps:

- `tests/integration/audio-worker.test.mjs`: two actual-fixture cases (`pcm`
  and `opus`) hard-kill the worker with `SIGKILL` while audio packets are
  arriving. The session reaches `failed` with `WORKER_FAILED`, invalidates the
  media lease, removes the audio listener, reaches manager active count zero,
  and reclaims the runtime directory.
- `tests/integration/audio-reset-lease.test.mjs`: both codec reset cases now
  first leave the fixture source stalled for 200 ms with zero replayed events,
  verify the session stays connected and the source stays ready, then issue
  the correlated reset and require the fresh epoch/config/marked packet.
- `tests/unit/session-audio.test.mjs`: device `closed` clears configuration and
  refuses the old epoch; a fresh epoch reopens with a marked packet and stale
  epoch/status regression is refused for both PCM and Opus.
- `tests/unit/audio-manager.test.mjs`: device `Close` keeps the session
  connected and the same media lease receives the fresh reopen epoch; an
  unconfigured packet after Close fails terminally with `WORKER_INVALID_STATE`.

Verification:

| Check | Result | Evidence |
| --- | --- | --- |
| Focused Node suites (`session-audio`, `audio-manager`, `audio-worker`, `opus-worker`, `audio-reset-lease`, `audio-reset-worker`, `audio-reset-codec`) | **39 passed / 5 explicitly skipped / 0 failed** across 44 tests | `build/audio04-local-focused.log` |
| Windows MSVC foundation `audio-tests` | **496,167 assertions / 82 cases passed**; CTest `audio-tests` 1/1 | `build/audio04-audio-tests-foundation.log`, `build/audio04-ctest-foundation-audio.log` |
| Windows MSVC linked `audio-tests` | **496,167 assertions / 82 cases passed**; CTest `audio-tests` 1/1 | `build/audio04-audio-tests-linked.log`, `build/audio04-ctest-linked-audio.log` |
| Linux GCC 8.3.0 linked `audio-tests` | **496,167 assertions / 82 cases passed**; CTest `audio-tests` 1/1 | `build/audio04-gcc83-audio-tests.log`, `build/audio04-ctest-gcc83-audio.log` |
| Full Windows workspace `pnpm check` | **1,421 passed / 303 explicitly skipped / 0 failed / 0 cancelled** across 1,724 tests | `build/iteration-537-pnpm-check.log` |

## Live XRDP failure and recovery evidence

Two fresh live stages ran on both named Linux XRDP labs with the pinned linked
worker binaries from source commit
`8acc0a201583a30af2c26a383f628f317263e556`:

| Item | Astra Linux 1.7.5 | RED OS 7.3 |
| --- | --- | --- |
| Worker compiler / SHA-256 | GCC 8.3.0 / `5896e64cd8728135df643562e351c4f898853f01efa9ae6b1e0cd613554c8829` | GCC 11.4.1 / `2da1920121e9c2dc95fe47a2e8a9ef424357eea082de971fdf945333d568e917` |
| XRDP | 0.9.23.1 | 0.10.6.1 |
| Probe SHA-256 | `9e7c47723919e4776ea131aa6e9b088efe3271942e4354ae13174fd9bfff3b47` | same |
| Source files SHA-256 | `f83e11a2777623f6e662c4ea5074627aad24c4a2e381e22f79b509dcb3a370ff` | same |

`build/current-validation/audio-failure-probe.mjs` ran with Node v24.21.0 as
the guest-local session manager client; the worker ran on the same guest and
connected to `127.0.0.1:3389`. A 440 Hz stereo 44.1 kHz S16LE PCM source was
fed into the live XRDP chansrv audio-out Unix socket in 882-frame / 20 ms
chunks while `glxgears` kept the desktop changing and the probe polled
`media.captureFrame`. Each `main` stage verified baseline streaming, stalled
source, resume, public lease reset, source Close/reopen and worker `SIGKILL`.
A separate fresh `malformed` stage connected through a local TLS
fault-injection proxy, injected one corrupted RDPSND PDU and verified terminal
cleanup. The proxy used a temporary self-signed certificate accepted only
through the existing explicit prompt path; product strict certificate
verification was unchanged. Injected data reached the worker only through
private SSH stdin; no credential was placed in argv, environment or logs, and
each report checked that the password did not appear in output.

| Scenario | Astra Linux 1.7.5 / GCC 8.3.0 | RED OS 7.3 / GCC 11.4.1 |
| --- | --- | --- |
| Baseline | 28 packets, 28 nonzero; `ready` epoch 1; capture succeeds | 29 packets, 26 nonzero; `ready` epoch 1; capture succeeds |
| Stalled source | 1,036 ms pause: 52 PCM packets, 49,611 silence frames; capture p50/p95/max **4.342 / 18.238 / 18.238 ms** over 18 changed frames, 0 failures; pending IPC 0, IPC write backlog 0, XRDP socket write backlog 0; session stayed connected | 1,047 ms pause: 51 PCM packets, 44,193 silence frames; capture p50/p95/max **10.544 / 29.930 / 29.930 ms** over 16 changed frames, 0 failures; all three queue counters 0; session stayed connected |
| Source resume | 3 nonzero packets; recovery **55.7 ms**; connected | 3 nonzero packets; recovery **88.9 ms**; connected |
| Public codec reset | `scheduled`; epoch 2 -> 3 in **50.1 ms**; fresh config and nonzero packet; capture succeeds; connected | `scheduled`; epoch 4 -> 5 in **83.1 ms**; fresh config and nonzero packets; capture succeeds; connected |
| Device close/reopen | RDPSND Close -> `closed` epoch 4 while connected and capture succeeds; resumed PCM reopened fresh epoch with nonzero packets in **56.8 ms**; capture succeeds | RDPSND Close -> `closed` epoch 6 while connected and capture succeeds; resumed PCM reopened fresh epoch with nonzero packets in **110.6 ms**; capture succeeds |
| Worker hard failure | `SIGKILL` -> session `failed` / `WORKER_FAILED` in **29.5 ms**; media lease invalid; worker process gone; manager active 0; runtime entries empty | `SIGKILL` -> session `failed` / `WORKER_FAILED` in **62.7 ms**; media lease invalid; worker process gone; manager active 0; runtime entries empty |
| Malformed RDPSND PDU | Proxy corrupted one well-framed legacy `SNDC_WAVE` type byte (body 8200); baseline capture succeeded (40.0 ms); session reached terminal `failed` / `RDP_PROTOCOL_ERROR`; lease invalid; worker joined; runtime entries empty | same injected `SNDC_WAVE` corruption (body 8200); baseline capture succeeded (53.0 ms); session reached terminal `failed` / `RDP_PROTOCOL_ERROR`; lease invalid; worker joined; runtime entries empty |

Every live report had **24/24 checks true**, `runtimeLeftoverMax` 0,
`workerProcessesMax` 0, `sentinelPreserved: true` and
`outputLeakedSecret: false`. Evidence:
`build/audio04-astra-probe.log` / `.json` and
`build/audio04-redos-probe.log` / `.json` (plus per-stage `-main` and
`-malformed` files).

This closes AUDIO-04 for the local native/Node suites and the named Astra Linux
1.7.5 / RED OS 7.3 XRDP PCM live profiles. The malformed live case is a test
harness fault injection using a temporary TLS proxy and does not claim a
production server defect or broader server protocol coverage. AUDIO-01/02/03,
audible end-to-end quality, microphone and 30-minute observation remain open.
