# Iteration 527 - Live RDPDR printer job and protocol verification (PRINT-02)

Verification work on `feature/print-02-live-rdpdr-printer` (base `master`
`46213e9`). No product, native or wire source changed; ignored lab helpers,
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged. Printer redirection remains opt-in/experimental outside the
0.8.0 capability claims.

## Live Windows 10 RDPDR job

A fresh Windows 10 lab RDP session used the bundled Windows linked worker,
`SessionManager` with trusted `browserSpool` policy and session selection
`redirection.printers: [{ mode: "spool", default: true }]`. The exact lab
certificate prompt fingerprint
`sha256:7b0a5900501fcd564699c9cf1e0906cb0462c2c242ba9db2798178e591d1bd0d4`
was verified before connection.

- The remote Windows printer inventory observed the announced redirected
  device `Virtual (перенаправлено 1)` on RDPDR port `TS001`, marked default,
  using the installed `Microsoft Print To PDF` driver.
- An actual remote application (`Out-Printer` on the default redirected
  printer) submitted a fixed text document. The job traversed the real RDPDR
  printer port and completed; the public control stream observed exactly one
  `printer.job.ready` notice with size **54,802 bytes**.
- `listPrintJobs` exposed exactly one opaque job, and two sequential
  authenticated downloads returned byte-identical **54,802-byte** output with
  the `%PDF-` header (driver-produced PDF format). The single-transaction
  authority's `FILE_BUSY` refusal for a concurrent second download is covered
  by the browser-spool integration suite.
- Session close retired the worker/runtime and left an empty runtime
  (`leftover: 0`). No host printer queue or helper was opened; the job was
  captured by the virtual browser spool backend.

Evidence: `build/print02-win-probe.log` (sanitized scalar JSON with printer
inventory, job notice/size, download hash/header, checks and cleanup).

## Linked/protocol verification at current HEAD

| Check | Result | Evidence |
| --- | --- | --- |
| Windows linked `printer-rdpdr-device-tests` (SDK registration/announce, bounded metadata, create/write/close, malformed bodies, stale/duplicate/admission limits, cache/format refusal, asynchronous completion, pool/input lifetime) | **passed**; 838 assertions / 19 cases | `build/print02-printer-rdpdr-tests.log` |
| Linux GCC 8.3 linked `printer-rdpdr-device-tests` | **passed**; 838 assertions / 19 cases | `build/print02-printer-rdpdr-gcc83.log` |
| Windows `browser-spool-tests` (bounded private commit, cancellation, job/total quota refusal before further writes, retained-job limit, shared session quota/partial-job refusal, private draft isolation, synthetic IRP-to-download) | **passed**; 118 assertions / 7 cases | `build/print02-browser-spool-tests.log` |
| `tests/integration/browser-spool.test.mjs` with `BRIDGE_TEST_BINARY_DIR=build/bundled` (policy isolation, fake-worker job/transaction boundaries, authenticated HTTP download byte/range/principal refusal, framed-child setup/notice/drain) | **4/4 passed** | `build/print02-browser-spool-integration.log` |
| Windows linked and GCC 8.3 CTest printer/spool targets | **7/7** and **7/7** passed (also recorded in Iteration 525) | `build/print01-ctest-linked.log`, `build/print01-ctest-gcc83.log` |

`printer-rdpdr-device-tests` and `browser-spool-tests` cover protocol formats,
item/byte limits, malformed request refusal and exact completion/error status
at the linked/native level; the live run establishes actual Windows 10
announcement and a real driver-printed job through the RDPDR port into the
session download API. CUPS/Astra/RED OS and Winspool driver matrices
(PRINT-03/04), cancellation/crash ownership (PRINT-05), physical devices
(PRINT-06), broader Windows Server versions (PRINT-07), HTTP/download edge
ownership (PRINT-08) and quota/disk-full/blocked-control recovery (PRINT-09)
remain separate gates.
