# Browser API and native IPC protocol

Current private clipboard transport assigns RWI1 kinds
45/46/47 with header preallocation bounds and dedicated bounded output slots.
Guarded native workers accept explicit raw connection schema-10 selection
(Iteration 231); unselected/pre-connect/retired dispatch returns unavailable.
Private typed Node selection/read/write now requires HELLO extension bit 8
`clipboardText` (Iteration 232). Content-free schema-2 revoke separately requires
bit 16 `clipboardRevoke` (Iteration 233). Native adapter selection now requires
both capabilities and a matching finite item reservation (Iteration 237).
Server control transport retains the WebSocket body limit (Iteration 236);
the [reference browser client](docs/CLIPBOARD_BROWSER.md) implements explicit
text operations without automatic clipboard access (Iteration 238).
[Private contract](docs/CLIPBOARD_IPC.md).
HTML development adds an independently versioned bounded
[inner item codec](docs/CLIPBOARD_IPC.md#html-inner-item-in-development).
Private HELLO bit 256, CONFIGURE schema 13 and schema-3 HTML commands/state are
implemented on `feature/html-clipboard`, along with shared public ownership and
the explicit HTML control extension, browser byte client, reference ClipboardItem
actions and inert selection conversion. Named Windows/Edge OS ClipboardItem
  acceptance also passes, followed by named prepared-Edge application roundtrips
  through Windows and Linux workers (Linux RWS1 and framed IPC). Broader
  platform/versioned release acceptance remains open.
[Private HTML handoff](docs/CLIPBOARD_IPC.md#private-worker-html-negotiation-and-handoff-in-development).
RWC1 version-1 byte chunks fit the existing 4 KiB message bound.
[Layout](docs/CLIPBOARD_CHUNKS.md), [commands/credit/deadlines](docs/CLIPBOARD_CONTROL.md).

## 1. API versioning

Image clipboard development adds an independently checked
[RGBA inner item](docs/CLIPBOARD_IPC.md#image-inner-item-in-development).
Private image handoff now adds HELLO bit 512, CONFIGURE schema 14 and outer
clipboard schema 4, with unchanged text/HTML layouts and reservation limits.
[Negotiation and ownership](docs/CLIPBOARD_IPC.md#private-image-handoff-in-development).
Public managed selection and the
[RWC1 image control extension](docs/CLIPBOARD_CONTROL.md#image-control-extension-in-development)
are now implemented in source with focused and full Windows/Linux checks.
The [browser byte client](docs/CLIPBOARD_BROWSER.md#image-byte-client-in-development)
now implements the same opt-in descriptor and shared transfer owner with focused
composition/Edge and full Windows/Linux checks. Explicit image ClipboardItem
actions now pass focused and full Windows/Linux checks plus a named actual
Windows/Edge opaque PNG OS profile. Actual RDP image application and broader
platform/feature acceptance remain open. Accepting inner bytes alone
grants no authority.

All public endpoints use `/v1`. Protocol version is independent of application semantic version. Breaking changes require `/v2` or an explicit negotiated protocol version.

## 2. REST API

Minimum endpoints:

```text
GET    /healthz
GET    /readyz
GET    /v1/build
GET    /v1/capabilities
POST   /v1/sessions
GET    /v1/sessions/:id
DELETE /v1/sessions/:id
POST   /v1/sessions/:id/attach-token
GET    /v1/sessions/:id/files            # bounded directory page
POST   /v1/sessions/:id/files            # streaming upload into sandbox
GET    /v1/sessions/:id/files/:fileId    # streaming download
POST   /v1/sessions/:id/files/directories
DELETE /v1/sessions/:id/files/:fileId
GET    /v1/sessions/:id/print-jobs
GET    /v1/sessions/:id/print-jobs/:jobId
```

The managed file endpoints are implemented on the unreleased managed-drives
branch and require trusted host opt-in plus session ownership. Binary requests
and responses stream through bounded private file IPC; browser IDs are opaque
session locators. The [file API contract](docs/FILES.md) defines request shapes,
pagination, limits, cancellation and error codes. RDPDR and final product
acceptance remain open; public 0.5.0 does not expose this API.

On the managed-drives development branch, `GET /v1/capabilities` additionally
returns `clipboardFiles: false`: file clipboard is explicitly deferred under
SPECIFICATION 2.7. This additive public API flag is independent of drive/file
service capabilities and adds no native HELLO bit or clipboard wire messages.
Clients treat false or absence as unavailable. Selecting files in an enabled
clipboard direction returns `RDP_SETTING_NOT_IMPLEMENTED` before backend start.
[File copy/paste scope and alternatives](docs/FILES.md#file-clipboard-is-deferred).

`POST /v1/sessions` returns only runtime identifiers and non-secret normalized capability data. It never echoes passwords/tokens.

## 3. Control WebSocket

### Additive session diagnostics (schema 1; 0.2.1 development)

Capability `sessionDiagnostics: 1` advertises the optional
`session.diagnostics.request` command. It uses the ordinary v1 control envelope
with a new increasing `seq` and empty `data: {}`. The reply type is
`session.diagnostics`; its data has `schema: 1`, matching `requestSeq`, owned
`sessionId`, current session `state`, `bufferedBytes` (0..65536) and optional
`display: { width, height }` from current public display metadata. No remote
contents, endpoint/identity/credential fields, raw errors or private pipeline
counters are included. Replies require the current authorized control lease,
share the 32-command/second budget and bounded send queue; this is request/reply,
not an automatic telemetry stream. Clients not using it need no wire change.
The required `stats.update`/performance scope below remains unfinished.
Fastify embedding adds a host-selected prefix without changing record bytes.
[Embedding and diagnostic scope](docs/FASTIFY_PLUGIN.md).

Endpoint:

```text
wss://host/v1/sessions/:id/control?token=<short-lived-attach-token>
```

After upgrade the token is immediately considered consumed or bound to that connection. Prefer Authorization header when the hosting environment permits it; query token is supported only when securely redacted from access logs.

### Message envelope

```json
{
  "v": 1,
  "type": "input.key",
  "seq": 481,
  "ts": 1791400000123,
  "data": {}
}
```

Required server events include:

- `session.state`
- `session.error`
- `auth.prompt`
- `certificate.prompt`
- `display.info`
- `display.resize`
- `display.resize.result` (implemented experimental Display Control slice)
- `input.paused` (nonfatal display transition)
- `cursor.position`
- `cursor.visibility`
- `clipboard.offer`
- `clipboard.data`
- `clipboard.data.complete`
- `clipboard.set.ready`
- `clipboard.set.ack`
- `clipboard.set.result`
- `clipboard.html.data` (explicit experimental HTML selection)
- `clipboard.html.data.complete`
- `clipboard.html.set.ready`
- `clipboard.html.set.ack`
- `clipboard.html.set.result`
- `printer.job.ready`
- `device.status`
- `stats.update`

Required client commands include:

- `input.key`
- `input.text`
- `input.pointer`
- `input.wheel`
- `input.touch`
- `display.resize.request`
- `clipboard.set`
- `clipboard.request`
- `clipboard.html.set` (explicit experimental HTML selection)
- `clipboard.html.request`
- `clipboard.ack`
- `auth.response`
- `certificate.response`
- `media.request-keyframe`
- `session.detach`

Every command has a size limit. Unknown `type` is rejected with a protocol error but must not crash the session.

### Experimental committed Unicode text (v1 additive extension)

`input.text` has exactly `data: { "text": "Ж中😀" }`, with 1..256 UTF-16 code
units, well-formed surrogate pairs and no NUL/C0/C1 controls except tab, LF and CR.
Text is transmitted exactly without normalization or layout translation. The
4096-byte control envelope remains. Text counts towards both the 256 total messages
and the shared 32 text/non-input commands per second. Invalid text/schema closes
the control attachment with a fixed error, without echoing input.

Only the current connected control lease can enqueue text. Each batch occupies one
of the existing 64 input queue slots; stale queued leases cannot send it. It resets
tracked physical input before Unicode units, and requires compiled `unicodeInput`
plus the server's negotiated Unicode Input capability. Resize pauses text without
replay. The additive server event `input.text.result` carries only
`{ "requestSeq": 481, "status": "sent" }`; status is `sent`, `unavailable`,
`paused` or `failed`. Sent confirms the worker input API returned success for the
whole batch, not consumption by the remote application. Unavailable/paused leave
the attachment and session alive. Other failures may close the attachment/session;
partial delivery is possible and text must never be automatically retried.

The reference harness exposes an explicit Unicode/IME text field with one pending
submission and a seven-second result deadline. Preedit stays local; submit is
disabled during composition, disconnect and display transition. The draft clears
only on sent or detach, remains on unavailable/paused, and is never echoed in events,
logs or metrics. A timed-out viewer detaches; its outcome is uncertain. Physical
canvas input remains available for shortcuts. See [input contract](docs/INPUT.md).

### Experimental touch input (v1 additive extension)

Session creation explicitly sets `input.touch=true`. `touch.info` is an additive
control-only readiness event with exactly `revision`, `generation` (nonzero u64
decimal strings), `width`, `height`, `enabled`, `maxContacts` and `availability`.
Availability is unavailable, handshake, ready, suspended, draining or incompatible.
Only ready has 1..10 maxContacts; other states have zero. Compiled touch capability
does not establish channel readiness, physical device support or remote acceptance.
Metadata is replayed on control attachment. No coordinates/contact IDs are logged.

`input.touch` data has exactly `{ "action": "begin", "contactId": 7, "x": 100,
"y": 200, "generation": "1" }`. Actions are begin/update/end/cancel, external IDs
are integers 0..2,147,483,647, x/y are bounded absolute coordinates 0..7679/4319.
Generation must match observed readiness and current display. Unknown fields,
invalid shapes and overflowing epochs are protocol errors; no mouse substitution.

Only the current connected control lease may enqueue contacts. Touch shares the
64-slot serialized input queue. Lease, readiness, generation and resize pause are
rechecked immediately before dispatch; rejected gestures are never replayed.
Reset is a terminal-contact barrier, also used on detach/resize/focus loss.
`input.touch.paused` carries `{ "requestSeq": 482, "code": "INPUT_TOUCH_UNAVAILABLE" }`;
codes also include INPUT_DISPLAY_TRANSITION, INPUT_TOUCH_INVALID_TRANSITION and
INPUT_QUEUE_FULL (native contact capacity, as well as the bounded host queue).
These semantic refusals leave the attachment/session alive; the harness clears
its local contacts and sends one reset when input was active. Successful submission
is API acceptance, not acknowledgement from the remote application.

The harness captures only Pointer Events with pointerType=touch and at most ten
contacts within negotiated limits. It uses the rendered display generation and
geometry, captures each pointer, forwards ordered transitions without a gesture
backlog, and cancels on pointercancel/lost capture. Blur/visibility/dispose or an
unavailable/new-generation event clears local ownership and resets server input.
Pen remains unsupported. Physical device and actual application acceptance remain
open; Edge emulated pointer/fake-control tests are not those acceptance tests.
Build/CLI/capability reports expose `penInput: false`. No pen HELLO bit or payload
is allocated. The owned RDPEI registration clears ENABLE_MULTIPEN_INJECTION before
channel initialization, even if the server offers it; touch features are preserved.

### Experimental Display Control (v1 additive extension)

Session creation must explicitly set `display.dynamicResolution=true`. A compiled
`displayControl` capability alone does not establish remote negotiation. Current
requests support one primary monitor, orientation 0 and scale 100%:

```json
{
  "v": 1,
  "type": "display.resize.request",
  "seq": 482,
  "ts": 1791400000124,
  "data": { "width": 1280, "height": 720, "deviceScale": 1 }
}
```

The control envelope retains its 4096-byte maximum and command rate limit.
No additional request fields are accepted. Width/height must be even integers
within 200..3840 / 200..2160, also subject to negotiated server area. Request
`deviceScale` is a ratio; values other than 1 are explicitly invalid for this
provider. Unknown rotation/multimonitor settings are not silently ignored.

Only the current control lease may request a layout. One request is reserved per
session, including while previously accepted input drains. Tracked input is reset
before dispatch. New non-reset input is paused, not replayed; `input.paused` carries
the fixed `INPUT_DISPLAY_TRANSITION` failure and does not close the connection.
Reset and detach remain available. Dispatch and result delivery recheck authority;
detaching before dispatch cancels it. A sent layout can still change the remote
desktop after detachment and its observation goes to the current attachment.

`display.resize.result` uses the server event envelope and data
`{ "requestSeq": 482, "status": "applied" }`. Status is one of `applied`,
`unchanged`, `unavailable`, `invalid`, `busy`, `send-failed`, `timeout`,
`disconnected`; a rejected command may also carry a fixed `error` object.
Applied requires a newer server-observed generation matching requested dimensions.
Timeout retains actual geometry; a later server observation remains authoritative.
The native confirmation deadline is 5 seconds, private IPC 6.5 seconds, and the
trusted SessionWorker boundary 7 seconds. A hung backend fails the session before
its reservation is freed; no overlapping retry is dispatched.

`display.info` replays the latest actual state on control attachment and on media
attachment after explicit `media.hello.data.display=true` negotiation;
`display.resize` announces a newer framebuffer generation. Their data contains
decimal-string u64 `generation` and `framebufferRevision`, actual `width`/`height`,
boolean `dynamicResolution`, `negotiated` and `resizing`, negotiated `maxWidth`,
`maxHeight`, `maxArea`, plus `pixelFormat: "BGRA8"`, `orientation: 0`,
`desktopScale: 100`, `deviceScale: 100`. Event scale values are percentages.
When negotiation is unavailable the three maxima are zero. Generation also
advances for a same-size framebuffer reset; caps/pending-state updates reuse it.
The revision is the generation's native dirty floor, not an encoded-frame counter.
Geometry/floor cannot change within an epoch. No request optimistically changes
actual dimensions or canvas size. See [Display Control](docs/DISPLAY_CONTROL.md).

## 4. Media WebSocket

Current input update — iteration 140: explicit session/media microphone Opus
selection activates type 10/stream 4 with a 1,315-byte maximum record, one
correlated input ACK and the existing grant/stop/reset barrier. PCM remains
unchanged; profile mismatch refuses without fallback. Reference browser Opus
capture selection remains open. [Contract](docs/MICROPHONE_OPUS_MEDIA.md).

Endpoint:

```text
wss://host/v1/sessions/:id/media?token=<attach-token>
```

Use binary messages only after initial JSON negotiation. The browser announces codecs it can decode; server chooses one supported by worker/build policy.

The experimental display extension is explicitly negotiated with optional boolean
`media.hello.data.display` (default false), and confirmed by `media.ready.data.display`.
Only opted-in media clients receive the small JSON display events above,
ordered before the next binary video configuration. An already transmitted access
unit retains its ACK/reset credit and deadline across a generation change. An
old-generation capture that has not been transmitted is dropped without consuming
binary sequence or credit. The next unit requires DISCONTINUITY configuration and
an AVC IDR, even for a same-size reset. The RWB1 header remains v1. The browser
finishes the previous transmitted decode/ACK, then replaces the decoder on config.
Input stays paused until actual metadata and the rendered epoch/dimensions match;
ordering between the separate control and media sockets is not assumed.
Media clients omitting this flag retain the original binary-only post-negotiation
video contract. Internal epoch/ACK safeguards apply to both client modes.

### Binary record header

Network byte order, 28 bytes:

```text
0   4   magic = "RWB1"
4   1   protocolVersion = 1
5   1   recordType
6   2   flags
8   4   streamId
12  4   sequence
16  8   timestampUs
24  4   payloadLength
28  N   payload
```

Record types:

```text
0x01 VIDEO_CONFIG
0x02 VIDEO_ACCESS_UNIT
0x03 AUDIO_CONFIG
0x04 AUDIO_PACKET
0x05 CURSOR_SHAPE
0x06 FILE_CHUNK_RESERVED
0x07 MIC_PACKET              # client -> server
0x08 STATS_BINARY_RESERVED
0x09 AUDIO_STATE             # server -> client; prepared, not activated yet
0x0a MIC_OPUS_PACKET         # client -> server; explicit matching Opus negotiation
```

Iteration 112 prepares a fixed PCM MIC_PACKET type 7/stream 4: nonzero sequence,
captured timestamp, input epoch and exactly 960 stereo S16LE 48 kHz frames.
Public negotiation, permission, lease and dispatch remain pending.
[Wire contract](docs/MICROPHONE_WIRE.md).

Iteration 113 adds isolated one-flight Node admission: sequence consumption,
capture continuity and lease/source checks before and after private submission.
Revocation drains its one owned sample slot; the host must additionally reset
native capture before ownership transfer. Public dispatch remains pending.
[Admission contract](docs/MICROPHONE_INGRESS.md).

Iteration 114 adds an isolated exclusive owner with a finite drain/reset/new-epoch
barrier. A scheduled reset alone grants no replacement authority; failure requests
host termination and permanently disables that owner. Public lease/socket routing
remains pending. [Ownership contract](docs/MICROPHONE_OWNERSHIP.md).

Iteration 116 connects the isolated owner to typed SessionManager media methods
bound to both attachment identities. Detach immediately revokes input and a
fresh native epoch gates replacement. No public socket command or capture
activation is introduced. [Session contract](docs/MICROPHONE_SESSION.md).

Iteration 117 prepares one media-lease scalar status subscription with explicit
server grant/retirement state. Control loss revokes and notifies synchronously;
consumer removal/fault also requires native retirement. These are typed library
events, not activated public JSON/binary messages or permission claims.

Iteration 118 prepares an isolated microphone media adapter with explicit
start/stop commands, scalar state and separate MIC_PACKET ACK correlation.
One sample/stop flight, fixed deadlines and shared backlog bounds are tested
with pure fake sockets; media.hello does not select this adapter yet.
[Prepared shapes and limits](docs/MICROPHONE_SOCKET.md).

Iteration 119 activates that adapter only for explicit
`media.hello.data.microphone: {codec: "pcm", sourceStatus: true}`. Ready confirms
the fixed input profile/deadlines; microphone state/start/stop/result/ACK stay
separate from video/output audio credit. Selected mixed media gets 160 incoming
messages/s and microphone commands 16/s; prior 32/128 budgets and 4 KiB input
preallocation remain. Actual sockets are verified with fake RDP backends;
normal native input creation and browser permission/capture remain gated.
[Negotiation and routing contract](docs/MICROPHONE_SOCKET.md).

Current update — iteration 127: the reference viewer now selects this profile
explicitly with gesture-only microphone controls, bounded startup/cleanup and
independent JSON/ACK routing. Synthetic Edge/viewer/socket evidence establishes
browser composition; native selection and actual AUDIN/device acceptance remain
open. [Viewer contract](docs/MICROPHONE_VIEWER.md).

Iteration 128 enables native high-level PCM selection only with pcmInput and
microphoneReset HELLO capabilities. No public/private wire shape changes; actual
XRDP source replay is waiting epoch 0 without capture. Opus input and actual
recording acceptance remain open. [Evidence](docs/history/iterations/101-150.md#iteration-128).

Iteration 131 prepares RWB1 MIC_OPUS_PACKET type 10/stream 4, 42..1,315 bytes,
with epoch, measured encoder lookahead and one bounded stereo 20 ms packet.
The standalone 26..1,299-byte private input payload has no assigned RWI1 kind.
Neither route nor Opus microphone selection is activated by these codecs.
[Wire contract](docs/MICROPHONE_OPUS_WIRE.md).

Iteration 134 assigns private RWI1 input kind 44 (26..1,299 bytes, nonzero
correlation) and CONFIGURE schema 8 / Opus input bit 32, mutually exclusive
with PCM input bit 16. Current workers validate then reply unavailable and
refuse Opus selection before secret/connect; no input capability is advertised.
[Private contract](docs/MICROPHONE_OPUS_IPC.md).

Iteration 136 activates raw guarded-Windows schema-8 Opus input through one
selected handoff and RDP-thread AUDIN/decoder owner. HELLO/typed/public Opus
input remain disabled; non-guarded workers explicitly refuse it. No wire shape
changes beyond the assigned preparation. [Worker contract](docs/MICROPHONE_OPUS_WORKER.md).

Iteration 137 adds private HELLO schema-1 suffix bit 1 (`opusInput`) with
microphoneReset/pcmInput/connectCore dependencies. Guarded Windows CLI/build
REST agree with the handshake; legacy absence means false. Typed private Node
selects schema 8 and sends kind 44 with one shared send/reset flight, copied
encoded storage and current source epoch checks. The state body remains the
normalized PCM descriptor. Public/session/browser Opus input remains disabled.

Video flags include `KEYFRAME`, `DISCONTINUITY`, `END_OF_STREAM`. Audio flags include `DISCONTINUITY`.

### H.264 payload

Define one format and do not mix Annex-B/AVCC silently. Recommendation: `VIDEO_CONFIG` carries AVCDecoderConfigurationRecord; access units use AVCC length-prefixed NAL units because this maps cleanly to WebCodecs `VideoDecoderConfig.description`. The native encoder adapter is responsible for conversion from provider output.

### Audio payload

Current iteration 94 enables explicit public PCM **or Opus** selection and
gesture-activated harness delivery with one audio ACK credit. Historical
preparatory gates below are superseded by the
[current Opus negotiation contract](docs/AUDIO_OPUS_PUBLIC.md).

Opus mode uses complete Opus packets with timestamps. PCM mode uses interleaved signed 16-bit little-endian frames and explicit sample-rate/channel config.

The preparatory private Opus payload schema is specified in
[AUDIO_OPUS_WIRE.md](docs/AUDIO_OPUS_WIRE.md): RWI1 kind 36, zero request ID,
26..1,299-byte bounded body and one stereo 20 ms frame. No public Opus media
negotiation, source-state mode or browser activation is introduced by that codec
preparation; current public Opus selection remains explicitly unsupported.

Preparatory private CONFIGURE schema 6 adds a mutually exclusive Opus flag
while preserving earlier masks and body bounds. Current workers refuse that
selection before secret/connect; public settings and HELLO remain unchanged.
[Private schema contract](docs/IPC_FOUNDATION.md#preparatory-connection-schema-6-iteration-82).

Iteration 84 activates that raw native flag on guarded Windows builds, fixing
dispatcher/session ownership to the same codec. HELLO and high-level Node/public
Opus selection remain unchanged. [Native wiring](docs/IPC_FOUNDATION.md#raw-native-opus-profile-wiring-iteration-84).

Iteration 85 adds experimental private HELLO bit 8192 and typed WorkerProcess
selection; old workers report false and are refused before secret delivery.
Public sessions/media/viewer still reject Opus pending delivery/recovery ownership.
[Private Node activation](docs/IPC_FOUNDATION.md#private-typed-opus-activation-iteration-85).

Additional preparatory RWB1 Opus records use stream 3: codec-1 AUDIO_CONFIG is
48 bytes, raw AUDIO_PACKET is 30..1,303 bytes, and codec-1 AUDIO_STATE is 68 bytes
with matched body/header time. The isolated browser parser checks these layouts;
no Opus viewer, public selection or ACK owner is activated. See the
[source/RWB1 preparation contract](docs/AUDIO_OPUS_WIRE.md#source-state-and-rwb1-preparation-iteration-76).

The first PCM schema is specified in [AUDIO_PCM.md](docs/AUDIO_PCM.md#pcm-ipcrwb1-codec-foundation).
It uses audio stream ID 3, separate from video 1 and cursor 2: AUDIO_CONFIG has
20 bytes describing schema 1, PCM codec 2, S16LE stereo 48 kHz, 960-frame packets
and a nonzero stream epoch. AUDIO_PACKET has exactly 3,840 sample bytes (20 ms),
with timestampUs unchanged from the worker and DISCONTINUITY flag 0x0002 on reset
or attachment. Private metadata is not prepended to the public sample payload.
Windows bundled workers activate opt-in PCM on private IPC with typed Node
source/config/packet listeners, public session/media negotiation and explicit
reference harness gesture activation. Actual audible RDP remains unverified;
Opus is open. [Private activation](docs/IPC_FOUNDATION.md#private-pcm-worker-activation-iteration-66),
[public viewer](docs/history/iterations/051-100.md#iteration-071).
Private source status schema 1 is now prepared as RWI1 AUDIO_STATE kind 35 with
40 bytes. Its public preparatory counterpart is RWB1 AUDIO_STATE type 0x09,
stream 3, DISCONTINUITY 0x0002, exact 40-byte payload. Payload repeats the worker
timestamp and must match the header timestamp. Revision, epoch, availability,
immutable opt-in and fixed requested profile follow the private status schema.
It shares the attachment's audio sequence with config/PCM, never cursor/video
sequences. Stop/reset status must use the same ordered media socket as PCM;
cross-socket ordering is not assumed. No public JSON control event is added.
The opt-in worker emits private status; API emits the public extension only after
explicit PCM/source-status media negotiation.
Default packet-only browser
ownership refuses it. Isolated `sourceStatus: true` ownership requires increasing
status revision, nondecreasing epoch/clock and immutable opt-in. Status clears
pending config/samples and schedules Worklet reset before fresh config/PCM; ready
and its matching config are required before samples. The reference harness
selects source status and one-record Worklet admission credit only after a user
gesture. [Browser ownership](docs/AUDIO_PCM.md#browser-source-status-ownership).
[Status codec contract](docs/AUDIO_PCM.md#pcm-source-status-codec-preparation).

### Opt-in PCM media socket (iteration 69)

The additive v1 `media.hello.data.audio` extension is exactly
`{"codec":"pcm","sourceStatus":true}`. Omission preserves the legacy video/cursor
protocol. A selected backend must expose PCM media lease ownership; otherwise
negotiation fails with MEDIA_NOT_IMPLEMENTED. `media.ready.data.audio` confirms
`codec: "pcm"`, `sourceStatus: true`, `streamId: 3`, `maxInFlight: 1` and
`ackTimeoutMs: 2000`. This route is available to typed PCM backends, including
the opt-in Windows native adapter. Browser creation/playback requires explicit
user activation; source waiting is not audible acceptance.

Every stream-3 RWB1 record (status, config and samples) consumes one shared audio
credit. The client sends exactly `{"v":1,"type":"audio.ack","data":{"sequence":N}}`
on the media socket after its Worklet has accepted the corresponding command.
This acknowledges bounded receiver admission, not audible completion. Sequence N
must match the single outstanding record. It is independent of video `media.ack`,
cursor sequence and JSON envelope sequence; neither ACK releases another stream.
No audio ACK is accepted without PCM negotiation. Wrong/duplicate/expired ACK
closes media, preserving RDP/control ownership. Negotiated PCM permits at most 128
incoming commands/sec; legacy media keeps 32/sec. No Opus/microphone selector exists.

Attachment replays only source/config metadata and joins the next fresh sample
with discontinuity. Config waits for a sample and uses its captured timestamp,
which can precede the status observation clock. One copied latest pending sample
is replaced with discontinuity when behind. Stop/reset discards unsent samples;
an already admitted record keeps its credit until ACK. Ordered status reaches the
same Worklet before fresh config/samples. Both receiver ACK and blocked local
socket admission have a two-second deadline. Local queue bounds do not establish
end-to-end latency or audible RDP acceptance. [Evidence](docs/history/iterations/051-100.md#iteration-069).

## 5. Attach semantics

One session may support multiple read-only viewers later, but v1 has one controlling browser attachment by default. A second attachment is rejected or marked view-only according to policy. Input authority is explicit.

On attach:

1. send display/media configs;
2. send current cursor shape/position;
3. request an IDR/keyframe;
4. start audio at the next packet boundary;
5. reset browser-side sequence expectations.

## 6. Worker IPC

Worker IPC is not exposed to browser clients. It uses a binary envelope:

```text
magic      4 bytes "RWI1"
version    u16
kind       u16
flags      u32
requestId  u64
length     u32
payload    length bytes
```

Classes:

- lifecycle/config;
- secret material;
- state/prompt;
- input;
- display/cursor;
- encoded video/audio;
- clipboard;
- file/device/printer events;
- stats/heartbeat.

All `length` values are checked against message-class maxima before allocation. IPC parser has fuzz tests.

Linux primary packet-carrier framing is specified in
[LINUX_SEQPACKET.md](docs/LINUX_SEQPACKET.md). Its versioned RWS1 prefix wraps
bounded chunks of this unchanged envelope. Iteration 193 verifies the codec;
iteration 200 activates automatic primary selection for a verified private
worker/addon pair, preserving explicit and legacy framed fallback. Actual
Linux/XRDP connected graphics and resize pass in iteration 201; this does not
change the browser protocol or establish the remaining resource/device gates.

The additive private reset kinds 37/38 are fixed, correlated RWI1 messages;
see [audio reset contract](docs/AUDIO_RESET.md). Iteration 87 prepares the codec
and explicit unavailable worker response. It enables no public reset message.

Iteration 103 adds private RWI1 microphone kinds 39/40 with fixed schema-1 PCM /
result bodies and nonzero request correlation. Workers explicitly reply
unavailable; microphone settings/capability, public MIC_PACKET, permission and
capture remain unactivated. [Private input codec](docs/MICROPHONE_PCM_WIRE.md).

Iteration 105 prepares private RWI1 MICROPHONE_STATE kind 41, fixed schema-1
input readiness with zero unsolicited ID. No worker/public emission or capture
activation is added. [Input status contract](docs/MICROPHONE_STATE.md).

### Private managed-file worker service (schema 1, in development)

The unreleased managed-drive runtime adds HELLO extension bit **2048**. It
requires bit 1024, `connectCore` and Windows/Linux; it identifies the internal
guarded adapter, not completed public drive acceptance. Public `drives` stays
false until the remote application and packaged acceptance matrix passes.

HELLO extension bit **4096** advertises the optional trusted-host XRDP legacy
delete policy. It requires bit 2048 and its prerequisites. Initialize-command
flag **1** enables that policy for the file owner's lifetime; zero preserves
strict access and handle semantics. Older workers must be refused before this
flag or connection credentials are sent. It is not a session/browser option.

CONFIGURE **schema 15** carries the existing schema-14 fixed fields (image is
optional in schema 15), followed by a big-endian u16 drive count **1..32**.
Each descriptor contains u16 byte length + ASCII name, u16 byte length + ASCII
logical subdirectory, u8 read-only policy **0/1**, and u8 reserved **0**. Names
are 1..64 bytes (`A-Z a-z 0-9 _ -` and spaces), subject to portable filename
rules both in full and in their first seven bytes. The case-insensitive first
seven bytes must be unique across all descriptors; PreferredDosName reserves
its eighth byte for NUL. The full configured ASCII name is retained separately
from that preferred alias. This corrects the unreleased schema-15 validation;
descriptor field sizes and envelope bounds do not change. Subdirectories are 1..253
bytes, at most 31 slash-separated components containing only alphanumerics,
underscore and hyphen; reserved device names are refused. Neither field is a
host path, addin argument or authorization token.

CONFIGURE **schema 16** carries the schema-15 drive section with a relaxed
drive count **0..32** (a ports-only session needs no drive). A big-endian
u16 serial count **0..16** precedes the serial descriptors. The u16 parallel
count **0..16** follows the last serial descriptor and precedes the parallel
descriptors. Both counts are mandatory. Either class may be empty and at
least one port must be present. Each serial descriptor contains u16
length + alias name (1..64 bytes, `A-Z a-z 0-9 _ -` and spaces), u16
length + trusted host path (1..1024 UTF-8 bytes, never request-supplied),
u16 length + driver name (empty or exactly `Serial`, `SerCx` or `SerCx2`),
u8 permissive **0/1** and u8 reserved **0**. Each parallel descriptor
contains the alias name, trusted host path and a u16 reserved **0**.
Leading or trailing spaces and case-insensitive alias duplicates within each
class are refused. The existing 16384-byte total CONFIGURE limit still applies. The host
path travels only through this private CONFIGURE after Node resolved a
deployment alias; session JSON cannot supply or enlarge it.

Private HELLO extension bits **131072** (`hostPorts`) and **262144**
(`hostParallel`) require bits 2048, 1024 and 8192; `hostParallel` also
requires `hostPorts`. A serial selection requires `hostPorts`; a parallel
selection requires both flags. Linked Linux and Windows workers with managed
channels advertise `hostPorts` for local serial admission. Linked Linux
workers also advertise `hostParallel` for canonical `/dev/parport0` through
`/dev/parport15` ppdev admission; Windows workers refuse parallel selections.
See [Iteration 467](docs/ITERATION_467.md), [Iteration 469](docs/ITERATION_469.md)
and [Iteration 470](docs/ITERATION_470.md). Node refuses any serial/parallel
selection with `RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET when the
required flags are absent. Workers without a compiled backend still refuse
direct schema-16 CONFIGURE before acknowledgement. Linked workers refuse
invalid aliases, unsupported driver options, duplicate devices, drive
collisions and failed device admissions before acknowledgement. They narrow
the schema to 1–7 ASCII bytes for a port alias, an empty serial driver and
permissive mode off. Linux serial requires an absolute trusted terminal path
without symlinks; Linux parallel requires the canonical ppdev name
`/dev/parport0`..`/dev/parport15` and performs its own node identity check and
exclusive claim. Windows serial requires uppercase `COM1` through `COM4096`
without leading zeros. The equivalent local spelling, for example
`\\.\COM107`, identifies the same device for duplicate checks. Only the
deployment can set these paths. Both HELLO and the worker `--capabilities`
report expose the same port flags. If a linked worker refuses the port
selection during CONFIGURE, it sends `Error` code **12** for the CONFIGURE
request id before exiting with status 2; Node maps it to
`RDP_SETTING_NOT_IMPLEMENTED`. That packet carries no host path, alias, driver
or peer text. Other CONFIGURE failures retain their existing behavior.
The bridge owns the guarded DEVICE service because
the pinned FreeRDP 3.32.1 SDK compiles no serial/parallel client channel.

CONFIGURE **schema 17** carries schema 16 with zero serial and parallel
descriptors allowed. It appends u8 proxy type (**1** HTTP CONNECT, **2**
SOCKS5), u8 reserved **0**, big-endian u16 proxy port **1..65535**, and a
u16 length followed by the proxy hostname. The proxy and RDP target accept
ASCII DNS labels, dotted IPv4 addresses or unbracketed IPv6 literals without
scope IDs. DNS names are limited to 253 bytes and have no final dot. There
are no proxy credential fields in CONFIGURE. The 16384-byte limit still applies.
Private HELLO bit **2097152** (`rdpProxy`) requires `connectCore`. The SDK
sends schema 17 only when the worker advertises the capability. The worker
uses the explicit proxy independently of environment proxy settings and does
not retry directly if the proxy refuses or times out. RDP certificate
validation uses the configured target identity. Printer cache and spool
setup require a direct route.
Private HELLO bit **4194304** (`rdpProxyIpv6`) requires `rdpProxy`. The SDK
requires this bit when either address is IPv6. The worker adds IPv6 brackets
in HTTP CONNECT authorities and uses address type 4 in SOCKS5.

CONFIGURE **schema 18** uses the schema-17 layout with proxy route byte 1
set to **1** to select authentication. Private HELLO bit **8388608**
(`rdpProxyAuth`) requires `rdpProxy`. When this schema is selected, the
subsequent SECRET payload is big-endian u16 RDP password byte count, u8
proxy username byte count, u8 proxy password byte count, then the three
UTF-8 byte strings in that order. The RDP password is **0..4096** bytes.
Each proxy field must be **1..255** bytes, with no NUL. An HTTP Basic
username cannot contain a colon. Exact payload length is mandatory. The
maximum SECRET envelope is **8196** bytes for schemas 21 and 22 (see below); schema 18
itself is at most **4610** bytes, and previous CONFIGURE schemas retain the
legacy raw RDP password and its 4096-byte bound.

CONFIGURE **schema 19** uses the schema-17/18 layout with proxy route byte 1
selecting authentication (**0** or **1**). With no proxy, route byte 0 is
**0** and auth, port and hostname are all zero/empty. After the proxy block
it appends u8 OpenSSL TLS security level **0..5** and a u16 length plus the
optional ASCII certificate server name. The server name is empty or an ASCII
DNS name, dotted IPv4 address or unbracketed IPv6 literal up to 253 bytes.
Private HELLO bits **16777216** (`rdpTlsSecurityLevel`) and **33554432**
(`rdpServerName`) require `connectCore`. The worker maps the level to
`FreeRDP_TlsSecLevel` and maps a nonempty server name to
`FreeRDP_UserSpecifiedServerName` for SNI and certificate verification while
the TCP route still targets the configured host and port. Redirected or
unexpected certificate hostnames remain refused. The default security level
is **2** (112-bit); selecting a higher level can make the TLS handshake fail
before any certificate prompt. Private HELLO bit **67108864**
(`certificateValidity`) requires `connectCore` and tells Node that the worker
rejects expired/not-yet-valid certificates before emitting certificate.prompt;
the trusted-host persistent store requires this capability for remember.

CONFIGURE **schema 20** uses the schema-19 layout and appends diagnostic logging
configuration: u8 FreeRDP log level (**0** TRACE, **1** DEBUG, **2** INFO,
**3** WARN, **4** ERROR, **5** FATAL, **6** OFF), u16 filter count **0..16**,
then each u16 byte length plus ASCII `logger.path:LEVEL`. Each filter is
**3..256** bytes, uses dot-separated `A-Z a-z 0-9 _ - *` components and one
uppercase level from `OFF, FATAL, ERROR, WARN, INFO, DEBUG, TRACE`; empty,
duplicate-separator, comma, whitespace, control and trailing bytes are refused.
The existing **16384-byte** CONFIGURE limit and all schema-1..19 encodings are
unchanged. Private HELLO bit **134217728** (`freeRdpLogging`) requires
`connectCore`; linked workers advertise it in HELLO and `--capabilities`.
Node sends schema 20 only for effective `diagnostics` settings (an explicit
`freeRdpLogLevel` or nonempty `freeRdpLogFilters`); absent/empty diagnostics
keep the legacy schema and workers without the capability refuse before
CONFIGURE/SECRET with `RDP_SETTING_NOT_IMPLEMENTED`. The worker maps the level
to the WinPR WLog root level and filters to `WLog_AddStringLogFilters`; default
logging is **OFF**. Emitted worker stderr records use the fixed
`BRIDGE_LOG:<LEVEL>:<text>` prefix and never carry structured data/raw FreeRDP
frames. Text is redacted and bounded by the worker before emission; Node's
optional host-only callbacks accept only bounded printable-ASCII records and
never forward raw stderr, nor expose logs through public session snapshots,
events, metrics or browser attachments. See [CONNECTION_CORE](docs/CONNECTION_CORE.md)
and [SESSION_API](docs/SESSION_API.md).

CONFIGURE **schema 21** uses the schema-20 layout (diagnostic logging is always
present in this schema; absent settings encode level **6** OFF with zero
filters) and appends the RDP Gateway route: u8 credential mode (**0** same
target credentials, **1** separate username/password, **2** gateway access
token), u8 transport (**0** auto, **1** HTTP, **2** RPC), big-endian u16 gateway
port **1..65535**, then three u16-length UTF-8 strings for gateway host
(1..253 bytes, ASCII DNS name, dotted IPv4 or unbracketed IPv6 literal without
scope IDs), gateway username (0..256 bytes) and gateway domain (0..256 bytes).
Gateway username is nonempty only in mode **1**; mode **0** and **2** require
empty username and domain. Enabled gateway CONFIGURE requires a nonempty target
username; mode **0** uses it for both target and gateway.
Schema 21 requires a direct proxy route (all zero proxy bytes); gateway and an
explicit HTTP/SOCKS5 proxy are mutually exclusive. The **16384-byte** CONFIGURE
limit and all schema-1..20 encodings are unchanged. Private HELLO bit
**268435456** (`rdpGateway`) requires `connectCore`; linked workers advertise it
in HELLO and `--capabilities`. Node requires this bit for every enabled gateway
and refuses older workers before CONFIGURE/SECRET with
`RDP_SETTING_NOT_IMPLEMENTED`.

Gateway credentials use the separate SECRET message, never CONFIGURE, argv,
environment, logs, errors or metrics. For schema 21:

- mode **0** (same credentials): the legacy raw UTF-8 RDP password payload,
  **1..4096** bytes; the worker copies it to both the target password and
  gateway password and uses the target username/domain from CONFIGURE.
- mode **1** (separate credentials): big-endian u16 RDP password length
  **1..4096**, u16 gateway password length **1..4096**, then both UTF-8 byte
  strings; gateway username/domain came in CONFIGURE.
- mode **2** (access token): big-endian u16 RDP password length **1..4096**,
  u16 gateway access token length **1..4096**, then both UTF-8 byte strings.

Exact SECRET length is mandatory, with no NUL or invalid UTF-8. The maximum
schema-21 SECRET envelope is **8196** bytes. The worker maps gateway route,
port, transport, usage method, credentials and access token to the pinned
public FreeRDP Gateway settings; `GatewayResponseTimeout` is bounded by the
configured connect deadline. A gateway TLS certificate is verified strictly
against the configured gateway host and port and the system trust store
(`VERIFY_CERT_FLAG_GATEWAY | VERIFY_CERT_FLAG_LEGACY`); it is not eligible for
target certificate prompts or the target persistent trust store. A gateway
certificate failure fails closed without prompt or target connection. The
target RDP certificate inside the gateway tunnel retains the existing target
host/server-name policy and prompt path. Gateway connection and access token
values are wiped from settings after connect settles. The pinned FreeRDP
3.32.1 PAA access-token flow applies to its HTTP/WebSocket RDG transport. Live
HTTP/NTLM connections with same and separate gateway credentials, desktop
frames, gateway and target authentication failures, timeout, cancellation and
cleanup are verified against Windows Server 2022 RD Gateway
([Iteration 545](docs/ITERATION_545.md)); RPC transport and live PAA
access-token profiles remain unclaimed. Local certificate refusal, timeout,
cancellation and cleanup are covered separately.

CONFIGURE **schema 22** uses the schema-20 layout (diagnostic logging is
always present; absent settings encode level **6** OFF with zero filters)
without the schema-21 Gateway block, and appends one u8 target-auth mode
(**1** restricted-admin password, **2** restricted-admin NT hash). Schema 22
requires a nonempty target username, a direct zeroed proxy route, no enabled
Gateway, and NLA-capable security (`security` **0** auto or **1** NLA; **2**
TLS-only is refused). The **16384-byte** CONFIGURE limit and schema-1..21
encodings are unchanged; schema 21 remains the only Gateway schema, and a
schema-22 payload with trailing bytes or an invalid mode is rejected.

Private HELLO extension bit **536870912** (`rdpRestrictedAdmin`) requires
`connectCore`; linked workers advertise it in HELLO and `--capabilities`, and
the known extension mask is **2147483647**. Private extension bit **1073741824**
(`mediaDirtyNotify`) also requires `connectCore` and adds unsolicited kind **70**
`MEDIA_DIRTY` (zero requestId, u64 nonzero revision). It is a bounded
latest-state wakeup after the first capture request; Node uses it for event-driven
pulls and retains polling for older workers. No public wire shape changed. Node sends schema 22 only for an
explicitly policy-admitted `auth.mode: 'restricted-admin'` configuration and
refuses older workers before CONFIGURE/SECRET with
`RDP_SETTING_NOT_IMPLEMENTED`. Authentication mode `restricted-admin` and
`auth.passwordHash` are refused unless the trusted host supplies
`SessionConfigPolicy.restrictedAdmin === true`.

Restricted-admin credentials use the separate SECRET message and never appear
in CONFIGURE, argv, environment, logs, errors or metrics. Schema 22 mode **1**
accepts the legacy canonical UTF-8 target password payload (**1..4096** bytes,
no NUL). Mode **2** accepts a raw **32-byte ASCII hexadecimal NT hash**
(case-insensitive `0-9 a-f A-F`, no prefix, NUL or other bytes); binary
16-byte hashes and any other length are refused. Both modes preserve the
**8196-byte** SECRET envelope limit. Native workers set pinned FreeRDP public
settings `FreeRDP_RestrictedAdminModeRequired=TRUE`,
`FreeRDP_ConsoleSession=TRUE` and `FreeRDP_NlaSecurity=TRUE`; mode 1 sets
`FreeRDP_Password`, while mode 2 sets `FreeRDP_PasswordHash` for WinPR's
restricted-admin NTLM hash path. Both values are added to native log redaction
and wiped from FreeRDP settings after connect settles.

On Windows workers the sanitized child environment forces
`WINPR_NATIVE_SSPI=0` so NLA uses the same WinPR SSPI implementation as Linux
(needed for `SEC_WINPR_AUTH_IDENTITY_PASSWORD_HASH`) and sets
`OPENSSL_MODULES` to the worker executable directory so the bundled OpenSSL
legacy provider supplies MD4 for NTLM. Installed Linux workers keep sanitized
`HOME` and set `OPENSSL_MODULES=<prefix>/lib/ossl-modules` only when the
bundled `legacy.so` exists next to the worker's `bin` directory. Neither
environment carries credentials. Live verification against a Windows 10 RDP
target joined to a Samba AD domain confirmed restricted-admin password and
NT-hash logons (including explicit NLA and uppercase 32-hex hashes) for domain
and local administrators, stable nonblank desktop JPEG frames and
`RDP_AUTHENTICATION_FAILED` refusal for wrong passwords/hashes. The target must
enable Restricted Admin mode
(`HKLM\SYSTEM\CurrentControlSet\Control\Lsa\DisableRestrictedAdmin` DWORD 0);
a non-admin domain identity reaches a Windows account-restriction screen
(27,523-byte frame) followed by server logoff (native error 65548), not a
desktop. Linux-linked GCC 8.3.0 worker checks against the same target pass with
secrets absent from argv/environment/logs/outcomes and cleaned runtimes.
Iteration 512's 12,915-byte frame was the initial blank framebuffer and did not
establish desktop capture; see [Iteration 513](docs/ITERATION_513.md). Wider
Windows Server/domain OS profiles remain open.

HTTP CONNECT sends Basic authorization. SOCKS5 offers only username/password
authentication when a pair is supplied. These mechanisms send credentials
over the proxy TCP leg without encryption by the bridge, so use a trusted
network or an independently protected proxy leg. The RDP TLS endpoint and
the worker's credential IPC are unchanged by the proxy authentication mode.

Private HELLO bit **524288** (`hostPortActivity`) requires `hostPorts`.
An SDK that wants an activity summary sends **66** in place of CONNECT
after configuring at least one port. Kind 66 has an empty body and a
nonzero correlation ID. The reply is the existing CONNECT_ACK.
Workers send no summary for ordinary CONNECT.

On retirement of the guarded devices, the worker may send one **67**
before terminal STATE. The correlation ID is zero and the body is exactly
32 bytes. For serial and then parallel, the body contains four big-endian
u32 counters in this order. Successful logical opens, opens with observed
use, retirements on uncertain I/O, and closed opens. Closed equals opened
in the final summary. Use and I/O retirements cannot exceed opens.
Each counter for an unselected class must be zero. Node rejects malformed,
unsolicited, duplicate or post-terminal records. A forced termination
or missing retirement confirmation can leave the summary absent.

Private HELLO bit **1048576** (`hostPortActivityV2`) requires
`hostPortActivity`. With this bit the SDK prefers empty kind **68** over
66. The worker replies with CONNECT_ACK and uses kind **69** for the
optional terminal summary. Its 40-byte body contains five big-endian
u32 counters for each class. The first four retain the original order
and the fifth counts IO that the OS confirmed as cancelled after a worker
request. This count cannot exceed the IO-retirement count. A driver
disconnect without confirmed cancellation counts only as an IO retirement.
The SDK requires the summary version requested at CONNECT.

Only CONFIGURE's envelope limit increases to **16384 bytes**, checked before
body allocation. Schemas 1..14 retain their **2048-byte** decoder bound and
unchanged encoding when drives are omitted. Native file-service initialization
must succeed before selected drives may be configured. Unknown capability,
missing trusted host file policy or an unsupported redirection selection must
refuse before CONFIGURE/SECRET. Shutdown joins RDP producers and releases all
share pins before file-owner cleanup.

RWI1 kinds **48/49** carry file command/result records. Both require a nonzero
correlation ID and a body of **40..65576 bytes**, checked before allocation.
HELLO schema-1 extension bit **1024** advertises this private service on Windows
and Linux independently of RDPDR. It does not advertise usable managed drives,
HTTP file endpoints or file clipboard. Older workers remain unsupported.

| Offset | Width | Field |
| --- | --- | --- |
| 0 | 2 | Schema: 1 |
| 2 | 2 | Operation: 1..13 |
| 4 | 2 | Status; commands require 0 |
| 6 | 2 | Flags; initialize permits XRDP legacy-delete bit 1, commit permits replace-file bit 1 |
| 8 | 8 | Private native entry ID / initialization total-byte limit |
| 16 | 8 | Offset, parent/cursor or initialization per-file-byte limit |
| 24 | 8 | Count, size or initialization entry limit |
| 32 | 4 | Exact trailing data length: 0..65536 |
| 36 | 4 | Reserved: 0 |

All integers are unsigned big-endian. Operations are initialize, begin-upload,
write, commit, abort, open-download, read, close-download, list, mkdir, remove,
retire and open-spool, numbered in that order. Status codes 0..12 are ok, invalid, missing,
exists, denied, busy, limit, disk-full, unavailable, retired, retained, io,
not-empty. Invalid encodings terminate IPC; ordinary admitted filesystem
refusals return a typed result. Results carry zero flags; refused results have
no data. Decoders enforce operation-specific canonical zero fields and limits.
Limits/offset arithmetic is capped at `INT64_MAX`; entry limits at 65536.

Initialize may be attempted only once and contains no pathname. The worker
must have an owned private runtime and creates its fixed `managed-files`
container exclusively. Its optional XRDP policy is captured only after successful
initialization and cannot be renegotiated. Results always carry zero flags;
all other command flags and unknown bits are refused. Begin-upload/mkdir carry a single UTF-8 base name of
1..255 bytes and a private parent ID; portable name rules are enforced by the
native owner. IDs are monotonically allocated native keys, never public
browser IDs or authorization. An authenticated session adapter must map
unpredictable public IDs to these private keys before dispatch.

There is at most one upload and one download lease per worker service, and one
pending file RPC in the Node adapter. Upload writes use the exact next offset;
commit requires the verified accumulated size, closes the writer and publishes
atomically. A failed commit retains the staged upload until retry/abort/cleanup.
Downloads pin the entry against writes/resize and namespace changes until close,
including writes from handles opened before the download. Reads use the exact
next offset and return at most the requested 1..65536 bytes (zero at EOF).
The existing Node write-queue budget remains binding: a 64-KiB data command
needs at least **65600 bytes** including both headers, or smaller chunks.

List takes a parent ID, exclusive native-ID cursor and page size 1..64. Its result
contains the next cursor (0 at end), entry count and a sequence of 32-byte entry
headers followed by bounded names: ID u64, parent u64, logical bytes u64, kind
u16 (0 file / 1 directory), name length u16, reserved-zero u32, UTF-8 name.
Node validates parent, strict ID order and cursor correlation before use.

File results have one dedicated output slot, never an unbounded control queue.
File command/result storage is wiped after dispatch/consumption or discard.
Graceful shutdown retires transfers, joins handles and deletes verified owned
entries. Node never substitutes recursive removal after managed cleanup refuses
or a worker result is unknown. Unknown/dead-process managed contents are retained;
managed-content orphan recovery and HTTP/RDPDR acceptance remain required.

The internal RDPDR codec/public device adapter is described in
[the file implementation guide](docs/FILES.md#rdpdr-codec-and-public-sdk-adapter-in-development).
It is not installed by the runtime yet. Its bounded request layouts do not
change CONFIGURE, HELLO, public capabilities or the private file IPC above.

## 7. Error model

Iteration 108 adds private CONFIGURE schema 7/input flag 16 and guarded Windows
worker dispatch/status for explicit raw-IPC tests. It keeps microphone HELLO,
normal Node/public creation, permission and capture unactivated.
[Private worker contract](docs/MICROPHONE_WORKER.md).

Iteration 109 adds experimental HELLO bit 15 (`pcmInput`) and private Node PCM
selection/status/one-flight sending. Public microphone permission, lease and
browser transport remain pending. [Node contract](docs/MICROPHONE_NODE.md).

Iteration 110 prepares fixed input reset kinds 42/43 and one bounded versioned
HELLO capability suffix. Missing suffix means microphoneReset=false; workers
reply unavailable and do not advertise execution yet.
[Reset contract](docs/MICROPHONE_RESET.md).

Current update — iteration 111: guarded Windows/AUDIN advertises and executes
private microphone reset through the versioned HELLO suffix. Source epoch/reset
and one-flight Node sender remain independent of output audio; public capture
permission and lease remain pending. [Owner contract](docs/MICROPHONE_RESET.md).


`certificate.response` accepts an optional boolean `remember`. It is honored
only with `accept: true`, a configured trusted-host certificate store and a
worker advertising HELLO bit 26 `certificateValidity`. Invalid requests fail
with `CERTIFICATE_TRUST_REFUSED`; store failures use fixed
`CERTIFICATE_TRUST_FAILED`. A stored fingerprint mismatch fails the session
with `RDP_CERTIFICATE_CHANGED`; wrong-name and expired certificates fail with
`RDP_CERTIFICATE_REJECTED`. No path, trust key or fingerprint is added to
server error text.

Public error structure:

```json
{
  "code": "RDP_CERTIFICATE_CHANGED",
  "message": "Remote certificate differs from trusted fingerprint",
  "retryable": false,
  "details": {
    "host": "rdp.example.internal",
    "port": 3389,
    "fingerprint": "sha256:..."
  }
}
```

Never include password, gateway password, smart-card PIN, access token, pass-the-hash material or complete command lines in `details`.

## Optional native output buffer profile

`SessionCreate.media.audioOutputBufferMs` is an additive optional `120 | 200`.
Omission/120 preserves the native 120 ms profile. 200 requires explicit PCM/Opus
output and `audioBuffer200` worker capability; unavailable peers are refused
before configure/secret. This is native handoff capacity, not end-to-end latency
or microphone/Worklet storage. [Accepted ADR-012](docs/adr/ADR-012-audio-compatibility-buffer.md).

Private settings schema 9 retains the schema-8 layout and adds flags bit 6 (64),
requiring exactly one output codec. Older schema masks, other field bounds and
the 2048-byte envelope remain unchanged. The eight-byte schema-1 HELLO suffix
adds flags bit 2 (4) for `audioBuffer200`, requiring PCM output capability.
Absent suffix/bit means unsupported. Old strict decoders can reject this new bit;
upgrade the private Node/native pair together. RWB1 audio records, browser codec
negotiation, packet credit/ACK and 20 ms frames do not change.

## Host device inventory grammar in development

This additive contract is released in 0.7.0. The heading is retained for stable
links; the source/backend checkpoints are historical.
[Public package and standalone acceptance](docs/RELEASE_0_7_0.md#public-delivery).

Stage 8 / SPECIFICATION 2.9 starts with a bounded binary inventory contract.
The current branch assigns private IPC kinds 50 (request, exactly eight bytes)
and 51 (response, 16..65536 bytes), both with nonzero correlated request IDs.
The schema-1 HELLO extension adds bit 8192, `hostDeviceInventory`, only for
Windows/Linux; omission means unsupported. Upgrade the private Node/native pair
together: older strict decoders refuse this bit. It reports inventory RPC support,
never accepted physical-device redirection. Production RDP device capabilities
and their policy/acceptance gates are unchanged.

One fresh worker handles one inventory request before any ordinary command.
Thereafter native and Node both permit only heartbeat and shutdown. A worker
that has received settings, credentials or file IO cannot enumerate devices.
The trusted-host `discoverHostDevices` SDK function creates that worker and joins
its PID/runtime on success, refusal or timeout; no HTTP discovery route is added.
The RPC deadline is at most eight seconds. Scheduled heartbeats are suspended
for this inventory-only process while an OS call is synchronous; timeout uses
the ordinary worker failure/retirement path. The existing private result slot
holds at most one report, validates it before copying and wipes it on dispatch /
discard. Device classes and the maximum are explicit per-call selectors.
All devices have the fixed origin `bridge-host` under ADR-006; the TypeScript
decoder supplies that literal and its encoder refuses other origins. Browser or
companion discovery requires a separate implementation and authority boundary.

All integers are unsigned big-endian. The eight-byte request contains schema
`u16=1`, a nonzero `u16` class mask (bits 0..4: printers, smartcards, serial,
parallel, USB), `u16` maximum devices (1..128 globally), and reserved `u16=0`.
Only requested classes may appear in the response; they must all appear once.

The response is at most 65536 bytes. Its eight-byte header contains schema
`u16=1`, class count `u16=1..5`, total device count `u16=0..128`, and reserved
`u16=0`. Class headers are eight bytes: kind `u16=1..5` in strictly increasing
order, status `u16`, device count `u16`, reserved `u16=0`. Status values are
available=0, unavailable=1, denied=2, unsupported=3, limit=4, failure=5. Only
available/limit may carry entries; limit explicitly marks an incomplete snapshot.
Backend availability is distinct from accepted RDP redirection support.

Each device has a 16-byte header: ID byte length `u16`, display-name byte length
`u16`, USB vendor `u16`, product `u16`, bus `u8`, address `u8`, and six reserved
zero bytes. The ID then name follow as strict UTF-8, each 1..255 bytes with no
C0/C1 controls, NUL or unpaired surrogates. IDs must be unique within their class.
USB numbers must be zero for other classes. Counts, truncation, total byte size,
trailing bytes and request selection are checked independently. Native decoding
uses fixed arrays and borrowed views into the admitted packet; those views must
not outlive it. Encoding admits all aggregate bounds before reserving output.

The grammar has no fields for card contents, PINs, ATRs, private keys, device
serial numbers or printer credentials/URIs. Actual backends must request only
the permitted metadata. Trusted-host discovery is not authorization to expose
devices to an API caller or to redirect them.

## Host-printer selection grammar in development

The host-printer feature branch defines a schema-1 metadata body for an already
resolved deployment selection. No RWI1 kind or HELLO capability is activated by
this codec; public 0.8.0 still does not accept printer setup. Worker lifecycle,
backend admission and actual printing remain separate gates.

All integers are big-endian. The body has a 24-byte header:

| Offset | Field | Bound |
| --- | --- | --- |
| 0 | schema `u16` | exactly 1 |
| 2 | printer count `u16` | 1..16 |
| 4 | maximum active jobs `u16` | 1..16 |
| 6 | reserved `u16` | zero |
| 8 | maximum job bytes `u64` | 1..1073741824 |
| 16 | maximum session bytes `u64` | 1..4294967296, at least maximum job bytes |

Each descriptor starts with eight bytes: alias byte length `u16`, queue byte
length `u16`, driver byte length `u16`, flags `u16` (bit 0 = default, all other
bits zero), followed by those three text fields. Aliases have 1..64 ASCII bytes
from letters/digits/underscore/hyphen/space, no leading/trailing space and no
case-insensitive duplicate. At most one descriptor is default. Queue and driver
metadata have 1..255 strict UTF-8 bytes, no C0/C1 controls, NUL, malformed scalar
or all-whitespace value. Driver backend selectors (`:`) are refused. Text is
preserved exactly, without replacement or normalization. Origin is implicitly
`bridge-host`; there is no browser/companion/backend/path selector in this body.

The maximum admitted body is 16384 bytes. Counts and individual lengths are
checked before any variable allocation/copy; truncation, reserved fields,
quota relationships and trailing data are rejected. Native decoding owns fixed
metadata arrays, so the input packet can be wiped immediately. Node encoding
validates the complete selection before allocating output. The codec validates
limits only; actual job counters, OS acceptance and cleanup are not implemented
by serialization. The 128-entry deployment allowlist is not sent to a worker;
only its at most 16 selected bindings are included.

Both implementations share [the fixed vector](tests/fixtures/host-printer-selection-v1.hex).
Malformed/boundary controls and the dedicated native fuzz target cover this
metadata grammar, independently of RDP/device integration.

## Host-printer resource snapshot grammar in development

RWI1 kind 62 (`PrinterResourceSample`) is an empty request. Kind 63
(`PrinterResourceSnapshot`) is its fixed 52-byte response. Both require a
nonzero correlation ID. These private records observe resource ownership; they
do not enable printer selection, RDPDR print jobs or public printer capability.

All integers are unsigned big-endian. The response fields are:

| Offset | Field | Bound |
| --- | --- | --- |
| 0 | backend sample sequence `u64` | zero only for an all-zero unsupported/empty reply; otherwise nonzero |
| 8 | logical active jobs `u16` | 0..16 |
| 10 | logical uncertain jobs `u16` | 0..active jobs |
| 12 | backend retained jobs `u16` | 0..16 |
| 14 | backend uncertain jobs `u16` | 0..retained jobs |
| 16 | cumulative charged job bytes `u64` | at most 4294967296 |
| 24 | helper process ID `u32` | private worker/Node IPC only |
| 28 | native sampling error `u32` | private worker/Node IPC only |
| 32 | helper working-set bytes `u64` | at most 9007199254740991 |
| 40 | cumulative helper CPU microseconds `u64` | at most 9007199254740991 |
| 48 | flags `u16` | bit 0 supported, bit 1 sample-valid, bit 2 started, bit 3 retired, bit 4 joined, bit 5 forced; all other bits zero |
| 50 | reserved `u16` | zero |

The sequence-zero reply requires every other field and flag to be zero. A valid
sample requires a supported backend and zero native error. A supported but
invalid sample must carry a nonzero native error; an unsupported backend must
carry no helper/resource fields. The sequence advances when the RDPDR
registration's dispatch owner publishes a newer backend snapshot. Node rejects
sequence regression and unsafe numeric counters. The public session event
omits helper PID and native error.

Native and TypeScript implementations share
[the 52-byte fixed vector](tests/fixtures/host-printer-resource-v1.hex) and
reject truncation, trailing bytes, unknown flags, reserved data and inconsistent
counters before exposing the snapshot. Full printer/platform acceptance remains
separate.

## Virtual printer and job downloads in development

A trusted deployment may set `sessions.browserSpool` to an object containing
`name`, `driver` and optional `maxActiveJobs`, `maxJobBytes`, `maxTotalBytes`.
The session selects a single `redirection.printers` item with `mode: "spool"`.
Omitted name and driver use the deployment binding. Explicit values must match.
A spool and a host printer cannot be selected together. Each mode has a separate
cache registry. Both require verified peer identity before device attachment.

Private HELLO extension bit 65536 requires bits 32768, 16384 and 1024. The
worker must have an initialized session file service. RWI1 kind 64
(`PrinterSpoolPrepare`) uses the same eight-byte request, nonzero correlation
and kind 59 receipt as printer cache preparation. This distinct request
selects the virtual backend before connect. No retry through a host queue
is allowed. Private setup uses one descriptor with queue marker
`browser-spool`. A queue name alone never selects this backend.

After close and successful sealing, kind 65 (`PrinterJobReady`) carries
exactly 24 big-endian bytes and request ID zero. Fields in order are schema
`u16=1`, reserved `u16=0`, consecutive sequence `u32=1..64`, nonzero private
file key `u64` and size `u64=0..1073741824`. Repeated keys, skipped sequences
and over-budget sizes fail the session. File operation 13 (`open-spool`)
uses the open-download record shape but accepts only sealed print files.
Subsequent read and close-download share the usual single transaction limit.
Neither uploads nor the drive namespace can address the private print files.

The control WebSocket event `printer.job.ready` carries only
`{ "jobId": "<32 lowercase hex digits>", "size": 4 }` in its data field.
The connected owner may recover missed events with
`GET /v1/sessions/:id/print-jobs`, which returns `{ "jobs": [...] }` in
completion order. Append `/:jobId` to download a raw driver stream as an
octet-stream attachment named `print.prn`. The response disables caching
and content sniffing. HEAD and byte ranges are unsupported. The same owner
may repeat a download until the session ends. At most 64 jobs are retained
per session. Existing file quotas can lower this limit. Enabling only the
virtual printer leaves general file endpoints and drive selection disabled.

## Windows print-helper grammar in development

`RPB1` is a separate inherited worker/helper byte pipe, not a Node/worker RWI1
kind, network route or enabled printing capability. The helper opens only
trusted, already selected bridge-host queue metadata. It receives no RDP
credentials, browser token, arbitrary backend arguments or output-file path.
All integers are big-endian. Its fixed 32-byte header is:

| Offset | Field | Admission |
| --- | --- | --- |
| 0 | magic, four bytes | `RPB1` |
| 4 | version `u16` | 1 |
| 6 | operation/direction `u16` | op 1..6, bit 15 for replies; all other bits zero |
| 8 | body length `u32` | at most 65536, additionally checked by operation |
| 12 | reserved `u32` | zero |
| 16 | serial `u64` | nonzero, strictly increasing from 1 without wrap |
| 24 | ownership token `u64` | nonzero monotonic token, never reused |

Operations are open=1, write=2, finish=3, abort=4, stop=5 and hello=6. Hello is
only an initial helper reply with zero serial/token. Stop has a zero token;
finish, abort and stop request bodies are empty. A write body has 1..65536 raw
bytes. Open has at most 327 bytes: queue length `u16`, document length `u16`,
reserved-zero `u32`, followed by those UTF-8 strings. Queue length is 1..255,
with the same strict text validation as selected printer metadata. Commas are
refused before `OpenPrinter2W`: they select extended job/port/monitor objects
in [MS-RPRN printer-name syntax](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rprn/24fcd124-035c-4988-a858-3a7d8d6f7b43).
The document is exactly `freerdp-bridge-` followed by 32 lowercase hex digits
generated by the worker. Neither string is taken from a browser print request.

Every reply has 16 bytes: outcome `u32` (0=ok, 1=failed, 2=uncertain), accepted
bytes `u32` (nonzero only for write), OS job ID `u32`, flags `u32` (bit 0 means
the helper's IO authority is retired; all other bits zero). Successful open
requires a nonzero OS job ID; failed open has zero. Hello/stop replies have
outcome ok and zero for the other fields. Worker responses must match the
outstanding operation, serial, token and known OS job ID; accepted bytes cannot
exceed that write. There is only one outstanding exchange and no replay or
restart after transport/authority failure. Unknown results retain ownership.

The helper validates header bounds before reading into its fixed 64-KiB body
buffer, owns at most 16 jobs and wipes document chunks before replying. Parser
failure/truncation/sequence errors terminate it. Stop acknowledges the process
stop request, not print cancellation: exit status 0 requires an empty ownership
table; retained jobs produce a failure exit. Kernel/process cleanup does not
turn an unconfirmed OS job into a cancelled one. The RDPDR/worker lifecycle and
packaged-runtime negotiation gates remain open.

## RDPDR printer IRPs in development

`native/printers/rdpdr_print_wire.*` is an inactive portable device-view codec.
It adds no provider registration, RWI1 kind, HELLO capability or installed
printer. The caller owns the SDK IRP and joins every callback before retiring
the view and its shared job owner. Incoming bodies are borrowed; replies have
fixed storage for at most five bytes. All printer integers are little-endian.

- CREATE has exactly 32 bytes. The six unused fields accept arbitrary values;
  `PathLength` is zero. Neither a pathname nor a queue/backend selector is
  interpreted. The reply is a four-byte public `FileId`.
- Each view has at most 16 public handle slots, scoped by its printer device.
  They are reused after CLOSE; they map to separate monotonic private job IDs.
  Failed creates and uncertain closes remain accounted by the shared job core.
- CLOSE has 32 ignored padding bytes. Successful completion requires checked
  backend finish; a failed/partial job cannot commit. Its reply has four zero
  padding bytes, including on error.
- WRITE has a 32-byte prefix and at most 1048576 bytes. Declared/actual length
  must agree before any backend call. Printer offset/padding are ignored;
  native writes use at most 65536 bytes each. The five-byte response contains
  the confirmed byte count and zero padding, with the actual result NTSTATUS.
  Partial failure stops the request and forbids truncated commit. A zero-byte
  write validates live ownership without backend IO or quota charge.
- `MinorFunction` has no printer-operation meaning. Unsupported operations
  return `STATUS_NOT_SUPPORTED`. Malformed requests retire the view and tell
  the SDK adapter to discard the IRP and fail the channel before mutation.

Closing this view performs no OS IO and does not confirm job cleanup. The
serialized lifecycle owner must stop the backend, join producers and call
`Jobs::shutdown()`; uncertainty must remain owned. Shared provider admission,
resource accounting and actual driver/platform acceptance remain separate.

The field rules follow [MS-RDPEPC CREATE](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpepc/7f28e93f-3f56-49b4-a00e-6f02bf6ac569),
[FileId lifetime](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpepc/2654f0b5-0694-4d4d-997f-1e9bf2e1caeb),
[WRITE result semantics](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpepc/2f045ef4-1e94-4141-82da-ace3f715b5ba)
and [MS-RDPEFS CLOSE padding](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpefs/3ec6627f-9e0f-4941-a828-3fc6ed63d9e7).

### Inactive printer IO dispatcher ownership

`native/printers/dispatch.*` introduces no IPC kind or public capability. It
serializes job/view IO on one background thread with no FreeRDP API calls.
The constructing owner submits borrowed bodies up to 1048608 bytes and unique
nonzero opaque tokens; exactly 16 queued/active/undrained requests may be owned.
Full/invalid/closed admission retains no token and performs no backend IO.
The SDK adapter remains responsible for stream bounds and lifetime before
admission; the dispatcher does not parse or own SDK stream objects.

Polling transfers a fixed reply/token exactly once and releases its slot.
After stop or malformed input, `discard` forbids sending it as an SDK response.
The future SDK owner must clear its pointer before invoking a callback that
may free the IRP, and must discard all remaining tokens while pools are alive.
Backend stop completes before cleanup starts; one shared backend budget covers
all jobs. Only actual native-thread join permits destroying views/backend and
SDK storage. A timeout preserves live ownership, never detaches a callback and
never confirms OS-job cancellation. Worker activation and shared-provider integration
are still unimplemented; no current worker command uses this dispatcher.

### Inactive public SDK printer adapter

`native/printers/rdpdr_device.*` adds a public pinned-SDK adapter library without
adding an IPC kind or worker capability. Shared-provider routing is described
below. Device registration is context-bound, alias-only and requires
synchronous static channels with both async flags off. Its announcement has
bounded UTF16LE alias/driver strings and PRN-digit ports, no host queue path or
cached fields. The remote printer does not choose a backend or deployment queue.

An accepted SDK IRP retains adapter-owned input under a fixed 16-ticket ledger.
Before allocation, the adapter checks stream bounds, the 16-byte response header,
reply capacity, slot and cumulative input-memory bounds. It copies the bounded
body into a standalone WinPR stream, transfers its existing count-1 reference
to the IRP and releases the original pooled references. Header/pool metadata is
fixed-size; the IO dispatcher borrows only this private body. Main completion
restores a pooled output/header before transferring to the SDK callback. Stop
discards without constructing a reply. Completed/joined private inputs are
wiped before SDK release; no live IO buffer is freed. At most 16 bodies of
1048608 bytes are retained; the current incoming SDK packet remains separately
bounded by ingress. No SDK pool or dispatch limit is increased.
Its private monotonic tickets are not pointers
or public RDP handles. Main-thread pumping removes ownership before invoking
Complete/Discard; callbacks may destroy their IRP even when reporting failure.
Duplicate still-borrowed IRPs are never discarded early. Foreign producers
cause retirement and receive no SDK callback on the foreign thread.

Shutdown joins native IO before draining owned IRPs. Final DEVICE.Free cannot
return with a live borrowed input because the SDK may immediately free its pool;
a failed final join terminates the worker closed. Trusted native join budgets
are 1000..15000 ms, default 3000 ms; they are not session JSON fields. Backend
and signal lifetimes extend through every callback and final Free acknowledgement.

Cache/config and XPS component handling remains an activation gate. The current
adapter refuses these messages and advertises no XPS support. This is not
printer protocol or installed-package acceptance; no worker command currently
instantiates the adapter. Required cache semantics remain listed in
[DEVICE_REDIRECTION.md](DEVICE_REDIRECTION.md#inactive-public-sdk-printer-adapter-unreleased).

### Inactive shared RDPDR routing

The internal shared provider can bind a drive registration, a checked-printer
registration, or both to the same context and loader scope. The legacy bind
entry remains drive-only. Immutable `DeviceTypes` on its static gate must match
the registrations or the explicit deferred-printer reservation; empty or
mismatched roles are refused. Selected
typed settings contain at most 32 filesystem and 16 printer descriptors, no
other class and no drive automount. Automatic host-printer enumeration stays
disabled; only explicit descriptors reach the checked printer registration.

For outgoing client capabilities, the gate fully parses GENERAL v2, selected
DRIVE v2 and selected PRINTER v1 before mutation. It intersects the peer IO mask
with `0x15` for printer-only operation or the existing `0x1d1d` managed-drive
mask for drive/mixed operation. Unsupported flags remain zero. Existing packet,
pending-write, byte and 64-dispatch-until-idle bounds are unchanged. Accepted
asynchronous print IRPs release pooled references as specified above, allowing
the gate to reclaim the SDK pool while their bounded private input remains live.

Unselected services, backend selectors, wrong ABIs, foreign threads and retired
entries return ABI-correct non-null denials to prevent dynamic-library fallback.
Loader detach does not release registered device wrappers; final SDK Free and
the existing joined shutdown contract still govern their lifetime. This route
introduces no IPC kind, printer activation command or public capability.

The deferred-printer entry reserves the guarded channel without a printer
registration or printer descriptors. It allows the channel to load before TLS,
then the trusted RDP owner attaches one checked cache registration after actual
server verification and scoped cache admission, before `CHANNEL_EVENT_CONNECTED`.
Attachment requires the same context/thread, an active provider chain and a
loaded, nonconnecting/nonretired gate. It configures the owned typed descriptors
once; partial failure permanently refuses channel activation. Device-service
lookups are non-null denials while attachment is pending. A missing attachment
refuses `CONNECTED` before calling the SDK's device enumeration. The gate also
rechecks descriptor classes/automount at that boundary. Foreign contexts,
foreign threads, duplicate/late attachment and preconfigured registrations are
refused without replacing the selected owner. Final SDK callbacks still require
the registration and gate to remain alive after provider detach.

This is an internal ordering primitive, not certificate verification or a new
trust authority. The production certificate/cache supervisor handshake remains
required; an SDK fixture that simulates the boundary does not prove it.

## Verified TLS peer observation (unreleased)

Hello schema-1 extension bit `16384` (`verifiedPeer`) requires `connectCore`.
Old peers omit it. Kind `57 VerifiedPeer` is a worker-to-Node observation with
request ID zero and exactly 40 payload bytes, validated before allocation:
big-endian `u16 schema=1`, `u16 certificateFlags`, `u16 port`,
`u16 reserved=0`, then 32 raw SHA256 certificate fingerprint bytes. The port is
1..65535; flags use bit 0 for untrusted chain and bit 1 for hostname mismatch,
with all other bits zero. Flags zero mean strict PKI acceptance; nonzero flags
require an exact explicit session-only certificate decision. The shared
[fixed vector](tests/fixtures/verified-peer-v1.hex) binds both codecs.

The worker emits at most one observation for its configured direct endpoint,
only from the actual pinned TLS certificate callback after verification or
approved session trust. It checks hostname, port and absence of unsupported
gateway/redirect/legacy flags; expired/not-yet-valid certificates are refused
before a prompt and never reach this record. The worker itself retains no
certificate persistence; the optional trusted-host Node store described in
[CONNECTION_CORE](docs/CONNECTION_CORE.md) owns explicit remember/remove. The
ordinary bounded control lane carries the record without changing its limits.
Node additionally requires the advertised feature, active connection phase,
matching configured port, and exact previously approved fingerprint/flags for
session trust. It rejects unapproved, malformed, duplicate, pre-connect,
post-terminal or unadvertised observations and connected state without the
required observation. Late valid observations during close cannot restore an
active identity or emit a host event. The active immutable scalar view is
cleared on RDP/lifecycle termination.

This private host observation is not forwarded by the HTTP/WS session adapter.
A decoded record from a caller or fake worker alone proves no TLS identity.
The observation alone does not derive a principal/route/auth/policy cache scope
or perform the actual cache-setup handshake. The registry below supplies the
former; production session binding remains required before activation. Tests separate
fake IPC faults from an actual native TLS handshake with an owned loopback
endpoint; that endpoint does not implement an RDP desktop or OS printing. PKI
tests provide a public temporary CA only to their owned child, preserving
strict hostname/chain checks and leaving host trust unchanged.

## Host-printer client cache (unreleased, inactive)

The cache component implements Add/Update/Delete/Rename from
[MS-RDPEPC](https://winprotocoldoc.z19.web.core.windows.net/MS-RDPEPC/%5BMS-RDPEPC%5D.pdf),
sections 2.2.2 and 3.2.5.1.3. No public printer capability is enabled. The
ordinary worker validates setup and returns unavailable without opening an OS
backend; resource, driver and platform acceptance remain required.

| Kind | Private direction | Correlation and payload limit |
|---|---|---|
| 52 `PrinterCacheEvent` | worker to Node | nonzero sequential event ID; 12..34844 bytes |
| 53 `PrinterCacheCommit` | Node to worker | same event ID; 16 bytes |
| 54 `PrinterCacheSetup` | Node to worker | nonzero RPC ID; 84..545040 bytes |
| 55 `PrinterCacheSetupResult` | worker to Node | setup RPC ID; 16 bytes |
| 56 `PrinterCacheFence` | worker to Node | final event ID, including zero; 16 bytes |
| 58 `PrinterCachePrepare` | Node to worker | nonzero RPC ID; 8 bytes |
| 59 `PrinterCachePrepareResult` | worker to Node | same RPC ID; 16 bytes |
| 60 `PrinterCacheDrain` | Node to worker | nonzero RPC ID; empty |
| 61 `PrinterCacheDrainResult` | worker to Node | same RPC ID; 16 bytes |

Prepare payload is big-endian `u16 schema=1`, `u16 reserved=0`,
`u32 setupWaitMs` in 100..10000. It arms one deferred RDPDR printer slot
before connect; after strict TLS verification the worker reports its verified
peer and waits only until this bounded deadline for setup. Drain stops the RDP
connection and asks the worker to retire SDK callbacks, outstanding cache
commits and queued events before it sends its final fence. Prepare and drain
results use the receipt layout below with status 0 for accepted and 1 for
unavailable; their revision is zero. These controls are an unreleased private
extension, advertised only by the explicit test fixture. They do not enable a
production printer backend or a browser-facing printer capability.

Header limits apply before allocation. The worker does not accept incoming
event records as printer commands. Setup has a 16-byte big-endian header:
`u16 schema=1`, `u16 flags=0`, `u32 selectionBytes`, `u32 seedBytes`,
`u32 reserved=0`, followed by the existing host-printer selection and seed.
Selection count must equal seed binding count. Physical queue/driver grants
stay private and must never enter browser events or diagnostics.

The seed header is big-endian `u16 schema=1`, `u16 queueCount`,
`u16 bindingCount`, `u16 reserved=0`, `u64 revision`. Counts are 1..16,
queue count is at least binding count, and revision is nonzero. Each entry is
`u32 logicalId`, `u16 bindingIndex`, `u16 flags`, `u16 nameBytes`,
`u16 reserved=0`, `u32 configBytes`, then UTF-8 name and opaque BLOB. IDs are
nonzero/unique; indexes select immutable setup bindings. Flag bit 0 means a
manual logical queue; other bits are zero. Each binding has exactly one base
queue. Names are nonempty, at most 255 UTF-8 bytes, without controls, NUL or
invalid scalars. Duplicate names use ASCII case folding and exact comparison
of other UTF-8 bytes. Names never authorize device access. BLOB limit is
32768 bytes and total seed limit is 528640 bytes.

Event payloads preserve the original little-endian RDP body without its
component/packet header: Add=1, Update=2, Delete=3, Rename=4. Names/drivers are
strict terminated UTF-16LE, at most 512 bytes and 255 decoded UTF-8 bytes.
Add accepts only an announced `PRN01`..`PRN16` port and its approved driver;
ignored PnP data is bounded to 1024 bytes. Declared sizes and exact consumption
are checked before copying. XPS messages remain unsupported.

All receipts are big-endian `u16 schema=1`, `u16 status`, `u32 reserved=0`,
`u64 revision`. Setup status: accepted=0 carries the seed revision;
unavailable=1/refused=2/busy=3 carry zero. Commit status: accepted=0 increments
revision exactly once; refused=1 retains it. Fence status: clean=0/failed=1,
with the final revision. Codecs validate layout; lifecycle owners also check
message-specific status, correlation and revision semantics.

Sink admission copies the bounded event and provisionally updates SDK
announcement metadata; it is not a commit acknowledgement. Node applies the
event before its commit reply. There are at most 16 pending native ACKs and a
separate 16-event output lane (557888 bytes including headers). Nothing is
silently dropped or overwritten. The complete maximum PCM fixture is now
88 records / 26649083 queued bytes, plus one in-flight writer record and
separately bounded SDK/input allocations. Control precedes cache events,
except that the final cache fence cannot overtake queued cache events.

Setup/commit payloads are loans until their complete private writes join. A
setup reply cannot release an in-flight seed. Busy input is paused and left
intact until setup completion or a commit write frees a slot. Reuse requires
retired SDK callbacks, all event ACKs, an exact clean fence, successful actual
child exit and joined private IO. Refusal, failed writes, missing/out-of-order
receipts or uncertain exit taint continuity. Explicit reset is allowed only
after all seed loans return; stale state is never silently reused.

The internal runtime cache binds one authenticated principal, one verified
server/route/trust identity and an immutable deployment policy. One lease may
run per client, with independent clients allowed concurrently. Limits are
256 records and 4 MiB committed BLOBs, one additional staging BLOB and one
bounded seed loan. The protocol owner additionally holds one bounded setup
copy; the IO adapter must account for its outer framing/write storage too.
It survives disposable workers within that runtime client,
not service restart. ADR-005 still excludes a bridge-owned profile database.
A future application preference owner must supply longer-lived persistence.

The internal supervisor registry derives the cache context from its own worker
identity map. The worker owner captures only the applied direct target, port,
IP preferences, configured username/domain/auth mode and effective security,
certificate and TLS policy; it never reads passwords/hashes or gateway/proxy
credentials into this projection. DNS case/root-dot/IDNA and ordinary IP
literals normalize; unusual host strings retain an exact tagged identity.
IP-setting presence is retained where pinned defaults are not assumed.
Validated peer fingerprint/check flags complete the scope. RDP/lifecycle
termination invalidates the worker lookup before another client lease can be
created. Caller-provided peer objects, clones and inherited views do not
authorize this lookup. The principal is the trusted application identity,
hashed without reducing its existing 256-code-unit bound.

Each registry owns one immutable policy. A client is an opaque object handle,
not a string or JSON/browser key; another registry/principal/scope cannot use
it. At most 16 clients exist across registry instances in one Node supervisor
module context, so committed BLOB capacity is at most 64 MiB there. Metadata,
staging BLOBs, per-lease seed/setup copies and carrier/write storage retain
their separate existing limits. This is not a cross-isolate process budget.
There is one active transport per client and at most one cache transport per
worker lifetime. Its slot remains reserved after abort even if the cache has
returned its seed; only joined transport exit settlement releases it. A stale
second exit cannot release the next lease. Reset/close/dispose refuse active
transports; reset retains the original verified scope and cannot rebind a
rotated certificate. No automatic eviction/reset or filesystem persistence is
introduced. Trusted owners must explicitly dispose these reservations.

Low-level `begin` still requires a trusted IO supplier to join the actual child,
reader and every borrowed write before reporting transport exit. The internal
`attach` path now obtains those functions from the exact `WorkerProcess` identity
map; callers cannot provide another worker's carrier or request sequence. Its
private lane uses the existing global decoder and serial carrier writer.
Ordinary media/control remains with the global dispatcher. Cache replies and
events never enter public event/HTTP/WS paths.

The inbox retains at most 16 events, one setup reply and one final fence:
557536 payload bytes, plus bounded packet metadata and one delivered record.
It validates kind/size/count before copying each decoder-borrowed payload and
wipes both refused input and retired queued copies. There is only one pending
pull and one borrowed cache write. One complete setup frame has a separate
545064-byte carrier reservation alongside the configured ordinary write budget;
ordinary request admission retains that budget. This applies to framed pipes
and RWS1. The single borrowed cache frame is subtracted from ordinary admission
until its actual write callback joins; otherwise a large valid setup could
prematurely refuse heartbeat/control traffic. RWS1 reserves one extra writer
record without increasing the ordinary pending-RPC limit. Setup reads and
writes have the worker RPC deadline; steady-state
event pulls have no idle print deadline and rely on ordinary worker health.

Cancellation joins the raw write callback before releasing/wiping its loans.
Retirement waits for the actual child's close event/code, successful carrier
cleanup and the cache reader/writer pump. Only exit code zero with an exact
clean fence permits continuity. Missing/failed fences, nonzero/signal exits,
extra records after a fence and uncertain IO retirement refuse reuse. Unknown
carrier retirement rejects settlement while keeping its active cache slot.
Explicit reset cannot bypass an outstanding reservation. Reentrant selection
validation rechecks the worker claim across registries before handing out IO.

Native TLS scope-only tests still deliberately start no cache IO. Separate
actual-TLS tests synthesize the seed through the low-level cache protocol,
then send a full >512 KiB setup to the ordinary native worker. They require its
actual `unavailable` reply and joined failure; a local writer rejection cannot
satisfy them. Separate synthetic child-process tests verify successful BLOB
continuity and actual exit-code handling. None proves OS printing or the
still-unimplemented native deferred setup/session-manager handshake.

Rename changes the logical queue and future announcements, never a physical
host queue. Manual queues inherit approved bindings and are never default.
Delete removes a manual record; for a base it clears configuration and keeps
the selected queue. None of these events can select a physical driver/backend.
The native owner now has a bounded `CacheOutbox`: at most 16 independently
owned event bodies, admitted before the SDK callback returns. A nonblocking
flush keeps the first body intact on writer busy/full and wipes it only after
the sender accepts its own copy. The native 16-unacknowledged-event ledger
spans this handoff and the writer; outbox and driver capacities cannot be used
to admit extra unacknowledged events. During transfer one extra bounded body
copy may exist; the driver's in-flight record remains separately accounted.

The internal `PrinterCacheTransport` pulls one record at a time and awaits the
complete commit write before reading the next. Its injected private IO owner
must bound/cancel reads, validate headers before allocation and serialize all
writes with ordinary control. A read transfers an independently owned payload;
it must not return a reusable view into the IO provider's retained input chunk.
Fragmented readers drain available bytes before waiting for more; repeatedly
waiting for a whole body while partial data is buffered can starve the IO loop.
Unrelated control returns to that dispatcher.
Abort taints continuity immediately; the IO owner still cancels and joins its
operations before disposal. Neither setup nor commit buffers are wiped while
a writer borrows them. Late consumed records after cancellation are wiped and
cannot revive the client. Calling exit settlement with live IO is refused.

The linked test fixture uses real SDK SVC announcements and separate processes
over framed pipes and Linux RWS1, with synthetic server cache events and a backend
that cannot print. It checks expected names and exact BLOBs across process restarts, maximum
16 queues, ordered bursts, foreign-driver refusal, crash and pending overflow.
The RWS1 variant uses the actual IPC-only Node addon, joins its private packet
handles before cache settlement, repeats ten lifecycles without descriptor
growth and cancels a pending pull without restoring continuity.
This is not an RDP connection or OS-printer acceptance. The supervisor registry
and worker-derived scope now have separate component/TLS evidence; production
session/cache IO binding and the remaining resource/OS/driver gates are still
required before activation.

## Host-drive redirection (development, driver-free RDPDR)

Driver-free mstsc-style flash-drive/file redirection uses the existing managed
RDPDR filesystem channel, not URBDRC and not a host driver installation. This
feature branch is extracted from `master` without the unmerged host-USB/URBDRC
implementation; schema 23 is therefore reserved/unsupported here. Untrusted
session JSON selects only a trusted deployment alias through
`redirection.drives: [{ name, source: { kind: 'host-drive' }, readOnly? }]`.
`SessionManagerOptions.hostDrives.allow` binds up to 8 unique aliases to
absolute host directories or removable-volume roots (`{ name, path, readOnly? }`,
path at most 1024 UTF-8 bytes, no control characters, no `.`/`..` components;
Windows requires a drive-letter path such as `E:\` or `E:\Folder`, Linux an
absolute path). Session policy uses `SessionConfigPolicy.hostDriveNames`.
Session JSON never carries the path, unknown aliases or duplicate aliases and
`host-path` sources are refused before worker creation. The effective read-only
flag is the OR of trusted policy and session request.

CONFIGURE **schema 24** carries the schema-20 fixed fields (including managed
drives, serial/parallel descriptors, optional proxy route, TLS security level,
server name and diagnostic logging), then a u8 gateway-present flag (optional
schema-21 gateway fields when 1), a u8 target-auth mode (**0** standard,
**1** restricted-admin password, **2** restricted-admin NT hash), a u16 USB
descriptor count that must be **0** in this host-drive-only build, and a
big-endian u16 host-drive count (**1..8**). Each host-drive descriptor is a
u16-length ASCII alias (validated as a drive name), a u16-length UTF-8 absolute
path and u8 read-only plus a zero padding byte. Host paths must be absolute
(Windows drive-letter with backslash separators or POSIX leading slash), with no
control characters and no `.`/`..` path components. Aliases, combined DOS names
across managed and host drives, and paths must be unique within the payload
(path uniqueness is case-insensitive); the combined managed plus host share
count is bounded to **32**. Malformed tails, trailing bytes and the existing
**16384-byte** CONFIGURE bound are rejected. Schemas 1..22 and their layouts are
unchanged. The descriptors travel only through private CONFIGURE after HELLO
and capability checks; Node removes no session-visible alias but never sends the
path through argv, environment, FreeRDP settings, snapshots, logs, errors or
metrics. Host drives require the explicit `hostDrives` capability advertised
by the optional fixed **HELLO extension schema 2** (`u16 schema=2`,
`u16 reserved=0`, `u32 feature mask` bit 0 `hostDrives`; requires `connectCore`
and schema-1 `managedDrives`). Schema 2 is appended after the existing schema-1
block when present; old Node readers reject the extra block and must upgrade
with the worker, while new Node refuses host drives on older workers that
advertise only `managedDrives` before CONFIGURE/SECRET with
`RDP_SETTING_NOT_IMPLEMENTED`. Direct linked-worker CONFIGURE refusals
(including inaccessible/missing host roots) use Error code **12** mapped to
`RDP_SETTING_NOT_IMPLEMENTED`. The worker opens each policy-selected host root
before acknowledging CONFIGURE using handle-relative, reparse-refusing
traversal (no symlinked/junction root), applies read-only enforcement in the
native share backend, and registers the alias with the guarded RDPDR provider.
RDPDR per-handle preserve/resume controls preserve host last-access and
last-write timestamps across read/write/resize operations. Windows restores the
saved access/write times through a separate identity-checked attribute handle
(creation and change times remain host-managed); Linux uses `futimens` for
access/modify times and cannot restore birth/change times. Host filesystems may
defer last-write timestamp visibility until the writing handle closes or
flushes. If preserve/resume timestamp capture fails, the read/write/resize
operation aborts before performing I/O; if restoration fails after a completed
transfer, the operation reports retryable I/O status with the completed byte
count instead of success (resize reports I/O failure). A failed creation-side
rollback reports `retained` so an uncertain physical residual entry is not
masked by the original failure. Reconnect and SSH jump remain unsupported with
selected host drives.
