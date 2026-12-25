# Iteration 502 - Per-session FreeRDP diagnostic logging with native redaction

Unreleased work on `feature/freerdp-session-logging`. The workspace remains at
**0.7.0**. The public `diagnostics` fields reserved by the configuration schema
now map through a capability-gated CONFIGURE schema 20 to per-session WinPR
WLog configuration in the native worker. Default logging stays OFF; native
redaction and bounded private stderr forwarding feed optional host-only Node
callbacks.

## Contract

- `diagnostics.freeRdpLogLevel` accepts `OFF`, `FATAL`, `ERROR`, `WARN`,
  `INFO`, `DEBUG`, `TRACE`; `diagnostics.freeRdpLogFilters` accepts at most 16
  canonical ASCII `logger.path:LEVEL` strings (3..256 bytes, dotted
  `A-Z a-z 0-9 _ - *` components and uppercase level). Unknown keys and
  malformed/duplicate/trailing forms fail schema validation.
- Effective diagnostics (an explicit level or nonempty filters) require a
  worker advertising HELLO extension bit 134217728 `freeRdpLogging`, linked to
  `connectCore`. Absent/empty diagnostics are omitted without requiring it.
  Old workers refuse explicit settings with `RDP_SETTING_NOT_IMPLEMENTED`
  before CONFIGURE/SECRET. Explicit `OFF` still requires the capability.
- CONFIGURE schema 20 inherits schema 19 and appends one u8 level (0 TRACE..6
  OFF), u16 filter count 0..16, and each u16-length filter string. Existing
  schema 1..19 encodings and the 16384-byte CONFIGURE limit are unchanged.
- Native configuration maps the root level and filters through
  `WLog_SetLogLevel` and `WLog_AddStringLogFilters` using the pinned FreeRDP
  3.32.1 public WinPR API and callback appender. Non-text/data/image/packet
  messages are ignored.
- Native redaction runs before stderr emission. It removes exact configured RDP
  password and proxy credential bytes (up to four bounded secret values; exact
  copies are wiped after connect settles, while key-pattern redaction and
  configured logging remain active through the connected session until worker
  retirement), truncates from known case-insensitive secret-bearing key
  separators (`=`/`:` with optional whitespace or closing quote), replaces
  control/non-ASCII bytes and caps text at 512 bytes; input is bounded to 2048
  bytes. This is best-effort, not a general secret classifier; TRACE remains
  explicit opt-in.
- Worker records use `BRIDGE_LOG:<LEVEL>:<text>` on private stderr. Node
  `WorkerProcess` discards all other raw stderr, parses only bounded printable
  ASCII records (line <=768 bytes, text <=512) and never retains/forwards
  arbitrary raw upstream text. Frozen `{ level, text }` entries go to optional
  `WorkerOptions.onFreeRdpLog`; `SessionManagerOptions.onFreeRdpLog` receives
  frozen `{ sessionId, level, text }` entries for the active worker epoch,
  including replacement workers during bounded reconnect. Sink failures are
  isolated and never change session/worker state.
- Log records are host-only diagnostics: they are not persisted by the bridge
  and never enter public session snapshots/events, metrics, browser attachments
  or worker argv/env/files.

## Implementation

Commit `510a920` implements the feature.

- `packages/config/src/index.ts`: diagnostics level/filter schema validation.
- `packages/protocol/src/index.ts`: diagnostics types, schema-20 encoder,
  `freeRdpLogging` build capability decoding/dependency.
- `native/ipc/connection_config.*`, `native/rdp-worker/main.cpp`: schema-20
  wire decode/HELLO/CLI capability and filter grammar validation.
- `native/rdp-worker/log_redaction.hpp`, `native/rdp-worker/connection.cpp`:
  testable bounded redactor, callback appender/WLog mapping, credential
  registration and retirement wiping.
- `packages/node-bridge/src/{free-rdp-log.ts,index.ts,native-session.ts,session-manager.ts}`:
  capability-gated configuration payload, bounded stderr parser, worker/session
  callbacks and epoch/session tagging.
- `native/ipc/host_port_tests.cpp`, `native/rdp-worker/log_redaction_tests.cpp`,
  `tests/unit/{config,protocol,reconnect,worker-peer-scope}.test.mjs`,
  `tests/integration/free-rdp-log.test.mjs`, `tests/fixtures/free-rdp-log-worker.mjs`:
  golden/invalid schema-20 vectors, capability refusal, redaction bounds,
  parser/error isolation, reconnect epoch tagging and linked SDK checks.

## Verification

| Check | Result | Local log |
| --- | --- | --- |
| Full workspace `pnpm check` (clean sequential rerun) | 1395 passed / 293 skipped / 0 failed / 0 cancelled, 1688 total (build/lint/format included) | 502-check-final.log |
| Linked Windows native build + full `ipc-tests` | 146 cases / 159711 assertions passed | 502-ipc-tests.log |
| Focused config/protocol/reconnect/peer-scope/worker/connection/log suites with linked worker (sequential) | 69/69 passed | 502-node-targeted.log |
| GCC 8.3.0 offline container build (`rdp-worker`, `ipc-tests`, `certificate-tests`) and filtered schema/redaction tests | Build passed; 1131 redaction + 171 schema-v20 + 118 schema-v19 + 174 host-port + 27 proxy assertions passed | 502-gcc83.log |
| GCC 8.3.0 container CTest (`ipc-tests`, `compiler-policy-tests`, `certificate-tests`) | 3/3 passed | 502-gcc83-ctest.log |

An earlier local full-check attempt was invalidated by stale Windows build
metadata after rebuilding the native fixture binaries (an unrefreshed runtime
manifest hash and a localized MSVC dependency prefix); refreshing the manifest
and dependency metadata and rerunning produced the clean result above. Linked
and foundation Windows CTest subsets passed 3/3 and 2/2 respectively.

## Live lab checks

The Windows linked worker from this iteration and the current Node SDK ran
through local SSH forwards against the existing Astra Linux 1.7.5 and RED OS
MUROM 7.3 XRDP services using exact guest certificate trust. Scripts and logs
contain only fixed scalar fields; lab credentials stayed in the git-ignored
`.local-tests` file and reached the worker only through private IPC. Each
phase connected and captured a 1024 x 768 JPEG (12915 bytes), verified no
`session.error`, joined worker PID retirement and an empty runtime directory.

| Guest | Phase | Result | Evidence |
| --- | --- | --- | --- |
| Astra Linux 1.7.5 (`astra`, SHA-256 `39c81...`) | DEBUG explicit | 125 bounded printable records, levels DEBUG/ERROR/INFO/WARN, max text 449, all session-tagged/frozen, password absent, JPEG 12915 | `build/502-astra175-logging.log` |
| Astra Linux 1.7.5 | TRACE explicit | 199 records including TRACE, max text 449, all bounded/tagged/frozen, password absent, JPEG 12915 | `build/502-astra175-logging.log` |
| Astra Linux 1.7.5 | Filter-only `com.freerdp.*:DEBUG` with root OFF | 59 records, all bounded/tagged/frozen, password absent, JPEG 12915 | `build/502-astra175-logging.log` |
| Astra Linux 1.7.5 | Unmatched filter `no.such.logger:TRACE` with root OFF | 0 records, JPEG 12915 | `build/502-astra175-logging.log` |
| Astra Linux 1.7.5 | Default OFF (no diagnostics) | 0 records, JPEG 12915 | `build/502-astra175-logging.log` |
| RED OS MUROM 7.3 (`XRDP`, SHA-256 `c42cb...`) | DEBUG explicit | 322 bounded records, levels DEBUG/ERROR/INFO/WARN, max text 449, all session-tagged/frozen, password absent, JPEG 12915 | `build/502-redos-logging.log` |
| RED OS MUROM 7.3 | TRACE explicit | 607 records including TRACE, max text 449, all bounded/tagged/frozen, password absent, JPEG 12915 | `build/502-redos-logging.log` |
| RED OS MUROM 7.3 | Filter-only `com.freerdp.*:DEBUG` with root OFF | 266 records, all bounded/tagged/frozen, password absent, JPEG 12915 | `build/502-redos-logging.log` |
| RED OS MUROM 7.3 | Unmatched filter `no.such.logger:TRACE` with root OFF | 0 records, JPEG 12915 | `build/502-redos-logging.log` |
| RED OS MUROM 7.3 | Default OFF (no diagnostics) | 0 records, JPEG 12915 | `build/502-redos-logging.log` |

A first parallel live attempt hit a transient RED OS XRDP connection reset
while two VM runs overlapped; the clean sequential reruns above with a 1500 ms
inter-phase pause passed all phases on both guests. Legacy Astra Linux 1.7.4
XRDP 0.9.21.1 was not used for this feature because it is the recorded input
abort server limitation and is not a target platform. Live logs demonstrated
default-off, explicit DEBUG/TRACE, named filter selection, unmatched filter
silence, bounded printable output and absence of the configured password in
forwarded records; native unit tests separately exercise exact-secret and
key-pattern redaction.

## Remaining gaps

- Redaction is bounded best-effort: it cannot identify arbitrary unknown
  secrets embedded in free text, nor secrets in encodings not matching the
  configured raw bytes or known key patterns. Hosts must treat enabled FreeRDP
  logs as sensitive diagnostics and keep TRACE explicit/opt-in.
- Live checks used the Windows linked worker against exact Astra 1.7.5 and RED
  OS 7.3 XRDP; exact native RED OS GCC 11 execution, broader Windows/server
  profiles, remaining CON-06 settings, CON-05 authentication refusal and
  physical/device/packaging gates remain open.
