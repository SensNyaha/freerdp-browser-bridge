# Iteration 525 - Printer policy and peer-binding verification (PRINT-01)

Verification work on `feature/print-01-policy-peer-binding` (base `master`
`8c3c1ec`). No product, native or wire source changed; ignored test logs and
documentation are added. The workspace remains **0.8.0**; published artifacts
and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged. Host printing stays opt-in, experimental/private and not
advertised as a delivered capability.

## Coverage

| Requirement | Verification |
| --- | --- |
| Disabled by default | Public configuration refuses host-printer/queue selection without explicit trusted server admission; policy and capability defaults do not open a queue or backend. The 59 focused unit controls and config admission cases pass. |
| Allowlisted selection | `resolveHostPrintersPolicy` and `selectHostPrinters` accept only a bounded (1..16) immutable named allowlist with one default, reject duplicate/case-folded names, malformed Unicode, backend selectors and unselected aliases, and never fall back to all queues or the host default. |
| Invalid/stale printer refusal | Cache setup/event/seed codecs bound names, counts, BLOBs (32 KiB event/BLOB, 16-queue seed, 16 future redirects, 4 MiB cumulative quota), sequence/replay/fence continuity and selection binding. A stale lease, another principal/server cache, incomplete final fence, physical binding mutation, driver/port text or unselected queue is refused atomically; a crashed client cannot reuse or silently evict stale state. |
| TLS peer verification before registration | Actual loopback strict-TLS worker sessions verify the configured endpoint certificate/identity before private cache setup or seed acceptance; certificate rotation, route/account substitution, mutable target/worker changes and foreign workers cannot reuse an old scope. Missing/unsupported workers fail closed with `HOST_PRINTER_CACHE_UNAVAILABLE` and no host-printing fallback. |
| Bounded cache and resource snapshots | Fixed record/byte limits, bounded leases and seed/handoff buffers, 16-client registry cap, retirement joins, and native/private resource snapshots that expose only fixed scalar fields (helper working set/CPU, retained jobs, sampling status) with no PID or native error. Projection/validation rejects unknown, reserved, overflowing or malformed fields. |
| No names, IDs or secrets in public logs/diagnostics | Public diagnostics contain only fixed scalar fields; Node cache/client inspection exposes no queue names, principal/server scope, physical binding, BLOB payload or foreign exception text; worker/session events and errors are content-free fixed codes. Tests assert serialized/inspected bodies and seed buffers exclude private queue/principal/server strings, and fixture logs are not used as public data. Actual OS test fixtures use `PRIVATE-*` sentinel names. |

## Verification runs

| Check | Result | Evidence |
| --- | --- | --- |
| Focused unit suites (`host-printers`, `host-printer-wire`, `host-printer-cache`, `host-printer-clients`, `printer-cache-io`, `printer-cache-protocol`, `printer-cache-transport`) | **59/59 passed** | `build/print01-unit.log` |
| Actual linked-worker integration suites (`host-printer-cache-session`, `printer-client-scope`, `printer-bound-io`, `printer-cache-sdk`, `printer-cache-worker`) with `BRIDGE_TEST_BINARY_DIR=build/bundled` and `BRIDGE_TEST_PRINTER_CACHE_FIXTURE=1` | **17 passed / 0 failed / 12 RWS1-only skips** (Windows has no Linux packet addon; framed and actual TLS/cache paths pass; RWS1 is covered by the retained Linux evidence) | `build/print01-integration.log` |
| Windows linked native CTest printer/spool targets | **7/7 passed** (`spool-core`, `host-printer-cache`, `host-printer-wire`, `host-printer-dispatch`, `host-printer-jobs`, `browser-spool`, `printer-rdpdr-device`) | `build/print01-ctest-linked.log` |
| Windows foundation native CTest printer/spool targets | **6/6 passed** | `build/print01-ctest-foundation.log` |
| Linux GCC 8.3 linked CTest printer/spool targets | **7/7 passed** (4 host-printer + 2 spool + 1 printer-rdpdr) | `build/print01-ctest-gcc83.log` |

PRINT-01 is closed for these named local/linked policy and peer-binding
profiles. Actual remote print-job execution, CUPS/Winspool spooling, printer
driver compatibility, cancellation/crash job ownership, quota/disk-full
recovery and physical devices remain under PRINT-02 through PRINT-09 and are
not claimed here.
