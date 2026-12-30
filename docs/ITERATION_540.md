# Iteration 540 - SYS-01 controlled network impairment and recovery

SYS-01 closure evidence on `test/sys-01-impairment` (base `master`
`fc309ee`). No product, native, wire or test source changed; the work is a
live-lab measurement plus documentation. The workspace remains **0.8.0** and
the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`) and
published artifacts are unchanged. The applicable full-workspace Windows
`pnpm check` remains the master run from Iteration 537: **1,421 passed / 303
skipped / 0 failed / 0 cancelled** across 1,724 tests
(`build/iteration-537-pnpm-check.log`).

## Method

Corrected the Iteration 539 `tc` finding: Astra has `/usr/sbin/tc` outside the
non-root SSH `PATH`; RED OS lacks the `tc` binary but has the same kernel
netem/prio/u32 modules (`6.1.52-1.el7.3`). Both guests run glibc 2.28 and the
Astra iproute2 6.1.0 `tc` plus its shared libraries (bundle SHA-256
`e07d39b614775c851169347fb24676783c9c10664cef28bdf786deb720c2f45d`) works on
RED OS from a temporary `/tmp/tc-bundle` (not product code, no secret).

Impairment is real kernel `tc` netem on guest loopback filtered to TCP port
3389 in both directions (`prio` root + `u32` match `dport`/`sport` 3389):

- one-way delay base **10 ms**, jitter **0-5 ms** (controlled RTT base ~20 ms,
  up to ~30 ms combined);
- packet loss **5%** and **10%** independent random per packet;
- loopback GSO/TSO/GRO temporarily disabled with `ethtool` during impairment
  so loss/delay apply to normal segments rather than super-packets; restored
  after teardown. The orchestrator removes the qdisc and touches a private
  clear flag; the same RDP session then runs a 3 s post-impairment recovery
  window.

The live probe (`build/current-validation/sys01-probe.mjs`, SHA-256
`3b5c75d3094d6d769681d98f811dc014f14d62db591b2fb767a96e6b13b24cef`)
ran on the existing Astra Linux 1.7.5/GCC 8.3.0 and RED OS 7.3/GCC 11.4.1
stages with the existing deployed 0.8.0 worker binaries (Astra
`5896e64cd8728135df643562e351c4f898853f01efa9ae6b1e0cd613554c8829`,
RED OS
`2da1920121e9c2dc95fe47a2e8a9ef424357eea082de971fdf945333d568e917`;
build reports `bridgeVersion=0.8.0`, FreeRDP `3.32.1`, source commit
`8acc0a201583a30af2c26a383f628f317263e556`, source-files SHA-256
`f83e11a2777623f6e662c4ea5074627aad24c4a2e381e22f79b509dcb3a370ff`).

Workload in every phase:

- **video/desktop**: `glxgears -geometry 320x240+100+100` (OpenGL animation);
- **audio**: live PCM WAVE injection to the XRDP chansrv audio socket at
  20 ms cadence (44.1 kHz stereo 16-bit);
- **input**: relative mouse-move loop every 40 ms plus private worker control
  pings every 80 ms;
- **file transfer**: 2 MiB sequential write through the RDPDR redirected
  `LOADRW` drive in 64 KiB chunks, with remote and downloaded host SHA-256
  verification;
- **observation**: capture polling every 100 ms, bounded queue/IPC/RSS/CPU
  sampling at 50 ms, lifecycle and error event recording;
- baseline 3 s under impairment, loaded window until transfer completion under
  impairment, then netem removal and 3 s recovery window on the same session.

## Results

Both guests and both loss rates passed every fairness and recovery check:
`baselineInputActive`, `baselineControlActive`, `baselineAudioActive`,
`inputActive`, `inputLatencyBounded`, `controlActive`,
`controlLatencyBounded`, `audioNotStarved`, `captureNotStarved`; recovery
`connected`, `noNewErrors`, `input`, `control`, `capture`, `audio`. All four
runs reported zero lifecycle errors, zero reconnect states, joined cleanup,
empty runtime, non-leaked test secret, matching worker SHA-256 and verified
file output. Evidence JSON files (`build/sys01-{guest}-loss{loss}.json`) all
bind the same probe/worker hashes and source commit; raw JSON logs are
`build/sys01-{guest}-loss{loss}.log` and the consolidated summary is
`build/sys01-final-summary.txt`.

| Measurement | Astra 5% | Astra 10% | RED OS 5% | RED OS 10% |
| --- | --- | --- | --- | --- |
| Transfer 2,097,152 B | 23,999 ms / 0.08 MiB/s | 39,590 ms / 0.05 MiB/s | 4,562 ms / 0.44 MiB/s | 3,878 ms / 0.52 MiB/s |
| Loaded window | 24,028 ms | 39,629 ms | 4,615 ms | 3,908 ms |
| Changed frames / capture polls | 238 / 241 | 368 / 396 | 35 / 44 | 33 / 39 |
| Revision drops / max gap | 973 / 10 | 1,571 / 13 | 28 / 2 | 29 / 2 |
| Measurement paints / encoded / stale paints | 1,212 / 238 / 974 | 1,944 / 368 / 1,576 | 67 / 35 / 32 | 61 / 33 / 28 |
| Changed-frame capture p50 / p95 / max ms | 6.47 / 9.58 / 14.79 | 6.27 / 9.09 / 18.68 | 22.26 / 58.05 / 74.29 | 16.98 / 36.11 / 38.15 |
| Input successes / failures | 578 / 0 | 951 / 0 | 90 / 0 | 75 / 0 |
| Input latency p50 / p95 / max ms | 0.74 / 3.10 / 11.71 | 0.68 / 3.20 / 17.40 | 6.85 / 21.90 / 35.29 | 6.57 / 24.99 / 114.07 |
| Control ping p50 / p95 / max ms | 0.27 / 1.20 / 5.19 | 0.26 / 0.68 / 3.66 | 2.02 / 13.71 / 49.92 | 1.30 / 15.02 / 18.10 |
| Audio packets / gap p50 / p95 / max ms | 1,201 / 20.00 / 22.21 / 33.17 | 1,977 / 20.00 / 22.37 / 61.05 | 218 / 20.03 / 36.57 / 62.03 | 184 / 19.95 / 33.25 / 118.82 |
| Max IPC pending / write backlog / audio socket writable | 2 / 0 / 0 | 2 / 0 / 0 | 3 / 0 / 0 | 3 / 0 / 0 |
| Max native read batch / batch time | 21 / 6.99 ms | 32 / 8.01 ms | 26 / 124.64 ms | 32 / 80.03 ms |
| Worker RSS max | 92.84 MB | 92.86 MB | 184.57 MB | 183.93 MB |
| Node RSS max | 88.29 MB | 83.42 MB | 96.39 MB | 91.45 MB |
| Worker / Node / system CPU avg | 100.13% / 6.54% / 63.50% | 100.20% / 5.79% / 64.17% | 103.35% / 19.10% / 73.02% | 99.80% / 15.98% / 69.84% |
| Recovery changed frames / input / audio packets | 28 / 72 / 150 | 28 / 71 / 150 | 24 / 59 / 137 | 25 / 61 / 143 |
| Impairment clear wait | 153.5 ms | 50.5 ms | 497.9 ms | 777.9 ms |

Interpretation: audio and input queues stayed bounded (IPC pending <= 3,
zero write/audio-socket backlog, capture in-flight limit 1); stale work was
coalesced by latest-state scheduling (hundreds of paint/revision updates
skipped without queuing, no stale frame accumulation); worker RSS remained
below the 256 MiB/1080p-session target (RED OS is the heavier 176 MiB worker);
recovery after netem removal completed in the same session with fresh frames,
input, pings and audio on every run.

## Scope and residual limitations

SYS-01 is closed for the named Astra Linux 1.7.5/GCC 8.3 and RED OS 7.3/GCC 11
XRDP PCM profiles with the 320x240 OpenGL animation scene, 2 MiB transfer and
20-30 ms controlled RTT, plus the explicit baseline/loaded/recovery and queue,
stale-frame, lifecycle, CPU/RSS measurements above. Wider server profiles,
larger/full-screen desktop or application scenes, and longer soaks remain
outside this closure.

A diagnostic with a 900x650 `glxgears` window under the same impairment
saturated the delayed link with xrdp bitmap updates and exposed an existing
2 s `AudioSvcIngress` deadline failure when an RDPSND WaveInfo/Wave pair was
separated by more than 2 s between display traffic (`bridge.rdp.failure
stage=1 receive=1`, worker terminal `RDP_PROTOCOL_ERROR`). That is a real
residual robustness limit for high-bandwidth/full-screen scenes under
congestion; it is recorded rather than hidden and is not claimed by this
named closure. The final evidence uses the 320x240 animation, where all four
runs completed without session error or reconnect.
