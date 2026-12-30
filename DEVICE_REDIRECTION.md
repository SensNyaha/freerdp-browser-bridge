# Device and channel redirection design

## 1. Capability model

Every redirection capability is reported with:

```json
{
  "name": "usb",
  "supported": true,
  "origins": ["bridge-host", "companion"],
  "requires": ["libusb", "CHANNEL_URBDRC_CLIENT"],
  "policy": "disabled-by-default"
}
```

The bridge must never present `browser` as a generic physical-device origin unless it has a real browser-mediated implementation for that device class.

Linux container deployment opt-ins are described in the
[device mapping reference](docs/CONTAINER_DEVICE_MAPPINGS.md). That reference
does not enable the capability model or satisfy device integration. Public
0.8.0 rejects USB, serial, parallel, smartcard and host-printer selections.
Unreleased worker support and its remaining gates are tracked below.

Public **0.8.0** includes the bounded bridge-host inventory supplied since 0.7.0
through the private worker/SDK, all four adapters and the standalone operator
command, with matching TypeScript/C++ [binary codecs](PROTOCOL.md#host-device-inventory-grammar-in-development).
Exact public npm and installer acceptance passes separately from source tests.
Inventory has no HTTP route and does not enable physical redirection.
[Current release identities and limits](docs/RELEASE_0_8_0.md#public-delivery),
[0.7.0 delivery](docs/RELEASE_0_7_0.md#public-delivery).
Earlier source/compiler/backend checkpoints below retain their original scope.

<a id="host-inventory-in-the-development-branch"></a>

### Host inventory in 0.7.0 and later

`discoverHostDevices(workerOptions, { classes, maxDevices })` is an opt-in
trusted-host SDK operation. Classes are `printers`, `smartcards`, `serial`,
`parallel` and `usb`; the global count is 1..128. Use a dedicated private runtime
root under the service account and the matching native runtime. Published
0.6.0 lacks this RPC; the 0.7.0+ SDK refuses a 0.6.0 worker with
`DEVICE_INVENTORY_NOT_IMPLEMENTED`. Do not expose
the function as an unrestricted browser/API endpoint or log its device names.
Every returned device has `origin: 'bridge-host'`; inventory IDs are metadata,
not authorizations and not stable across reconnect/reboot.

The same function and `HostInventoryRequest` / `HostInventoryReport` types are
also exported from each adapter package since 0.7.0. For example,
trusted application startup/diagnostics can use the published Express API:

```ts
import { resolve } from 'node:path';
import { resolveNativeRuntime, discoverHostDevices } from '@freerdp-bridge/express';

const worker = await resolveNativeRuntime({
  runtimeRoot: resolve('.runtime/operator-inventory'),
});
const snapshot = await discoverHostDevices(worker, {
  classes: ['printers', 'smartcards', 'serial', 'parallel', 'usb'],
  maxDevices: 16,
});
// Consume snapshot inside the trusted application; do not log device names.
```

Use the corresponding `@freerdp-bridge/http`, `@freerdp-bridge/fastify` or
`@freerdp-bridge/nestjs` import for the other adapters. This is not available in
published 0.6.0, creates no browser-facing discovery route and does not change
the adapter's HTTP/WebSocket server or grant device redirection.

| Source | Implemented discovery | Limits and exclusions |
| --- | --- | --- |
| Windows printers | `EnumPrintersW`, level 4, local/connected queue names | 2 MiB API buffer ceiling; no print job, driver loading or printer properties/credentials. |
| Windows smart cards | System PC/SC context and `SCardListReadersW` | 16384 UTF-16 units; no card open, ATR, PIN or transaction. |
| Windows ports | `QueryDosDeviceW`, numeric COM/LPT names | 32768 UTF-16 units; names only, no port open or reconfiguration. |
| Linux serial/parallel | Numeric ttyS/ttyUSB/ttyACM/ttyAMA or ppdev entries and existing `/dev` character nodes | At most 4096 directory entries, no device open, permissions change or symlink/device probing. |
| Linux PC/SC | Pinned WinPR public `SCardListReadersA` wrapper | 16384 bytes; absent daemon/library is a reported non-ready state, no card access. |
| Linux CUPS | Pinned CUPS `cupsEnumDests`, one-second enumeration of local configured queues | Fixed `/run/cups/cups.sock`, no caller-supplied server or network discovery, no password prompt, no job submission or option/URI export. |
| Windows/Linux USB | Pinned libusb list and cached descriptors | At most 4096 library entries scanned; VID/PID/bus/address only, no device open, string/serial queries, interface claim, detach or transfer. |

Library providers are linked only in private SDK builds. Foundation builds
truthfully return `unsupported` for absent CUPS/WinPR-PCSC/libusb providers;
Windows native printer/PCSC/port queries and Linux device-node discovery remain
independent. Returned status is `available`, `unavailable`, `denied`,
`unsupported`, `limit` or `failure`; `available` may have zero devices and
`limit` explicitly marks a partial snapshot. A failed class discards its own
entries while preserving earlier class results. Invalid backend metadata fails
the class rather than becoming a truncated or replacement-character name.

The bridge owns fixed 128-device metadata storage and a response of at most
64 KiB. Library enumeration can allocate its own internal lists/caches before
the bridge sees their counts; the bridge's limits do not constitute a hard
allocator limit inside CUPS/PCSC/libusb. Discovery runs in the disposable native
process with the supervisor deadline; existing sampled CPU/RSS policies can
also be supplied in `workerOptions`. No FreeRDP/device library runs in Node.
The account/container still needs explicit device/socket permissions; discovering
a node does not prove that opening or redirecting it is allowed.

The CUPS callback and timeout/filter semantics follow the pinned public
[2.4.20 header](https://github.com/OpenPrinting/cups/blob/ef80eeaea51430a055948240eea3f28ef5354edf/cups/cups.h)
and [OpenPrinting programming manual](https://openprinting.github.io/cups/doc/cupspm.html).

### Historical source and backend checkpoints

The initial development checks pass actual Windows foundation and linked
worker calls with joined cleanup, native rejection of duplicate/ordinary IO
outside Node's guards, and a separate selected USB call. The linked host
snapshot admits four printer queues and four readers under a global limit of
eight; the selected USB call admits eight metadata records with explicit
`limit`. Names are not logged. This is inventory, not accepted printer/card/USB
redirection or a claim that any device can be opened.

MSVC foundation CTest passes 25/25 and linked CTest 42/42. A restricted offline
GCC 8.3 container passes foundation CTest 25/25 and compiles all library-provider
branches against the pinned CUPS/WinPR/libusb headers. A separate invocation
links the exact public 0.6.0 Linux runtime libraries: CUPS/PCSC/parallel report
unavailable and serial/USB return available-empty with no mapped host devices
or daemons. This is compiler/library invocation evidence, not Astra/RED OS or
populated CUPS/PCSC/device acceptance. The source audit is
`build/current-validation/device-inventory-platform-checkpoint.json`.
The initial GCC 12 source CI refuses a test's copied structured binding under
`-Werror=range-loop-construct`; the loop now borrows the pair. Its failure log
is retained. Corrected hosted gates, populated/emulated Linux backend tests and
exact installed-consumer acceptance remain open. The standalone operator CLI
is implemented and source-tested with the real SDK/native worker under a
controlled runtime resolver; it has not yet passed an installed-distribution
test. [CLI syntax and scope](docs/STANDALONE.md).

The first corrected-source sanitizer job `41042085443` passes native CTest and
then fails the inventory Node test's unconditional seqpacket start: that profile
does not build the Node IPC addon. It now explicitly selects framed-only inventory
integration with `BRIDGE_INVENTORY_FRAMED_ONLY=1`. The skipped seqpacket case
states this reason; it is not inferred from absent/broken files. Ordinary Linux
foundation and bundled jobs retain mandatory framed and seqpacket tests. This
does not establish ASan-instrumented Node-addon or seqpacket composition acceptance.

The latest hosted source checkpoint `4f163229` passes GCC 8.3, Windows/MSVC,
default Linux GCC and the declared sanitizer profile. Its GCC 12 Node suite
exposes a pre-existing HTTP final-body/native-close race; the fix holds the final
chunk until close completes and adds an actual-native regression with delayed
close, including an empty file. The bundled Linux build at `ad38cb18` compiles
and runs native checks but fails a pure coordinator test because its interpreter
selector chooses Python 2. The selector now verifies Python 3.7 or newer before
running those controls. Both original job logs and SHA256 are retained in the
local validation record; corrected hosted acceptance remains pending.

The isolated [daemon fixture](tests/fixtures/device-inventory-lab/README.md)
passes two fresh, networkless, unprivileged Debian containers. It invokes the
actual inventory providers using the pinned private library closure from public
0.6.0, admits one owned local CUPS queue and two virtual PC/SC readers, repeats
the snapshot and observes unavailable states before and after both daemons exit
normally. It sends no print job/card operation and maps no host devices. This
accepts that named metadata component profile, not Astra/RED OS, packaged worker
composition or physical redirection. These broader gates remain open.

The subsequently authorized exact 16-file/55,235,825-byte component payload
passes twice on actual Astra 1.7.5 and RED OS 7.3 as UID 1000, using strict saved
SSH host keys. Astra admits one existing CUPS queue and fifteen serial nodes;
RED OS admits sixteen serial nodes. The global sixteen-record ceiling produces
explicit `limit` states for later nonempty classes; these are incomplete
snapshots, not empty/full USB inventory acceptance. Both runs use the pinned
public Linux library closure and unchanged GCC 8.3 probe, perform no RDP/device
open and remove only their new private test directories. This accepts the named
native component/platform profile; installed npm/standalone composition remains
separate. The first controller failure was before upload: Paramiko has no
`statvfs` method. Its retained refusal is followed by a bounded read-only SSH
capacity query and the successful repeats, without changes to target services.

### Installed-consumer and compiler checkpoint

Bundled workflow `41072347727` at public `704b5f75` passes both complete
Windows/MSVC and Linux/GCC 8.3 builds, native checks and full Node checks.
Four fresh npm projects per OS import inventory through the actual HTTP,
Express, Fastify and NestJS packages, compile strict TypeScript and execute
native metadata RPCs with automatic packaged-runtime selection. Windows
passes four framed profiles; Linux passes eight framed/RWS1 profiles. These
are unpublished development archives retaining the 0.6.0 manifest number,
not a claim that the published 0.6.0 packages include inventory. No RDP or
device-open operation is used. Source CLI staging also passes automatic runtime
resolution. Subsequent exact 0.7.0 prepublication checks pass eight npm
consumers, portable and installed CLI on Windows/Ubuntu, and actual installed
0.6.0 upgrades with service-account inventory on Astra/RED OS. Actual RED OS /
GCC 11.4.1 passes linked CTest 43/43 with all 450 source files verified; it reuses
the GCC 8.3-built SDK and makes no dependency-rebuild, Node-addon or RDP claim.
All owned remote test inputs are removed. Public delivery remains separate.
[Exact versioned evidence](docs/RELEASE_0_7_0.md).

The previously failing Windows binary-cache source-companion step now passes:
the explicit build phase downloads the pinned public archive, checks its
SHA512 and prepares the corresponding source before offline packaging. A
separate cold-cache invocation and network-free warm-cache repeat pass without
relaxing the source-companion verifier.

Public `41cf7a90` adds an explicit Ubuntu GCC 11 foundation profile. Its native
CTest passes 25/25, full Node checks pass 1220 with 239 explicit skips, and
the two native disk-full HTTP transports pass. GCC 8.3, GCC 12, default GCC
and the declared sanitizer profile also pass. Ubuntu GCC 11 is compiler
evidence; actual Astra/RED OS component results above remain separate. In that
run, Windows foundation exceeds the unchanged 25-second limit in one Edge
image-view test (zero assertion failures, one cancelled test). The identical
test passes in the bundled Windows suite in 1.95 seconds and in a focused
local run in 1.36 seconds. The original log is retained; one unchanged full
Windows retry is pending. Neither the timeout nor the assertions were relaxed.
This checkpoint preceded the successful repeat and source acceptance below.

### Inventory source feature acceptance

The unchanged Windows retry in run `41074685900`, job `124162197245`, passes
foundation CTest, actual LocalService isolation and full Node checks:
1279 pass, 156 explicit skips, zero failures/cancellations. The image-view
test passes in 2.02 seconds without changing its 25-second limit. Both the
initial timeout and successful repeat are retained. All five foundation jobs
in the current attempt, exact GCC 8.3 run `41074686149`, and both bundled
jobs in `41072347727` are successful. Public `41cf7a90` / private `613ecfa`
identify the tested executable source; the subsequent `f873542` and `2eeb974`
changes contain documentation and one comment only.

Together with the named backend/emulator, actual Astra/RED OS metadata,
Windows metadata, strict codec/lifecycle and installed npm-consumer checks
above, this accepts the Stage 8 capability-inventory source feature for merge.
Local `build/current-validation/device-inventory-source-acceptance.json` binds
the source files, retained logs and terminal job results. It does not accept
physical redirection, final versioned npm/standalone bytes or publication.
Those delivery checks proceeded separately in `release/0.7.0`; at that
checkpoint public stable remained 0.6.0 until exact delivery was verified.

## 2. Drives / `thinclient_drives`

### Bridge-host/session drive

FreeRDP RDPDR exposes a directory as a drive to the remote session. Product configuration uses logical descriptors, not raw FreeRDP command strings.

`thinclient_drives` is defined here as a convenience collection of managed session shares. Each maps to a subdirectory under the session sandbox. This satisfies the intended thin-client use case without exposing arbitrary bridge host paths.

Security controls:

- canonicalize every path;
- reject `..`, symlink escapes and mount escapes;
- optional read-only wrapper;
- quotas per session;
- upload temporary name + atomic rename;
- malware scanning hook optional, not built into core.

### Policy-gated host drive / flash volume (driver-free RDPDR)

For mstsc-style flash-drive redirection without installing a host USB driver,
the trusted deployment can bind up to 8 aliases to existing host directories or
removable-volume roots through `SessionManagerOptions.hostDrives.allow`
(`{ name, path, readOnly? }`). Session JSON selects only
`redirection.drives: [{ name, source: { kind: 'host-drive' }, readOnly? }]`;
host paths and session `host-path` sources are refused. The native backend
opens the selected root directly and performs bounded handle-relative
traversal/reparse refusal, CRUD, listing, rename, metadata and volume queries
while enforcing read-only policy. Paths travel only through private CONFIGURE
schema 24 and never enter FreeRDP settings, argv, environment, snapshots, logs,
errors or metrics. The existing guarded RDPDR provider exposes the alias as a
redirected drive; no URBDRC device or WinUSB driver is involved. Windows drive
roots such as `E:\`, Windows folders and Linux absolute roots are accepted;
symlink/junction roots are refused. The live Windows Server 2022 profile in
[Iteration 550](docs/ITERATION_550.md) verifies remote CRUD, host visibility,
read-only denial, missing-path refusal and cleanup through RDPDR schema 24.
[Iteration 551](docs/ITERATION_551.md) verifies the same path on an actual
physical removable NTFS flash volume root on Windows, and
[Iteration 552](docs/ITERATION_552.md) verifies the GCC 8.3 linked worker build
plus live Astra Linux 1.7.5 framed-pipe host-drive CRUD/read-only behavior over
RDPDR. [Iteration 553](docs/ITERATION_553.md) verifies physical flash removal
and same-port reinsertion during an active session: transient volume errors no
longer terminate RDPDR or drop the RDP connection, and only the identical
volume/root identity is safely reopened and resumes in-session access.
Audit hardening in Iteration 554 adds HELLO extension schema 2 `hostDrives`
capability gating (so older schema-22 workers are refused before CONFIGURE),
path/alias validation parity, bounded directory continuation and cache pruning,
identity-aware record replacement, rollback on failed creation, non-terminal
metadata error mapping, handle-based volume queries, preserve-time handling and
the corresponding native/wire/unit regression coverage. Iteration 555 closes
the remaining edge hardening: 64-bit wire test accumulation (no shift UB),
two-phase directory cache refresh reclaiming stale entries before allocating
new ones at the record limit, retained-state reporting on failed creation
rollback, and explicit I/O failure when timestamp restoration fails.

## 3. Clipboard

Implement CLIPRDR format negotiation. Start with Unicode text, then HTML/image. For file clipboard, bridge clipboard offers must resolve to files inside the session sandbox; remote file requests are streamed from there.

Set maximum clipboard payload sizes. Large file transfer should use redirected drive instead of loading files into one clipboard blob.

## 4. Printers

### Mode A: bridge-host printer

Enumerate CUPS printers allowed by deployment policy and pass selected device/driver to FreeRDP printer redirection.

Unreleased work in `feature/host-printer-redirection` starts with a trusted
allowlist resolver and bounded session selection. The deployment binds up to
128 public aliases to private queue/driver metadata; a request selects at most
16 aliases and one default, never a queue or backend. Policy snapshots are
immutable. Limits cover 1..16 active jobs, at most 1 GiB per job and 4 GiB per
session; defaults are 16 jobs / 64 MiB / 256 MiB. Names and driver metadata are
validated before selection. Queue/driver text is at most 255 UTF-8 bytes;
driver backend selectors are refused. This is policy-only groundwork and opens
no printer. Native admission, actual checked print IO, shared RDPDR integration,
error/cleanup bounds and Windows generic-driver acceptance remain required.
Matching TypeScript/native selection codecs now preserve bounded owned metadata
and 64-bit quota fields with a shared fixed vector. This is an inactive body
grammar, not a worker/channel capability. [Development grammar](PROTOCOL.md#host-printer-selection-grammar-in-development).

Policy foundation `5ac5361` and selection codec `caa80b3` pass 21 focused
TypeScript tests on Windows/Linux and 116 native assertions / 6 cases on
MSVC and GCC 8.3. Windows CTest passes 25 foundation and 42 linked tests;
Clang 19 ASan/UBSan/libFuzzer completes 182215 runs. The unchanged full Windows
workspace repeat passes 1369 tests with 84 skips. Its first run records one
Fastify directory-deletion refusal, retained alongside the passing isolated
5-adapter repeat; [Windows completion limits](docs/FILES.md#windows-namespace-deletion)
remain a separate observation. These checks accept metadata/policy groundwork;
the printer IO and RDPDR gates below remain open.

The pinned CUPS printer backend reports `CHANNEL_RC_OK` even after a failed
`cupsWriteRequestData`, and its close callback has no return value. Merely
loading that backend cannot establish truthful write/commit acceptance. The
implementation must check actual backend results and retain bounded lifecycle
ownership. At this CUPS transport checkpoint, RDPDR admission accepted only
managed drives; the subsequent checked provider work is recorded below. Printer
support must preserve its preallocation, synchronous dispatch and terminal-release
guards. Public 0.8.0 still advertises no physical printer redirection.

The native job core in `native/printers/jobs.*` now supplies a fixed 16-slot
ownership table. It reserves a slot before backend open, binds each opaque
monotonic job ID to its selected printer and refuses ID wrap. Individual writes
are at most 65536 bytes. Job and session byte limits charge the full admitted
write attempt before backend IO; session charges are cumulative until session
disposal, including partial/failed/uncertain attempts, and finish/abort gives no
byte refund. Quota failure prevents committing the resulting truncated job.
The core stores no document data and rejects reentrant mutation.

Only confirmed backend finish/abort releases a live slot. Partial writes never
become successful completion; unknown results retain ownership, and impossible
tokens/counts retire new admission. Shutdown attempts abort once per remaining
job. Retirement refuses writes to existing jobs as well; their finish path
aborts instead of committing. Shutdown reports retained ownership explicitly.
Backend implementations must
outlive the core and bound their OS calls; the worker/provider shutdown path
must join their lifetime. Native fake-backend unit/property tests are distinct
from actual CUPS/Winspool, RDPDR and Windows generic-driver acceptance. Those OS
adapters and channel integration are still required before enabling printing.

Job-core commit `d00ba87` passes 173 assertions / 16 fake-backend cases on
MSVC, GCC 8.3 and Clang 19 ASan/UBSan. Windows CTest passes 26/26 foundation
and 43/43 linked tests; its full workspace check passes 1369 / 84 skips.
The dedicated lifecycle fuzzer completes 244976 runs with ASan/UBSan. A
before/after control proves that retirement now prevents further writes and
commits for already open jobs as well as new job creation.

The pinned CUPS `cupsSendRequest` implementation also contains automatic POST
retry/reconnect paths with a fixed 30000 ms reconnect budget. Setting only
`httpSetTimeout` does not establish a bounded end-to-end operation. The checked
OS adapter must enforce its complete IO deadline and preserve uncertainty
without replaying a possibly delivered create/write/commit request. This
transport and OS ownership work remained open at that checkpoint.

#### Checked Linux CUPS transport (unreleased)

Implementation checkpoint: `0a9c806244aed0f06819b8dab2219c8bbb53b82a`.

`native/printers/cups.*` implements a separate local scheduler adapter for the
owned job core. It uses bounded HTTP/IPP over a trusted Unix socket, rather than
the high-level client's automatic retry path. The production default is
`/run/cups/cups.sock`, peer UID 0 and a 2000 ms operation budget; trusted host
configuration may select a different local socket/UID and 10..10000 ms budget.
These are native construction options, not session JSON, browser parameters or
publicly activated runtime options. No authentication prompt, redirect, remote
endpoint, automatic reconnect or mutation replay is implemented.

Each operation shares one monotonic deadline across all of its IO. The adapter
has 16 fixed ownership slots, 4096-byte request/header buffers and a 16384-byte
IPP response ceiling, with bounds checked before parsing/copying. Document
chunks are at most 65536 bytes and are not accumulated in a document buffer.
All connections check `SO_PEERCRED`; existing jobs also require the same daemon
PID/start time. Job identity checks bind the returned ID, random owned name,
UUID and queue before cancellation. A cancellation acknowledgement alone does
not release ownership: a subsequent query must confirm terminal state or absence.
Unknown create/commit/cancel results retain bounded ownership without replay.
Successful finish confirms spool acceptance, not physical output.
The service account needs socket access and permission to read the scheduler's
`/proc/<pid>/stat` identity; failure refuses a new job before mutation.

The serialized owner must call `CupsBackend::request_stop()` before
`Jobs::shutdown()`. Stop interrupts normal IO and starts one shared cleanup
budget across all outstanding jobs; repeated stop calls cannot extend it.
Destruction closes local transports and cannot establish successful OS cleanup.

#### Linux linked worker cache-setup checkpoint (unreleased)

The checked adapter is now linked into the Linux worker on the private printer
cache-control path. `Connection` constructs it only after the trusted Node
supervisor requests cache setup for the worker's strictly verified TLS peer,
and keeps its ownership alongside the RDPDR registration. The `printerCacheControl`
worker field is an internal control capability; it does not advertise physical
printer support.

On `feature/host-printer-cache`, the GCC 8.3 / FreeRDP 3.32.1 linked worker
passes a one-case session integration using the strict loopback TLS fixture.
The test observes the cache receipt after peer verification, then confirms
normal refusal and cleanup when the peer has no RDP desktop. It sends no
RDPDR print request, opens no CUPS socket and submits no job. This is worker
handoff evidence only; it does not accept CUPS spooling, actual Astra/RED OS
printing, Winspool spooling, shared RDPDR job admission/resource accounting or
Windows generic-driver compatibility. Those gates remain required before
advertising host-printer redirection. Product manifests remain at 0.8.0 while
this feature stays experimental/private, unreleased and outside accepted 0.8.0
claims.

The IPP codec passes 113 assertions / 5 cases on MSVC, GCC 8.3 and Clang 19
ASan/UBSan. Windows CTest passes 27/27 foundation and 44/44 linked tests. The
wire fuzzer completes 1043771 ASan/UBSan runs. The
[25 synthetic scheduler profiles](tests/integration/cups-print-backend.test.mjs)
exercise the actual native transport, framing failures, denied peers,
backpressure, shared shutdown budget, foreign/moved jobs and uncertain outcomes
on GCC 8.3 and Clang 19 ASan/UBSan. A failing control before the cancellation
fix proves that an acknowledgement alone previously released ownership early.
These profiles emulate a scheduler; they do not constitute OS scheduler tests.

The separate [real scheduler test](tests/integration/cups-scheduler.test.mjs)
passes with CUPS 2.4.10/Clang 19 and Ubuntu 24.04 CUPS 2.4.7/GCC 12, using
actual CMake-built ASan/UBSan fixtures. It confirms
cancelled-job cleanup, then captures exactly 65536 owned pattern bytes with
SHA256 `f8a38b49873588eea0fa55c178b2ad20a05eb7f3eccf55623323405fdec79fe9`.
Only a new private Unix socket, queue and file-capture backend are used; no
physical printer, network connection, RDP session or installed service is used.
The daemon exits normally and successful tests remove their private directories.
Earlier fixture failures from an absent `cups-exec` helper and a backend placed
on a `noexec` tmpfs are retained. The corrected fixture supplies the official
helper and puts its executable in the build directory, preserving `/tmp`'s
`noexec` setting.

Run this opt-in integration after building Linux native tests:

```sh
BRIDGE_TEST_BINARY_DIR=build/foundation BRIDGE_ACTUAL_CUPSD_TEST=1 \
  node --test tests/integration/cups-scheduler.test.mjs
```

Run as an unprivileged user with CUPS tools available. Trusted test-only
`BRIDGE_CUPSD_EXECUTABLE`, `BRIDGE_CUPS_EXEC_HELPER` and `BRIDGE_CUPS_DATA_DIR`
may identify privately extracted distribution tools. The sanitizer workflow
prepares these without installing a CUPS service and runs the opt-in test;
the same private-tool preparation and test pass locally on Ubuntu 24.04.
That new hosted step has not yet been accepted on GitHub. The capture fixture
also compiles under GCC 8.3. The unchanged complete Windows workspace check
passes 1369 tests / 110 explicit skips, zero failures/cancellations, with all
1494 source files verified before and after execution. The local evidence index
is `build/current-validation/cups-checked-backend-evidence.json`. Local
daemon/compiler results do not substitute for remaining platform/channel acceptance.

#### Checked Windows Winspool transport (unreleased)

The checked component is recorded in `8667e37`; feature/merge acceptance remains
open as described below.

`native/printers/winspool.*` supervises one private helper for blocking Windows
printing APIs. `winspool_api.*` implements checked `OpenPrinter2W`/RAW document,
page, write, commit, cancellation and close calls. These calls run only in the
helper, with 16 fixed ownership slots and independent hard 1-GiB/job /
4-GiB/cumulative limits. The helper contains no FreeRDP instance.

On `feature/host-printer-cache`, the Windows Release worker links this backend
and constructs it only after strict peer verification and the private cache
setup request. Its helper path is fixed to the `rdp-print-broker.exe` sibling
of the worker; no session or peer value selects an executable. CMake install
places both binaries in the same `bin` directory. This source-install result
does not modify the published packages or accept packaged printer support.
The private `printerCacheControl` flag does not advertise physical printing.
The worker binds this backend to the shared RDPDR registration, but no
connected-server print IRP or actual Windows spool job has passed; public
printer selection and the end-to-end job path remain unaccepted.

`WinspoolOptions` is trusted native construction data, never session JSON. Its
local executable path is explicit, IO budget is 10..10000 ms (default 2000),
and startup budget is 1000..10000 ms (default 5000). A serialized owner performs
calls; only `request_stop()` may run on another thread. Stop starts one shared
budget for `Jobs::shutdown()` and `WinspoolBackend::close()`. Kernel IO
cancellation has a fixed 250-ms completion grace; forced child join has a fixed
500-ms grace. An outstanding callback/OVERLAPPED is never released while live:
failure to join fails the worker closed with exit 205. A timed-out launcher
also fails the worker closed; atomic Job Object assignment covers the suspended
child even before its handles reach the owner.

The helper's Job Object limits it to one process, 64 MiB of committed process
memory and a 20% CPU rate, with kill-on-close. The helper verifies these limits
before accepting requests. Only its private duplex pipe and NUL stderr handles
are inherited. The local pipe denies remote clients and grants the current
principal/LocalSystem; its random name and queue/document metadata never appear
in argv/env. The environment contains only Windows directory settings.
[Internal bounded RPB1 contract](PROTOCOL.md#windows-print-helper-grammar-in-development).
This is process/resource isolation under the existing service identity, not a
claim of a separate device-permission sandbox.

The adapter refuses non-spooling queues and checks that returned metadata
belongs to the selected queue. Winspool metadata buffers have a 2-MiB ceiling;
returned string pointers/lengths must remain within those buffers. Partial or
failed writes cannot commit. End-page, end-document and close results are
checked; an ambiguous close poisons the handle instead of calling it again.
An unreported `StartDocPrinter` job ID is conservatively retained as unknown OS
ownership even when its known handle closes successfully. It cannot authorize
a blind cancellation, a second close or another create attempt under that token.
[StartDocPrinter](https://learn.microsoft.com/en-us/windows/win32/printdocs/startdocprinter)
documents zero on failure; the adapter's conservative rule also accounts for
[RPC execution uncertainty](https://learn.microsoft.com/en-us/windows/win32/rpc/dealing-with-loss-of-connectivity).
Cancellation checks the owned document marker/job ID before `AbortPrinter`
and confirms absence/terminal state afterwards. An acknowledgement alone does
not release ownership; cancellation is not replayed. The RAW path requires
printer-ready data and does not implement XPS printing or document conversion.
The API constraints follow [Microsoft WritePrinter](https://learn.microsoft.com/en-us/windows/win32/printdocs/writeprinter),
[AbortPrinter](https://learn.microsoft.com/en-us/windows/win32/printdocs/abortprinter)
and [MS-RPRN GetJob](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rprn/f7090127-287b-4aa7-ba8b-2b6b7247dfc6).

The portable ownership/codec controls pass 417 assertions / 15 cases on MSVC,
GCC 8.3 and Clang 19 ASan/UBSan, plus 858399 wire fuzz runs. The
[30 actual Windows pipe/process tests](tests/integration/winspool-backend.test.mjs)
pass with a synthetic print API: checked/partial IO, correlated identity,
retirement, shared cleanup deadlines, memory/child limits, stopped/hung/crashed
helpers and abrupt parent death. A compile-only stalled-launch control proves
exit 205 and the death of its still-suspended, unadopted child. An observer holds
the exact process handle before parent death, avoiding PID-reuse-only evidence.
The unreported-start regression fails against the original core and passes
37 assertions against the corrected candidate; the integrated controls include
both successful and ambiguous handle close and reuse of a successfully closed
native handle while the unknown job remains reserved.
The actual Winspool API passes a fresh nonexistent-local-queue refusal without
a print job. This does not accept actual Windows spooling, a physical printer,
RDPDR, generic Windows-driver compatibility or packaged consumers.

The original MSVC Unicode-type/stack-buffer failures and first process-test
failures are retained. The latter correct misplaced test assertions and the
invalid assumption that pipe EOF already means process termination; required
joining is preserved. Corrected narrow profiles and full MSVC native CTest pass:
28/28 foundation and 45/45 linked. Two preceding complete workspace runs each
finish with 1396 passes, 110 explicit skips and two failures. Their file-cleanup
and local browser-navigation failures are retained in
[the Windows filesystem investigation](docs/FILES.md#windows-namespace-deletion).
At that checkpoint the corrected component passed its focused native/process
gates while complete workspace acceptance remained open. The later workspace
result below still does not authorize a shared-branch printer-feature merge.

The checked Winspool backend now exposes an owner-thread snapshot with the
live helper's working set and cumulative CPU, post-exit cumulative CPU from its
Job Object, an explicit sampling error, and a count of retained jobs with
uncertain OS outcomes. The focused process suite passes 30/30, linked CTest
passes 49/49, and full `pnpm check` passes 1339 / 268 explicit skips / zero
failures. [Iteration 459](docs/ITERATION_459.md) records the source commit and
the stale local runtime-manifest correction needed for the full rerun.

Before activation, session supervision still needs aggregate helper CPU/RSS
accounting and policy/diagnostic publication for uncertain jobs. Killing or
joining a helper proves process cleanup, never cancellation of an unknown
spooler job. Successful actual Winspool spooling, connected shared RDPDR job
execution, sensitive-device audit and generic-driver/platform acceptance remain
open.

The linked Windows worker now passes a strict loopback-TLS session integration
through both the build tree and a CMake-installed worker/broker pair (1/1 each).
It accepts the private cache seed only after verified peer identity, then
refuses the desktop-less test server and joins cleanup. It sends no printer
IRP because the test server has no RDP desktop, and submits no Windows spool
job. The current MSVC Release build completes 232 Ninja tasks, native CTest
passes 49/49, and the full Windows workspace check passes 1339 tests with 268
skips and zero failures. Exact source hashes and
logs are recorded in the ignored local evidence file
`build/current-validation/printer-cache-winspool-worker-evidence.json`.
The focused Windows Winspool process suite also passes all 30 cases on this
build. It covers the private helper pipe, fake backend failures/uncertain jobs,
resource limits, joined shutdown, parent death, and a real Winspool refusal for
a nonexistent queue without submitting a job. It still does not exercise a
connected RDP printer IRP or successful OS spool job.
These results do not close actual-printing, device, Astra/RED OS printing,
helper-resource or generic-driver gates.

#### RDPDR printer request codec (unreleased)

`rdpdr_print_wire.*` now implements a bounded, inactive CREATE/WRITE/CLOSE
device view over the shared checked job core. It borrows at most a 1-MiB write,
uses 64-KiB backend chunks and fixed four/five-byte replies, ignores the
protocol's unused fields and never interprets remote queue/path selectors.
Public device-local file IDs reuse 16 slots; private job IDs remain separate.
Confirmed partial byte counts and quota failures cannot commit truncated output.
Zero-byte writes validate live ownership without backend IO. Closing the view
does not perform OS cleanup; the joined lifecycle owner remains responsible.
[IRP grammar and lifecycle](PROTOCOL.md#rdpdr-printer-irps-in-development).

The codec passes **260 assertions / 9 cases**, and the revised job core passes
**179 / 16**, on MSVC, GCC 8.3 and Clang 19 ASan/UBSan. The original zero-write
regression fails before the no-op admission correction. Actual CMake library
and fuzzer builds pass; sanitizer fuzzing completes **80758 wire** and **137142
job-core** runs. Windows CTest passes **29/29 foundation and 46/46 linked**.
The complete current Windows `pnpm check` passes **1399 tests / 110 explicit
skips, zero failures/cancellations**, with all 1519 source inputs unchanged
before and after execution. All cleanup, Winspool and MSI downloader controls
pass in this run; preceding failures remain recorded rather than erased.
`build/current-validation/printer-rdpdr-wire-evidence.json` binds the frozen
source snapshot, logs and compiler/sanitizer results. Subsequent documentation
updates record this result; no executable source changes follow the check.
At this wire-codec checkpoint, these synthetic-backend/codec controls registered
no SDK DEVICE and enabled no live RDP channel or printer. SDK registration and
shared capability/provider admission remained open then; the later linked Linux
worker cache-setup checkpoint above records the private setup path. Actual
resource, OS and platform printing gates remain open.

#### Bounded print IO dispatch (unreleased)

`native/printers/dispatch.*` adds one serialized IO thread without a FreeRDP
instance. The current RDPDR configuration is synchronous, so checked spooler
IO must not run inside its main-thread callback. The dispatcher has exactly
16 slots, including active work and replies not yet drained. Each retains a
bounded borrowed request and opaque owner token; it copies no document body.
Duplicate tokens, foreign producers, invalid printer indices and oversized
bodies are refused before backend IO. All job/view mutation runs on the IO
thread; only scalar snapshots and fixed replies cross to the owner.

Stop refuses new admission and waits for the mandatory backend stop signal
to return before beginning shared-budget cleanup. Queued operations never
reach the OS after stop. Replies drained after stop are marked discard-only.
Native thread termination, not a done flag, establishes join: Windows waits
on the actual thread handle; Linux uses monotonic bounded `pthread_tryjoin_np`
polling for the GCC 8.3/glibc 2.28 baseline. A failed join retains ownership;
live threads or undrained tokens at destruction fail the worker closed. The
SDK owner still must discard transferred IRPs and outlive every callback.

The dispatcher passes **284 assertions / 9 synthetic-backend cases** on MSVC;
combined job/view/dispatch controls pass **723 / 34** on GCC 8.3 and Clang 19
ASan/UBSan. A retained failing control proves cleanup previously began before
the stop callback established its budget. These are local compiler/lifecycle
results, not actual Astra/RED OS or RDP/printer acceptance. Full Windows native
CTest passes **30/30 foundation and 47/47 linked**; full workspace acceptance
for this component has not passed: the complete Windows run records **1398
passes / 110 explicit skips / one failure**, with all 1522 source inputs
unchanged. The failure is the existing Opus browser test's three-second button
click timeout after successful tone decoding. Its unchanged focused repeat
passes; that does not waive the full-run failure. The earlier interrupted run
has no terminal test result and is retained separately. Evidence is bound in
`build/current-validation/printer-dispatch-evidence.json`. It registers no SDK device,
activates no capability and does not yet close the shared-provider/resource
or actual-spooling gates above.

SDK review also identifies printer-cache processing as a required activation
gate. The protocol requires [updated configuration to be retained and reused](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpepc/0a5bd690-c2ef-4f16-be37-8cb1ed659799)
and [rename processing](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-rdpepc/bd33b0cd-5470-4218-ac9c-e601206e2e46).
Simply ignoring these messages cannot establish printer protocol acceptance.
Cache lifetime/storage must respect the no-profile-database requirement;
remote metadata must not add deployment bindings, select another backend or
rename a shared host OS queue. This remains open alongside SDK integration.

#### Inactive public SDK printer adapter (unreleased)

`native/printers/rdpdr_device.*` binds the checked dispatcher to public pinned
`DEVICE`/`IRP` types. Its bounded announcement contains a PRN-digit port, the
selected public alias and Unicode driver name; private host queue names are
not advertised. Context, synchronous-channel flags, identity, input length,
output header and callback checks precede admission. A fixed 16-entry ledger
keeps monotonic private tickets separate from SDK pointers and RDP file IDs.
Duplicate borrowed pointers are not discarded while IO still owns their input.

Only the main owner pumps SDK completions. Ownership is cleared before invoking
a callback that may free the IRP, including before throwing or returning error.
Final `DEVICE.Free` first stops and joins the IO thread, then discards remaining
IRPs before freeing device data; an unsafe final join fails the worker closed.
Wrapper storage survives SDK registration exceptions until explicit final Free.

The adapter passes **295 assertions / 12 cases** on MSVC. Combined
job/view/dispatch/SDK controls pass **1018 / 46** on GCC 8.3 and Clang 19
ASan/UBSan; actual CMake library builds pass. Windows native CTest passes
**30/30 foundation and 48/48 linked**; the final warning-compatible source also
passes the focused MSVC SDK suite. These are native public-ABI/lifecycle tests
with a fake registrar and print backend. Actual RDP/server and printer/platform
acceptance remain open. Linux compiler fixtures use the existing split-SDK
CTest library paths and an isolated profile directory; they do not qualify an
installed runtime package.

The current complete Windows `pnpm check` passes **1399 tests / 110 explicit
skips, zero failures/cancellations**, with all 1525 source inputs unchanged
before/after execution. The earlier dispatcher checkpoint's Opus click timeout
and interrupted run remain recorded; the unchanged Opus test passes in this
current full run. `build/current-validation/printer-sdk-evidence.json` binds
the source snapshot and retained compiler/native/workspace logs.

Original compiler, loader, missing-profile and missing-build-input failures are
retained. The corrected fixture supplies the actual cached feature report and
pinned source license without weakening their CMake guards. At this SDK-adapter
checkpoint, worker and shared-provider paths did not yet instantiate this
adapter. It explicitly refused unimplemented printer-cache/XPS component
messages rather than acknowledging them. The later linked Linux worker
cache-setup checkpoint above advances cache setup but does not accept a print
job. Helper accounting, unknown OS-job handling and real generic-driver printing
remain activation gates; this adapter alone does not make printer redirection
available.

Shared-pool integration has an additional verified constraint: the existing
static gate trims only when no SDK stream is used and refuses more than 64
incoming dispatches without that idle point. Async pooled IRPs can prevent it.
Before activation, validate bounded private input ownership against actual SDK
stream-pool/SVC tests while preserving the existing dispatch and memory bounds.
Raising the bound or clearing a pool with live IRPs is not acceptance.

The next SDK input-lease component now copies only an admitted bounded body
into a private standalone WinPR stream. It releases original pooled references,
keeps fixed response-header/pool metadata and recreates the SDK output only on
main-thread completion. The dispatcher still borrows; private payloads are
wiped after IO completion/join and before callback release. The 16-slot and
1-MiB-plus-prefix limits also bound cumulative private-input allocation, while
the existing incoming SDK packet budget remains separate. No shared-pool
dispatch, pending-write or byte limit is raised.

The retained failing control observes **two used SDK streams** during blocked
print IO. The corrected real-WinPR-pool fixture observes zero, clears that pool
while a 1-MiB WRITE is pending, then confirms exact data, restored response
headers, wipe and zero final input debt. SDK controls pass **351 assertions /
14 cases** on MSVC; combined controls pass **1074 / 48** on GCC 8.3 and Clang
ASan/UBSan. Native CTest passes **30/30 + 48/48**. The owned copy fixture reports
1048608 peak private bytes and maximum copy times of 466 us on the initial
MSVC control, 1009 us on GCC 8.3 and 2362 us on Clang ASan. These are local
fixture measurements, not production RDP/media latency or platform acceptance.
The full workspace run records **1398 passes / 110 skips / one failure**:
the MSI downloader unit observes a transient `.MSI.tmp` name. A focused run
reproduces it; a metadata observer confirms immediate `lstat` ENOENT and an
empty next scan after 1 ms, without identifying its creator. The original
failure remains unwaived. Evidence: `build/current-validation/printer-input-lease-evidence.json`.
At that checkpoint, shared provider/SVC traffic beyond the 64-dispatch boundary
remained a separate gate.

#### Shared guarded RDPDR provider (unreleased)

The internal provider now accepts optional drive and checked-printer
registrations in the same context and loader scope. Its legacy entry remains
drive-only. A gate's immutable selected classes must match both registrations;
an empty selection, foreign context or stopped printer registration is refused.
Unselected printer services, backend selectors such as `printer/cups`, wrong
ABIs, foreign threads and retired entries receive non-null denials, preventing
the SDK's dynamic-backend fallback. Other addins retain scoped delegation.

Typed settings are limited to 32 drives and 16 printers, with no other device
class or drive automount. The capability filter fully validates GENERAL v2,
DRIVE v2 and selected PRINTER v1 before narrowing IO masks. Printer-only IO is
CREATE/CLOSE/WRITE; mixed sessions preserve the existing managed-drive mask.
Peer subsets are preserved, unsupported flags remain suppressed and no queue,
packet, byte or 64-dispatch idle-trim limit is raised. Automatic printer
enumeration stays off; only explicit typed descriptors reach the checked
registration. No raw FreeRDP arguments are introduced.

The actual pinned SVC passes **3417 assertions / 24 cases** on MSVC, GCC 8.3
and Clang ASan/UBSan. Printer-only and mixed tests hold a CREATE while completing
80 unsupported requests, reclaim the SDK pool and perform managed-drive IO;
the main owner then completes the original correlation and shutdown aborts
the single fake job. Role/quota/fallback controls and **610 capability
assertions / 2 cases** also pass on Windows. Native CTest passes **30/30
foundation and 48/48 linked**. The first foundation run's separate
file-service `not_empty` refusal is retained; an unchanged focused repeat and
the subsequent complete native run pass without changing file deletion policy.
The cause of that refusal is not established.

These are public-SDK/SVC tests with a synthetic server and print backend.
They do not connect to an RDP server or submit an OS print job. At this shared
provider checkpoint, the worker did not yet instantiate the printer path and
public physical-printer support stayed false. The later linked Linux worker
cache-setup checkpoint above advances the private handoff only. Cache/config
processing, helper resource/uncertain-job accounting, actual Winspool and
Astra/RED OS printing, driver compatibility and installed consumers remain
required before activation and release.
Source, compiler/control and workspace evidence is bound in
`build/current-validation/printer-shared-provider-evidence.json`.

The deferred-printer provider entry now separates static channel loading from
cached device attachment. No printer descriptor or service is admitted while
the slot is pending; missing attachment refuses the connected callback before
the SDK can enumerate devices. The trusted RDP owner can attach one same-context
cache registration before connection; attachment configures its typed settings
once. Refused/partial settings changes fail closed, and the gate rechecks device
classes/automount before connection. Maximum cached announcements and component
controls cover direct/deferred routes, foreign contexts/threads, repeated or
late attachment, provider detach and mutation before connection. At this
deferred-provider checkpoint, these remained synthetic-peer SDK controls before
the certificate/cache supervisor and actual printing. The later linked Linux
worker checkpoint above records the private cache handoff; actual printing
remains open. Acceptance evidence belongs in
`build/current-validation/printer-deferred-attachment-evidence.json`.

The private verified-peer observation now supplies the actual configured TLS
endpoint fingerprint after PKI validation or exact session-only approval.
The Node owner checks provenance, port, lifecycle and accepted prompt flags;
terminal/closing state cannot expose a reusable active identity. Shared codec
and queue controls, fake-worker faults and actual loopback TLS handshakes are
separate test scopes. At this verified-peer checkpoint, the printer cache
registry and setup handshake were still open. They are implemented in later
sections, while physical printing remains disabled. Compiler/transport/whole-
workspace evidence is recorded in
`build/current-validation/verified-peer-evidence.json`.

The internal client registry now consumes a worker-owned identity map populated
from its applied nonsecret settings and validated TLS observation. Opaque
handles bind the trusted application principal, configured account/route/trust,
certificate and immutable queue policy. There are at most 16 clients across
registries in one Node supervisor module context; independent JS isolates are
not an aggregate process budget. Reset cannot change an existing scope, and
explicit disposal is required rather than automatic eviction of failed clients.
Aborted transports retain their registry slot until their IO/exit settlement;
late duplicate settlement cannot release a newer lease. No browser key or
profile database was added here, and this registry checkpoint did not itself
accept a physical print job.

Synthetic scope/protocol controls and actual owned TLS scope controls remain
separate: TLS tests cover applied-config snapshots, account/trust partition,
host normalization and certificate rotation on the same port, with cache IO
intentionally not started. Carrier/child/write joins still belong to the trusted
IO supplier in that checkpoint. Evidence:
`build/current-validation/printer-client-registry-evidence.json`.

The next runtime IO binding uses the exact worker identity, its existing
decoder/carrier and request sequence. It reserves 16 event slots plus setup
and fence slots, copies decoder loans only after class/size/count admission,
and waits for actual child exit/code, writer callbacks and carrier cleanup
before releasing the registry slot. RPC deadlines cancel setup/write waits
without freeing active loans; idle print-event pulls retain ordinary heartbeat
health checks. Unknown retirement retains the active reservation. Cross-registry
reentrant selection cannot claim a second transport on the same worker.

Successful framed child-process controls use a synthetic worker: sixteen full
BLOBs survive a restart and a >512 KiB setup under the default ordinary write
budget. Native loopback TLS tests separately send a synthetically primed full
seed and require the real worker's unavailable receipt. At this runtime-IO
checkpoint, these were carrier and retirement checks; they did not prove RDPDR
print IRPs or OS printing. The later linked-worker checkpoint records
session-manager adoption and native cache setup. Resource and real
printer/driver gates remain open. Evidence:
`build/current-validation/printer-bound-io-evidence.json`.

The first complete workspace run passed, but a subsequent held-write control
exposed ordinary heartbeat admission counting the large cache frame. The
corrected owner tracks that one borrow separately until its real callback
joins; oversized ordinary requests still refuse under their original budget.
RWS1 also reserves one extra carrier record without increasing pending RPCs.
The deterministic original failure and corrected full-check evidence are
retained separately in the receipt above.

#### Printer cache component (unreleased)

The next inactive component processes bounded MS-RDPEPC Add/Update/Delete/Rename
events and seeds future SDK device announcements with the exact cached BLOB.
Its Node runtime client owner retains logical queues across disposable worker
leases; manual queues inherit immutable host bindings. Renaming a logical
queue never renames the physical OS queue or broadens driver authorization.
It implements no profile database and does not persist through service restart.

Private setup, event, commit and fence records have strict allocation limits,
16 pending events and explicit write-buffer lifetimes. Missing commits or
uncertain worker termination refuse subsequent reuse until explicit reset.
[Wire schema and lifetime](PROTOCOL.md#host-printer-client-cache-unreleased-inactive).
At this cache-component checkpoint, the actual worker validated setup and
returned unavailable. The later linked Linux and Windows worker cache-setup
checkpoints supersede that fail-only behavior; physical printer support remains
unadvertised and its actual-printing gates stay open.

Focused MSVC controls pass 1114 assertions / 9 cache cases, 838 / 19 SDK adapter
cases and 4289 / 25 shared SVC cases. The real pinned SVC announces up to 16
maximum-size cached logical queues and forwards 16 cache events without SDK
pool debt. These tests use a synthetic server and print backend, not an RDP
server or OS print job. Node unit/native-worker controls pass 22 cases.
The native final fence additionally requires all registered SDK devices to be
released; merely stopping the print dispatcher is insufficient.
The next component adds a 16-record native outbox and an internal Node pull
transport. Outbox busy/full preserves ownership for a later owner-loop flush;
ACK writes join before the next pull. Five owned-IO controls exercise pending
write cancellation, EOF, failure sanitization and late-record wipe. Six Windows
framed-pipe tests use separate real-SDK child processes, compare exact expected
names/configuration against SDK announcements, restart with 16 maximum-size
logical queues, and reject foreign drivers, crash continuity and a seventeenth
unacknowledged event. The native cache/outbox executable passes 1228 assertions
/ 12 cases. These local controls perform no RDP connection or OS print job.
Compiler/platform and full-check evidence for this next block is recorded in
`build/current-validation/printer-cache-handoff-evidence.json`.
The SDK fixture additionally exercises Linux RWS1 with the actual IPC-only Node
addon. Six shared scenarios run on both carriers, with two extra RWS1 controls
for ten joined lifecycles without descriptor growth and cancelled-read taint.
Protocol refusals require exit code 2, so a sanitizer abort cannot count as an
expected refusal. GCC 8.3 ASan/UBSan applies to the SDK child; the addon is built
plain. Source/terminal/compiler evidence is recorded separately in
`build/current-validation/printer-cache-rws1-evidence.json`.
Production supervisor binding/trusted scope and the other
resource/OS/driver/installed-consumer gates remain open. This component does
not establish actual printer support on Windows, Astra or RED OS.

#### Node/session resource diagnostics (unreleased, Iteration 461)

The private RWI1 resource request/reply is now connected to worker and session
supervision. Sampling requests are bounded and coalesced; the RDPDR registration
reads backend scalars on its dispatch owner thread and returns a monotonic
sample sequence. Node validates the sequence/counters, folds valid helper
working-set and CPU samples into the existing worker resource policy, and emits
sanitized `host-printer.resources` session diagnostics. Helper process IDs and
native sampling errors remain private and are not included in the public event.

Full Windows `pnpm check` passes 1342 tests / 268 explicit skips, MSVC
foundation CTest passes 31/31 and the linked FreeRDP 3.32.1 Windows Release
worker builds with linked CTest 49/49. This is resource observation and policy
plumbing only. It submits no print job and proves no successful Winspool/CUPS
spooling. [Iteration 461](docs/ITERATION_461.md) records GCC 8.3 linked
component tests. Real Astra/RED OS printer jobs, Windows generic-driver
acceptance and all physical printer gates remain open. Public product version is 0.8.0 and printer support remains experimental/unreleased and unadvertised.

#### Live CUPS/Winspool spool acceptance (Iteration 543)

[Iteration 543](docs/ITERATION_543.md) closes **PRINT-03**, **PRINT-04** and
**PRINT-05** for the named virtual-queue/live profiles while keeping
**PRINT-06** physical printers and **PRINT-07** Windows Server generic-driver
profiles open.

- **PRINT-03:** Astra Linux 1.7.5 and RED OS 7.3 staged Linux-linked workers
  printed a fixed remote document through the temporary `BridgePrint03` raw
  CUPS queue. Both captured a 54,798-byte one-page `%PDF-1.7` whose extracted
  text exactly matched the fixed document. Queue removal, `cupsd`
  freeze/2 s timeout and active-job cancellation produced no capture, kept the
  session connected, bounded retained/uncertain accounting and left empty
  runtimes.
- **PRINT-04:** Windows 10 host Winspool used a temporary `BridgePrint04`
  queue with the installed generic `Generic / Text Only` driver and a
  file-backed local port. The remote `WinOffice` job produced a 54,800-byte
  one-page PDF with exact fixed text, zero active/retained jobs after
  completion and `chargedBytes=54800`; broker start/stop was observed through
  host PID monitoring. Missing-queue and queue-removed-after-connect
  scenarios captured no bytes and kept the session connected without orphan
  worker/broker/runtime state.
- **PRINT-05:** Local Winspool actual process/Job Object controls (30/30) and
  native printer/spool suites cover bounded slots, partial/false IO,
  finish/close failures, hangs, crash, slow cleanup, stalled launch and
  parent-death custody. Live Windows 10 Winspool scenarios cover cancel
  before/during/after spooling, RDP disconnect, hard-kill worker and
  hard-kill helper during active spooling (helper retired/joined with bounded
  active=1/uncertain=1 and 65,536 charged bytes), no orphan job/process/runtime
  and a live Astra XRDP sibling session remaining connected while the printer
  worker was killed.

These results are limited to the named virtual queues, remote `Microsoft Print
To PDF` driver, Windows 10 and Linux lab profiles. Physical printer/vendor
behavior and the Windows Server generic-driver matrix remain separate gates.

### Mode B: browser spool

Implement a bridge virtual printer device/spool backend. A print job is persisted to the per-session spool directory and surfaced to Node. The future browser client may download it or hand it to a local printing mechanism.

The [development implementation](docs/ITERATION_462.md) uses the session
file service's private staging directory. Drafts are hidden, completed jobs
are immutable and the authenticated owner receives an opaque locator.
[Wire and HTTP contracts](PROTOCOL.md#virtual-printer-and-job-downloads-in-development)
describe the separate prepare command, event and download API.
[PRINT-07 through PRINT-09](docs/V1_ACCEPTANCE_MATRIX.md#printer-redirection-and-spool-api)
remain open. The raw spool does not imply a PDF conversion or a local print action.

Important: Windows driver expectations differ by server version and printer model. The integration test matrix must prove at least one generic driver workflow on supported Windows versions before the feature is marked stable.

## 5. Smart cards

Bridge-host mode uses PC/SC and FreeRDP smartcard redirection. Requirements:

- enumerate reader names without exposing card secrets;
- allow explicit reader selection;
- prompt for PIN through the control channel when FreeRDP requests it;
- PIN is held only as long as needed and zeroized in owned buffers where practical;
- never log ATR/PIN/certificate private-key material beyond safe metadata.

A smart card inserted into the user's browser machine is **not** generally redirectable by a remote web server. True browser-host smartcard redirection belongs to the companion agent.

## 6. USB / URBDRC

Bridge-host USB uses FreeRDP URBDRC + libusb.

Requirements:

- enumerate devices as VID/PID/bus/address + human-readable metadata;
- explicit allowlist/selection; no default redirect-all in multi-user deployment;
- detach/reconnect events handled cleanly;
- access failures returned as capability/device events;
- run worker with only required device permissions, not privileged container mode by default.

Browser WebUSB is not a transparent replacement for MS-RDPEUSB/URBDRC. Do not attempt generic raw USB tunneling from browser JavaScript in the core design. Use a companion agent for browser-host USB.

## 7. Serial ports

Bridge-host serial redirection maps logical COM name to allowlisted local device path. Support driver mode where FreeRDP exposes it. Container deployments require explicit device mapping.

Browser Web Serial can support selected device-specific workflows but is not a generic drop-in for native RDP serial semantics. If added, treat it as a browser-virtual adapter with a documented compatibility subset; generic mode belongs to companion agent.

Unreleased policy/wire groundwork is recorded in
[Iteration 463](docs/ITERATION_463.md): session requests select trusted
deployment aliases only, Node resolves them through `hostSerial` bindings,
and private CONFIGURE schema 16 carries the bounded descriptors. HELLO bit
131072 was defined and left unset at that checkpoint because the pinned SDK
ships no serial client channel. [Iteration 464](docs/ITERATION_464.md) adds an
isolated public FreeRDP DEVICE adapter and bounded IRP handler. Linux tests
use a pre-opened, nonblocking pseudo-terminal. The backend implements raw
binary reads and writes plus GET/SET baud for 1200, 2400, 4800, 9600,
19200, 38400, 57600, 115200 and 230400. It restores the terminal settings
on normal CLOSE. The adapter limits PreferredDosName to seven ASCII bytes
plus NUL and refuses longer aliases. The private configuration still allows
64 bytes. [Iteration 465](docs/ITERATION_465.md) uses the exact short alias
for PreferredDosName. It refuses longer port names, case-insensitive
duplicates across port classes, aliases colliding with an existing drive's
first seven bytes and reuse of a backend instance. A binding may contain
up to 16 serial and 16 parallel devices within the existing shared ceiling
of 48 descriptors. Only the name is present in the SDK descriptor. Neither
the host path nor SDK driver selectors are supplied to FreeRDP.

The guarded provider installs the selected DEVICE callbacks during the
synchronous channel connection. It checks the owning context, registration
thread, device manager, descriptor identity and device class. Requests wait
for a successful PORT capability exchange and a nonempty device announcement.
Reinitializing RDPDR resets the old handle without reusing its FileId.
The linked Linux test runs a real FreeRDP client channel against a simulated
peer with a PTY. [Iteration 466](docs/ITERATION_466.md) adds Linux serial
admission for trusted paths: a component-by-component `openat` walk refuses
symlinks, non-terminal or non-character nodes, missing permissions and an
already held exclusive lock. [Iteration 467](docs/ITERATION_467.md) validates
all trusted serial aliases, driver options, duplicates and drive collisions
before opening any device, integrates admission into the linked Linux worker
before CONFIGURE acknowledgement, binds the roster through the guarded
provider and advertises `hostPorts` there.
[Iteration 468](docs/ITERATION_468.md) registers ports after deferred printer
setup, refuses conflicts with the announced PRN names, and releases only
its own terminal hold before publishing the terminal session state.
[Iteration 469](docs/ITERATION_469.md) adds exclusive Windows COM admission
and overlapped IO. An administrator may bind `COM7` to host `COM107` in
`hostSerial.allow`. A session selects only the alias `COM7`. Windows and
Linux handle GET/SET baud and line control through the bridge-owned service.
SET validates the requested profile against driver readback. Support for
5–8 data bits, parity and stop bits depends on the underlying device.
Other serial control requests are rejected. The manual COM probe is
described in [DEVICE-02b](docs/V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb).
[Iteration 470](docs/ITERATION_470.md) adds linked Linux ppdev admission
and advertises `hostParallel` there. [Iteration 471](docs/ITERATION_471.md)
returns fixed Error code 12 for a refused host-port CONFIGURE and maps it in
Node to `RDP_SETTING_NOT_IMPLEMENTED` without path or alias bytes.
[Iteration 472](docs/ITERATION_472.md) bounds Windows COM synchronous driver
calls and handle close with a two-second fail-stop watchdog (exit status 205).
[Iteration 473](docs/ITERATION_473.md) bounds Linux tty admission and
termios/close operations with the same fail-stop outcome.
[Iteration 474](docs/ITERATION_474.md) records an emulated Windows 10 VM run
with a com0com `COM10`/`COM11` pair for the foundation COM tests and loopback
probe. [Iteration 475](docs/ITERATION_475.md) records local Astra Linux 1.7.4
and RED OS 7.3 VM runs of the GCC 8.3 linked binaries: 55/55 executed
foundation cases per VM (`compiler-policy-tests` skipped), linked worker
capabilities and Node 24 host-port integration with a real Linux PTY (3/3
per VM), plus an explicit fixture marker-mode fix for RED OS `umask 0002`.
Physical IO, Windows parallel backend, external driver latency qualification,
serial driver profiles and actual RDP loopback remain open.

## 8. Parallel ports

Support only bridge-host allowlisted device path. This is legacy and low priority but must remain part of the capability matrix. It may be disabled by default in packaged builds.

The same [Iteration 463](docs/ITERATION_463.md) groundwork applies:
`hostParallel` alias bindings and schema-16 descriptors exist.
[Iteration 464](docs/ITERATION_464.md) exercises the shared request handler
with a fake parallel backend and public SDK registration with a refusing
backend. Iteration 465 adds linked channel routing tests for LPT alone,
with COM and alongside a managed disk. The LPT backend in those tests
is an in-memory echo device. Serial controls are rejected for LPT. Iteration
467 defines the `hostParallel` HELLO bit. [Iteration 470](docs/ITERATION_470.md)
adds the Linux ppdev backend for canonical `/dev/parport0` through
`/dev/parport15`, verifies major/minor/inode identity and applies `PPEXCL`,
`PPCLAIM` and `flock`. A per-worker watchdog bounds blocking ppdev calls to
two seconds and exits with status 205 if a call cannot return. Transfers use
the existing 64 KiB RDPDR bound; serial controls are rejected; the ppdev claim
persists across RDP FileIds and is released on shutdown. The manifest/typedef
and worker contracts use the same plan for serial and parallel aliases,
duplicate device paths, drive collisions and the 48-descriptor ceiling. Linked
Linux workers advertise `hostParallel`; Windows workers still refuse parallel
selections. Actual ppdev hardware, RDP remote application IO, unplug/replug,
Windows LPT and platform qualification remain open.

### Serial and parallel policy audit

The host SDK exposes `SessionManagerOptions.hostPortAudit`. The HTTP
adapters accept the same callback under `sessions.hostPortAudit`. The
callback receives a frozen record with `type: 'host-port.policy'`,
`device: 'serial' | 'parallel'` and `outcome: 'allow' | 'deny'`.
An allow records policy approval for the selected class before worker
creation. For a schema-valid request that fails the port allowlist or
duplicate rule, the record identifies the first rejected class.
The callback carries no alias, path, principal, payload or error details.
The host owns delivery and retention. A callback failure leaves the
session result intact. A worker with `hostPortActivity` can also report
one `host-port.activity` summary per selected device class on retirement.
The fields `opened`, `used`, `retiredOnIoError` and `closed` count logical
remote port activity. They contain no transferred byte counts or identifiers.
The audit can receive a summary during graceful shutdown. If cleanup
finishes or reaches its deadline without a valid summary, the host receives
one `host-port.activity-unavailable` record for each affected class.
It contains the class and event type only. A late summary cannot replace
that outcome. A worker with `hostPortActivityV2` also reports
`cancelledIo`. Windows COM counts an operation only after the driver
acknowledges the worker's cancellation request. The Linux port backends
currently have no such cancellation path. Physical attach and detach,
live cancellation and other device classes still require DEVICE-04 acceptance.

## 9. Audio output/input

`rdpsnd` and `audin` are first-class browser-virtual devices and are part of v1, not optional extras. Implement custom virtual backends as described in `MEDIA_PIPELINE.md`.

## 10. Camera

FreeRDP supports camera redirection in suitable builds. Two possible origins:

- bridge-host camera via platform backend;
- browser-virtual camera from `getUserMedia` through a custom adapter.

The browser-virtual path requires careful media-format negotiation and is scheduled after core audio/video. Capability remains false until end-to-end verified.

## 11. WebAuthn/FIDO2

FreeRDP 3.25+ includes RDPEWA support. Treat it as optional/build-dependent. Bridge-host authenticators may be usable through platform support. Browser-host WebAuthn redirection cannot be assumed to be equivalent to native authenticator redirection; prefer a companion agent unless a standards-compliant browser-mediated adapter is implemented and tested.

## 12. Custom VC/DVC

Expose only an admin-configured allowlist. Arbitrary channel loading from untrusted session configuration is forbidden because addins can expand attack surface and may execute external helpers.

## 13. Priority matrix

| Feature | v1 target | Origin | Stability gate |
|---|---:|---|---|
| Clipboard text | yes | browser-virtual | Win + XRDP integration |
| Managed drives | yes | session sandbox | read/write + traversal tests |
| Audio output | yes | browser-virtual | audible low-latency E2E |
| Microphone | yes | browser-virtual | RDP recorder/app test |
| Host printers | yes | bridge-host | CUPS + Windows test |
| Printer spool | yes, after host printer | browser-virtual | generic driver E2E |
| Smartcard | yes | bridge-host | PCSC test hardware/emulator |
| USB | yes | bridge-host | libusb/URBDRC test device |
| Serial | yes | bridge-host | loopback test |
| Parallel | compatibility | bridge-host | capability smoke test |
| Camera | post-v1 core | bridge/browser | explicit E2E |
| WebAuthn | post-v1 core | bridge/companion | explicit E2E |
| Companion agent | later | browser-host | separate threat model |
