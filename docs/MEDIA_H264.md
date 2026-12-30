# Native AVC encoder

The first software provider implements MEDIA_PIPELINE section 4 and ADR-003:
encoding stays in C++, before Node. This block is verified on Windows x64.
The worker/Node/WebSocket/WebCodecs path now renders actual 1080p XRDP in Edge.
The full usable-desktop capability remains false until cursor/input and the
remaining interactive acceptance gates pass.

## Provider contract

VideoEncoder consumes bounded BGRA8 with an explicit stride and worker-clock
timestamp in microseconds. SoftwareH264Encoder owns an OpenH264 context,
I420 conversion storage and an AVC packetizer. Output spans are valid until
the next encode; transport consumers must take their own bounded copies.
No raw frames cross into JavaScript.

Dimensions must be even, from 16x16 through 3840x2160. Missing pixels, insufficient
stride and non-increasing timestamps are rejected before encoding. BGRA is
converted to limited-range Rec.601 I420; the matching colour description is
written to SPS VUI. Alpha and row padding are ignored.

EncoderOptions accepts 1–60 FPS, target/maximum 100,000–20,000,000 bits/s
(maximum at least target) and 1–2-second GOP.
Defaults are 30 FPS, 4 Mbit/s and 2 seconds. These are encoder settings, not a
measured browser FPS guarantee. Session profiles and capped scheduling are
implemented in [VIDEO_QUALITY.md](VIDEO_QUALITY.md); adaptive congestion remains
open. OpenH264 rate control uses the target/max bitrate fields; an instantaneous
transport byte budget is not enforced by the provider itself.

The provider uses screen-content mode, one spatial/temporal layer, Baseline
CAVLC, one reference and no B-frames. Frame skipping is disabled. Scene-change
detection, background detection and adaptive quantization are explicitly off for
the latency profile. BGRA-to-I420 conversion uses direct row pointers without
per-pixel clamp branches while preserving limited-range Rec.601 values.
EncoderOptions additionally accepts 1–4 threads, default 4, with fixed-number
parallel slices. Surfaces below 320 pixels wide or 192 pixels high use one thread
and one slice to avoid unsupported small rate-controlled slice layouts.
Native encoder timings split configuration, BGRA conversion, compression and
packetization; the standalone h264-benchmark measures a deterministic 1080p
workload. The Iteration 542 three-run Windows/MSVC Release benchmark records
4-thread total encode p95 19.381 / 25.942 / 27.069 ms, convert p95
2.732 / 4.034 / 4.290 ms and compress p95 15.398 / 20.579 / 22.881 ms (the
Iteration 331 total range was 33.730–39.882 ms); this encoder-stage sample is
not browser end-to-end latency.
The first frame, resolution changes and explicit recovery requests force IDR.
A worker-clock deadline also forces IDR when a static interval would otherwise
stretch the GOP beyond two seconds. Resolution changes rebuild the encoder and
parameter sets. After a provider failure, the consumer must recreate the encoder
and restart from config/IDR before continuing a predictive stream.

## AVCC output

AvcPacketizer accepts one complete Annex-B NAL per append, including 3- or 4-byte
start codes. It rejects embedded start codes, forbidden-zero-bit violations,
SVC/unsupported NAL types and missing parameter sets or slice data.

SPS/PPS are extracted into an AVCDecoderConfigurationRecord with deterministic
profile/compatibility/level, four-byte NAL lengths and one SPS/PPS pair.
Parameter sets are bounded to 1,024 bytes each. Complete access units use
four-byte big-endian lengths, contain no Annex-B prefixes, and are bounded
to 8 MiB including length fields. Keyframe state comes from IDR NALs.
The provider cross-checks it against OpenH264's frame classification.

## Private dependency and reproducibility

OpenH264 2.6.0#4 is selected from the pinned vcpkg baseline. The checked-in
overlay copies that exact port and adds Windows NASM include-path and SIMD dispatch fixes.
Meson resolves the workspace alias to an absolute Unicode path, which Windows
NASM cannot use for includes. The patch calculates the relative include path
before constructing the NASM generator, retaining SIMD assembly.
The upstream Windows Meson branch assembled x86 functions without defining X86_ASM
for the C++ dispatcher. The second patch defines X86_ASM and HAVE_AVX2 together with
the matching NASM flag. CPU detection selects supported instructions at runtime;
AVX2 is not a minimum host requirement. Both patch hashes are recorded in the build report.

The native package carries the OpenH264 DLL, copyright, overlay sources and
the applied patch SHA-256 in native-features.json. The relocated runtime probe
performs an actual BGRA → AVC → decoded I420 roundtrip and reports the loaded
module path. FreeRDP's incoming AVC420 decoder also links this private provider
with dynamic provider loading disabled; a separate public FreeRDP decode probe
and GFX callback fixtures verify that path. Incoming server GFX negotiation
remains distinct from outbound browser AVC acceptance. See [GFX](GFX.md).

## Capture, negotiation and records

CAPTURE_AVC/FRAME_AVC and the h264Capture HELLO bit are defined in
IPC_FOUNDATION.md. Native encoding remains lazy and runs on the RDP update
thread. JPEG and AVC share one pending capture. A new media attachment starts
from revision zero and force-IDR; static revisions otherwise produce no video.

Send the versioned media.hello envelope with data.codecs containing h264 and/or
jpeg, one or two unique entries. The server selects H.264 first when offered
and supported by the session backend; otherwise it selects JPEG when offered.
No supported codec produces MEDIA_NOT_IMPLEMENTED before media.ready.
Startup capability discovery shares the five-second negotiation deadline.

For H.264, media.ready reports codec=h264, effective maxFps (default 30), maxInFlight=1 and
maxPayloadBytes=8388608. A 34 ms native interval keeps the ceiling below 30 FPS;
this is not a measured motion/CPU performance guarantee. With `mediaDirtyNotify`,
dirty-revision wakeups pull the latest state immediately when render credit is
free, and a changed frame can settle for at most 4 ms of paint quiet (8 ms maximum
request age) to coalesce a single visual update; the 1 s unchanged poll is only a
missed-wakeup fallback. Legacy workers retain the previous paced pull behavior.
Slow consumers pause requests and coalesce RDP revisions without dropping a
transmitted predictive unit.

RWB1 VIDEO_CONFIG has schema u8=1, codec u8=1, width/height u16, reserved u16=0,
then AVCDecoderConfigurationRecord. VIDEO_ACCESS_UNIT carries the complete
AVCC access unit. Config uses DISCONTINUITY=2; IDR uses KEYFRAME=1, plus
DISCONTINUITY after config. Deltas use flags=0. Config precedes initial IDR,
dimension/config changes and decoder reset. Stream ID is 1; sequences start at
zero per attachment. Worker microsecond timestamps are preserved.

One unacknowledged access unit holds all credit. media.ack acknowledges that
unit's sequence after drawing and closing the decoded frame. The ACK deadline
is five seconds. WS encoded backlog is bounded to 8 MiB + 2,059 + 128 + 589,872 bytes
(including one independent [cursor shape](CURSOR.md));
the stored previous config is a small owned copy. Stale/replayed ACKs fail media.

## WebCodecs and recovery

The reference harness checks generic H.264 support before advertising it,
then checks the exact codec string/profile/level and description from config.
It configures VideoDecoder with optimizeForLatency and feeds timestamped
EncodedVideoChunks. VideoFrame output must match the pending timestamp and
display dimensions; it is drawn and closed in finally before credit returns.
The input queue allows at most five messages / 8 MiB + 8 KiB and one decode,
including the ordered display metadata extension. Display epoch changes preserve
transmitted credit and force config/IDR after its ACK; see [Display Control](DISPLAY_CONTROL.md).

It does not flush after each frame: WebCodecs flush requires a keyframe on the
next decode. The behavior is defined in the [WebCodecs specification](https://www.w3.org/TR/webcodecs/).
This path is verified in Edge; other browser/decoder implementations may buffer
output differently and require separate low-latency acceptance.

A decode error or 1.5-second output deadline sends media.reset with the failed
access-unit sequence. The server consumes that credit once, clears the config
cache, and forces a new config/IDR even on an unchanged revision. At most three
resets are allowed per attachment. Invalid/stale resets or exhausted recovery
close media while preserving the RDP session. Reattachment uses fresh tokens
and a new independent config/IDR. The host can explicitly attach with
codecs=['jpeg'] when AVC is unavailable.

Hardware auto/prefer/off selection, dynamic congestion bitrate control,
full framebuffer-to-browser latency budget acceptance, Linux integration, other
browsers and the 30-minute interactive acceptance gate remain pending. Private
`PIPELINE_STATS` reports bounded worker paint-to-send timing; [Iteration
541](ITERATION_541.md) recorded the pre-fix static-text/scrolling miss, and
[Iteration 542](ITERATION_542.md) records the named live Astra XRDP primary
H.264 browser scenes: paint-to-send p95 35.687 ms static-text, 35.098 ms
scrolling and 34.165 ms video (a second repeat 37.211 / 36.974 / 32.028 ms),
with browser decode/render p95 1.6–1.8 ms and browser queue p95 0.2 ms. The
JPEG fallback still misses 40 ms on static-text/scrolling, so GFX-04/SYS-04
remain open. See ITERATION_006.md for native codec evidence and ITERATION_007.md
for the actual browser path.

Node capture/write/render-credit durations, queued frame/byte counters and current
credit occupancy are exposed through protected `/metrics`; see [metric definitions](SESSION_API.md).
The automatic lab helper saves only fixed media series to
`.local-tests/media-metrics-<mode>.prom` alongside its existing browser evidence.
The timing stages overlap and do not establish full bridge or scene-transition latency.
