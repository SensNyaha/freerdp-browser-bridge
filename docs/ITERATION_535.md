# Iteration 535 - RDPDR early user-logon replay and combined load benchmark

Verification work on `fix/rdpdr-early-user-logon` (merged to `master` as
`8acc0a201583a30af2c26a383f628f317263e556`) and documentation on
`docs/load-benchmark-535`. No product version, wire layout or published
artifact changes; the workspace remains **0.8.0** and immutable `v0.8.0` is
unchanged.

## 1. XRDP 0.9.23 early User Logged On compatibility fix

### Defect found during load setup

On Astra Linux 1.7.5 with XRDP 0.9.23.1, configured redirected drives were
absent from the `/home/sens/thinclient_drives` FUSE mount even though the
`rdpdr` static channel connected and the session was otherwise healthy. The
server side only showed `.clipboard`, unlike RED OS 7.3/XRDP 0.10.6.1 where
`LOADRW` appeared immediately.

FreeRDP 3.32.1 TRACE diagnostics from the worker showed this server ordering:

1. `PAKID_CORE_SERVER_ANNOUNCE` -> client `CLIENTID_CONFIRM` and `CLIENT_NAME`;
2. `PAKID_CORE_USER_LOGGEDON` arrives **before**
   `PAKID_CORE_SERVER_CAPABILITY`;
3. the client rejects that early PDU because server extended capability flags
   are not known yet (`Checking ExtendedPDU::RDPDR_USER_LOGGEDON_PDU, client
   supported, server not found`);
4. `PAKID_CORE_SERVER_CAPABILITY` -> client capability response ->
   `PAKID_CORE_CLIENTID_CONFIRM`;
5. the pinned client reaches `RDPDR_CHANNEL_STATE_READY` without sending
   `PAKID_CORE_DEVICELIST_ANNOUNCE`, because filesystem devices are announced
   only when `userLoggedOn` is set for protocol minor > 5.

### Fix

`native/files/rdpdr_static.cpp`/`rdpdr_static.hpp` now observe the first four
bytes of each complete server-to-client RDPDR logical packet across channel
fragments in the existing `StaticGate` (still on the owning thread, without
buffering payloads or adding queue storage). When an early
`PAKID_CORE_USER_LOGGEDON` arrives before server capabilities and the server
`PAKID_CORE_CLIENTID_CONFIRM` is forwarded after the capability exchange, the
gate replays a fixed four-byte
`RDPDR_CTYP_CORE`/`PAKID_CORE_USER_LOGGEDON` channel event through the existing
delegate. Normal servers never trigger the replay; a proper post-capability
User Logged On cancels it; re-announce, failure and disconnect clear it. No
wire layout, configured drive capability, argv, env or credential handling
changed.

### Verification

| Check | Result | Evidence |
| --- | --- | --- |
| New gate unit test (`Static RDPDR gate replays an early server user-logon only after capability exchange`, 5 sections including fragmented PDU, normal order, late proper PDU and re-announce) | **76 assertions passed** | `native/files/rdpdr_device_tests.cpp` |
| GCC 8.3.0 linked `rdpdr-device-tests` | **7,537 assertions / 34 cases passed** | `/work/build-gcc83-tests` in `bridge-gcc83-linux-linked` |
| GCC 8.3.0 linked native CTest | **57/57 passed** | `/work/build-gcc83-tests` |
| Full workspace `pnpm check` (Windows canonical path, Node 24) | **1414 passed / 303 skipped / 0 failed / 0 cancelled**, 1717 tests | `build/iteration-535-pnpm-check.log` |
| Live Astra 1.7.5 drive probe with fixed GCC 8.3 worker | `.clipboard` and `LOADRW` mounted; seed verified and `loadrw=true` | `build/drivecheck-astra.json` |
| Live Astra combined probe (0/5/10% loss) | desktop, PCM audio and `LOADRW` transfer all active and verified | `build/load-astra-loss{0,5,10}.json` |
| GCC 11.4.1 RED OS 7.3 worker rebuild from same fixed source | built and installed; live phases pass | `build/redos-load-worker-final.log` |

The final worker binaries were built from source commit
`8acc0a201583a30af2c26a383f628f317263e556`:

- Astra Linux 1.7.5 / GCC 8.3.0 worker:
  `5896e64cd8728135df643562e351c4f898853f01efa9ae6b1e0cd613554c8829`
  (`workerBuild.gitCommit=8acc0a2`).
- RED OS 7.3 / GCC 11.4.1 worker:
  `2da1920121e9c2dc95fe47a2e8a9ef424357eea082de971fdf945333d568e917`
  (`workerBuild.gitCommit=uncommitted`; the source archive of the same commit
  has SHA-256
  `f83e11a2777623f6e662c4ea5074627aad24c4a2e381e22f79b509dcb3a370ff`
  over 639 CMake/native/fixture inputs).

## 2. Dedicated combined load benchmark

### Method

Both guests ran the pinned Linux linked worker and Node 24.21.0 runtime from a
private staged directory. Each phase used a fresh Node process, fresh worker
process and fresh `SessionManager` session runtime (removed with zero leftover
entries at the end of every phase). Each phase connected to the guest's local
XRDP server with a trusted 1920x1080 32 bpp JPEG media profile (default
balanced quality: 20 fps JPEG ceiling, quality 80) and a writable redirected
drive `LOADRW` backed by the session-sandbox `rw` directory. With
`KillDisconnected=false` the server-side X session persisted across phases and
each phase reconnected to it (display `:18` on Astra, `:10` on RED OS); no
desktop process or probe runtime survived between phases.

Three independent activities were active in every measurement window:

- **Desktop**: `glxgears -geometry 900x650+100+100` pinned to vCPU 0 with
  `taskset -c 0`; Node and the native worker were pinned to vCPUs `1-2`
  (3-vCPU Astra) or `1-3` (4-vCPU RED OS), verified in the report as
  `nodeCpusAllowed`/`workerCpusAllowed`. The probe polled
  `captureFrame(lastRevision)` at about 10 Hz and recorded request-to-response
  latency for changed frames.
- **Audio**: a 440 Hz stereo 44.1 kHz s16le PCM source was streamed at 20 ms
  cadence (882 frames per chunk, protocol frames `id=0`) directly into the
  active XRDP chansrv audio-out Unix socket. The worker consumed RDPSND PCM
  packets (`audioOutput='pcm'`, 120 ms output buffer profile) and the probe
  recorded packet arrival gaps and PCM epoch/config transitions (resets
  reported by the worker's packetizer).
- **Large file transfer**: after uploading and FUSE-verifying a 2 MiB seed via
  the managed-files API, the measured window wrote a 16 MiB deterministic
  pattern through `/home/sens/thinclient_drives/LOADRW/load-write.bin` in
  64 KiB chunks and closed the FUSE handle. Local remote-file SHA-256 and host
  sandbox download SHA-256 were both verified after each phase.

Resource sampling used `/proc/<pid>/status`, `/proc/<pid>/stat`, `/proc/stat`
and `process.memoryUsage()` every 50 ms during the transfer window. System CPU
excludes idle/iowait and steal; steal was 0 in every phase. Worker/Node CPU is
reported as percent of one core (multi-threaded processes can exceed 100%).

Packet loss was injected on the guest with an `iptables` custom chain
`BRIDGE_LOAD_LOSS` attached at `OUTPUT -o lo`, matching TCP dport/sport 3389
independently with statistic random probability 0.05 or 0.10 (5% or 10% loss
in each direction). The chain was removed after every phase and
`iptables -S OUTPUT` was verified to contain only `-P OUTPUT ACCEPT`.

Measurement window = from just before the output file `open`/write until
transfer close plus at most one in-flight capture request (typically 0–90 ms
after transfer end). Latency below is Node `captureFrame` request-to-response
for changed frames (includes worker pacing/encode/IPC); native encode p95 is
reported separately. No controlled RTT/jitter, input stream, browser
decode/render, microphone path, end-to-end listening test or 30-minute soak was
part of this run.

### Environment and source binding

| Item | Astra Linux | RED OS |
| --- | --- | --- |
| OS / kernel | Astra Linux 1.7.5 (1.7_x86-64), Linux 6.1.50-1-generic x86_64 | RED OS MUROM 7.3, Linux 6.1.52-1.el7.3.x86_64 x86_64 |
| vCPU / RAM | 3 / 4,007,280 kB | 4 / 4,957,980 kB |
| glibc / Node / Python | 2.28 / v24.21.0 / 3.7.3 | 2.28 / v24.21.0 / 3.8.2 |
| XRDP | 0.9.23.1 | 0.10.6.1 |
| Worker compiler | GCC 8.3.0 | GCC 11.4.1 |
| Worker SHA-256 | `5896e64c…54c8829` | `2da19201…68e917` |
| Worker build commit | `8acc0a2` | `uncommitted` (source archive commit `8acc0a2`; SHA-256 `f83e11a2…a370ff`) |

Every JSON report records `sourceCommit`
`8acc0a201583a30af2c26a383f628f317263e556`, `sourceFilesSha256`
`f83e11a2777623f6e662c4ea5074627aad24c4a2e381e22f79b509dcb3a370ff`,
`probeSha256`
`2b6621cae7fb3fa152d71459f0c1df537375da8f070ea7f0b32c7865958ca021`,
`workerSha256`, and matched `expectedWorkerSha256`; the workspace was clean
(`hostStatusPorcelain` empty) at benchmark time.

### Results - latency, audio and transfer

Each cell is `p50 / p95 / max` in milliseconds unless noted. Capture counts are
changed frames / total capture requests. Audio gaps are arrival gaps between
worker PCM packets during the window; audio config events are PCM
config/epoch transitions during the window (first stream config plus
packetizer discontinuity resets).

| Platform | Loss | Window ms | Transfer ms (MiB/s) | Changed / requests | Capture ms (p50/p95/max) | Poll ms (p50/p95/max) | Audio pkts | Audio gap ms (p50/p95) | Audio gap max ms | Audio cfg events | Encode p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Astra 1.7.5 / GCC 8.3 | 0% | 3544.7 | 3452.0 (4.63) | 35 / 35 | 8.82 / 21.02 / 46.25 | 8.82 / 21.02 / 46.25 | 178 | 19.96 / 25.50 | 36.93 | 0 | 9.85 |
| Astra 1.7.5 / GCC 8.3 | 5% | 11433.1 | 11426.1 (1.40) | 111 / 111 | 6.70 / 10.92 / 51.40 | 6.70 / 10.92 / 51.40 | 572 | 20.01 / 23.96 | 40.23 | 0 | 6.52 |
| Astra 1.7.5 / GCC 8.3 | 10% | 18373.9 | 18316.2 (0.87) | 181 / 182 | 6.81 / 16.19 / 49.46 | 6.77 / 16.19 / 49.46 | 917 | 20.01 / 25.62 | 48.65 | 1 | 12.79 |
| RED OS 7.3 / GCC 11 | 0% | 64452.7 | 64401.2 (0.25) | 435 / 628 | 25.31 / 44.94 / 67.74 | 22.07 / 42.18 / 163.88 | 3036 | 20.80 / 37.87 | 155.29 | 188 | 15.96 |
| RED OS 7.3 / GCC 11 | 5% | 65717.8 | 65672.1 (0.24) | 437 / 640 | 23.04 / 37.20 / 180.39 | 20.13 / 34.97 / 180.39 | 3162 | 20.60 / 34.84 | 132.31 | 130 | 19.49 |
| RED OS 7.3 / GCC 11 | 10% | 64080.5 | 64059.8 (0.25) | 404 / 626 | 22.61 / 41.45 / 147.51 | 18.03 / 38.25 / 147.51 | 3076 | 20.33 / 34.94 | 203.93 | 128 | 19.01 |

### Results - queues, CPU and RSS

All queue maxima are measured during the transfer window. `IPC pending max` is
the worker request map size sampled every 50 ms; `IPC write backlog` is the
sampled writable queue bytes; `audio socket writable` is the Node injection
socket buffer; `capture in flight` is the serialized media request bound;
native batch is the worker's maximum RDP read batch / duration.

| Platform | Loss | IPC pending max (bound) | IPC write backlog max B | Audio socket writable max B | Capture in flight max | Native batch max / ms | Worker CPU % | Node CPU % | System CPU % | Worker RSS max MiB | Node RSS max MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Astra 1.7.5 / GCC 8.3 | 0% | 1 (32) | 0 | 0 | 1 | 16 / 10.4 | 99.02 | 15.50 | 85.31 | 88.4 | 84.0 |
| Astra 1.7.5 / GCC 8.3 | 5% | 1 (32) | 0 | 0 | 1 | 31 / 10.9 | 99.97 | 6.61 | 63.23 | 88.5 | 84.9 |
| Astra 1.7.5 / GCC 8.3 | 10% | 1 (32) | 0 | 0 | 1 | 35 / 9.7 | 96.71 | 6.58 | 76.56 | 89.3 | 85.8 |
| RED OS 7.3 / GCC 11 | 0% | 2 (32) | 0 | 0 | 1 | 27 / 188.1 | 98.61 | 16.09 | 80.62 | 177.4 | 89.4 |
| RED OS 7.3 / GCC 11 | 5% | 2 (32) | 0 | 0 | 1 | 16 / 183.0 | 101.25 | 15.30 | 78.20 | 177.5 | 91.0 |
| RED OS 7.3 / GCC 11 | 10% | 2 (32) | 0 | 0 | 1 | 33 / 110.1 | 101.03 | 14.93 | 78.24 | 177.6 | 91.1 |

Configured bounds in the probe: `maxPendingRequests=32`,
`maxWriteBytes=131072` B, one capture request in flight, 120 ms PCM output
profile, 16 MiB file transfer in 64 KiB chunks. Worker RSS stayed below the
256 MiB normal-session target in these runs (Astra about 89 MiB, RED OS about
178 MiB); Node RSS is reported separately and is not included in the worker
number. RED OS transfer throughput was worker/FUSE-bound at about 0.25 MiB/s
in all three phases and showed no measurable packet-loss slope; Astra transfer
slowed from 4.63 to 0.87 MiB/s as loss increased. RED OS audio showed 128–188
PCM config/epoch transitions per 64 s with gap p95 35–38 ms and max
132–204 ms, versus 0–1 transitions on Astra; this is recorded as measured
packetizer/queue behavior, not acceptance of AUDIO-03 or SYS-01.

## 3. Evidence, scope and cleanup

Raw per-phase evidence is retained in the ignored local build area:

- `build/load-astra-loss{0,5,10}.json` and `.log`
- `build/load-redos-loss{0,5,10}.json` and `.log`
- `build/load-astra-final-console.log`, `build/load-redos-final-console.log`
- `build/iteration-535-pnpm-check.log`, `build/redos-load-worker-final.log`

All six phases completed with `failure=null`, `workerSha256Matches=true`,
`seedVerified=true`, `outputVerified=true`, `desktop.aliveAtMeasureEnd=true`,
non-zero PCM audio packets and `runtimeLeftover=0`. Guest cleanup after the
run removed the probe/helper scripts, temporary `/tmp` runtime directories and
Astra's disposable `load-stage`; `iptables -S OUTPUT` returned to
`-P OUTPUT ACCEPT`; no `glxgears`, `xrdp-sesexec`, `xrdp-chansrv` or XRDP
`Xorg` processes remained; `/home/sens/thinclient_drives` was empty and
`xrdp-sesadmin -c list` reported `No sessions`.

This run records a repeatable combined-load baseline bound to the exact commit
and worker hashes above. It does **not** close SYS-01, AUDIO-03, GFX-04,
FILE-04 or SYS-04: controlled RTT/jitter, input during impairment, stale-frame
drop counters, reconnect/recovery after impairment clears, browser
decode/render latency, microphone/end-to-end audio delay, resource limits and
the complete PERFORMANCE.md matrix remain separately required. The measured
RED OS capture p95 (37–45 ms) is above the 40 ms engineering target at 0% and
10% loss for this request-to-response metric, and RED OS PCM underruns/epoch
resets are recorded rather than waived.
