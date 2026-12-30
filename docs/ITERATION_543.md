# Iteration 543 - Live CUPS/Winspool printing and cancellation/crash ownership (PRINT-03/04/05)

Verification work on `test/print-03-05-live` (base `master`
`8d840a8`). No product, native, wire or published artifact source changed.
The workspace remains **0.8.0**; the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. Printer redirection remains opt-in/experimental outside the 0.8.0
capability claims.

This iteration closes **PRINT-03**, **PRINT-04** and **PRINT-05** for the named
local/live profiles recorded below. **PRINT-06** (physical/vendor printer
claims) remains open because no physical printer was used. **PRINT-07** remains
open because the Windows Server generic-driver matrix was not exercised. The
virtual queues and Microsoft Print To PDF remote driver used here are test
profiles, not claims of physical printer support.

## PRINT-03 - Linux CUPS spool path

Named profiles: Astra Linux 1.7.5 and RED OS 7.3, staged Linux-linked
`rdp-worker`, Windows 10 remote application printing through redirected
`CupsOffice` on `TS001` to the local `BridgePrint03` raw CUPS queue with a
private capture backend. The queue/backend/capture-directory scaffolding was
temporary test-only setup under `build/current-validation/` and the guest
`/var/tmp`/CUPS paths.

| Scenario | Astra 1.7.5 | RED OS 7.3 |
| --- | --- | --- |
| Basic fixed document | `%PDF-1.7`, 54,798 bytes, 1 page, extracted text exactly `Bridge PRINT-03 fixed document\n0123456789`; SHA-256 `c5a23d08d99d1dacf487e1edd53022de398586fc57f7b88ecaef536ce1d275c1`; CUPS job completed; resources active/uncertain 0, charged 54,798 bytes; connected; runtime 0 | `%PDF-1.7`, 54,798 bytes, 1 page, same exact text; SHA-256 `b41bea86746bda86d1ef22b28fdbabecd5acab1d263df9c030f965e2b3e9dc7a`; active/uncertain 0, charged 54,798 bytes; connected; runtime 0 |
| Queue unavailable | `lpadmin -x BridgePrint03` removed the queue; no capture, charged 0, active/uncertain 0; session stayed connected; runtime 0 | Same: no capture, charged 0, active/uncertain 0; connected; runtime 0 |
| CUPS timeout | `SIGSTOP` on `cupsd` while the remote job was submitted, then `SIGCONT`; no capture; connected; bounded active=1/uncertain=1, charged 0; runtime 0 | Same: `SIGSTOP`/`SIGCONT`; no capture; connected; bounded active=1/uncertain=1, charged 0; runtime 0 |
| Job cancellation | Backend hold marker delayed capture; `cancel BridgePrint03-15` returned 0; active job list empty; no capture; charged 54,798 bytes; connected; runtime 0 | Same with job `13`: `cancel` returned 0; active list empty; no capture; charged 54,798 bytes; connected; runtime 0 |

The cancelled/uncertain jobs and the queue/backend/capture setup are temporary
test state; the scenarios verified that cancellation and timeout leave no
captured document and keep the RDP session usable, with bounded retained
accounting. Evidence:
`build/print03-{astra,redos}-{basic,queue_unavailable,timeout,cancel}.json`,
`build/print03-{astra,redos}-basic.raw`,
`build/print03-{astra,redos}-{basic,queue_unavailable,timeout,cancel}.log` and
the scenario logs under `build/`.

## PRINT-04 - Windows Winspool spool path

Named profile: Windows 10 host with Winspool, local virtual queue
`BridgePrint04` using the installed **Generic / Text Only** driver
(`prnge001.inf`, Windows x64) and a file-backed local port
`bridge-print04-out.pdf`; remote Windows 10 redirected `WinOffice` on `TS001`
with `Microsoft Print To PDF`. The remote printer was selected by its
redirected alias (the default flag was also recorded); host queue/port/process
cleanup was verified after each run.

| Check | Result |
| --- | --- |
| Exact job completion | 54,800-byte `%PDF-1.7`, 1 page, extracted text exactly `Bridge PRINT-04 fixed document\n0123456789`; SHA-256 `048816c0f325439b4efd5a17d2e1a04e7cfecedab1f8daf85e5e848561cbcd70`; session connected; runtime 0; host queue jobs empty |
| Resource accounting | Active/uncertain/backend retained 0; `chargedBytes=54800`; helper state `supported`, `started=true`, no `retired/joined/forced`; helper working set/CPU reported |
| Broker start/stop | Broker PID observed by host process monitor during the print; no `rdp-print-broker.exe` or `rdp-worker.exe` remained after probe/cleanup |
| Failure propagation: missing queue | No queue existed; broker started, print was contained with no capture and `chargedBytes=0`, resources active/retained 0, session stayed connected, broker exited, runtime 0 |
| Failure propagation: queue removed after connect | Queue existed during session setup and was removed after connection; remote print was contained with no capture, `chargedBytes=0`, active/retained 0, session stayed connected, broker exited, runtime 0 |
| Generic driver | Installed `Generic / Text Only` driver metadata recorded; driver is a generic Unidrv text driver, not a physical/vendor printer claim |

Evidence: `build/live-print04-basic.log`,
`build/live-print04-missing.log`,
`build/live-print04-removed-after-connect.log`,
`build/print04-basic.raw`, plus development logs retained in `build/`.

## PRINT-05 - Cancellation and crash ownership (local + live)

### Local native/process coverage

- `tests/integration/winspool-backend.test.mjs` actual Windows
  pipe/process/Job Object cases passed **30/30** (`build/iteration-543-focused-node.log`,
  `build/bundled/fixture-*`). Coverage includes normal/caps/memory/child limits,
  partial/false writes, finish/close failures, foreign/wrong job/token/serial
  replies, hang-open/write/cancel, crash-open, interrupt, 16-slot bounds,
  stopped/startup failure, shutdown deadline, slow cleanup, stalled startup and
  parent-death custody with a real OS process watcher.
- Native printer/spool executables passed:
  `spool-core-tests` 417 assertions/15 cases, `host-printer-cache-tests`
  1,348/16, `host-printer-wire-tests` 260/9,
  `host-printer-dispatch-tests` 331/10, `host-printer-jobs-tests` 179/16,
  `browser-spool-tests` 118/7 and `printer-rdpdr-device-tests` 838/19
  (`build/iteration-543-focused-native.log`).
- CUPS native transport/backend profiles are platform-skipped on Windows in
  this focused run; their existing Linux/GCC 8.3 and actual owned-CUPS results
  remain recorded in prior printer iterations and product source is unchanged
  since Iteration 542.

### Live host Winspool scenarios

Each scenario ran a live Windows 10 remote print through the bundled linked
worker/broker, active 160,000-byte text document (110,503-byte `%PDF-1.7`,
28 pages, extracted lines verified), with host spooler/process/runtime checks:

| Scenario | Live result |
| --- | --- |
| Normal complete | 28-page/110,503-byte PDF SHA-256 `8bb18327e3d4aad3241a8f95ee41849e335118d9e417f32b326d1afc17e0b207`; peak active/backend retained 1; completion active/retained 0, charged 110,503; session connected; runtime 0; no worker/broker/queue job |
| Cancel after spooling | Job already completed; host cancel found no job; 28-page PDF intact; active/retained 0, charged 110,503; session connected; runtime 0 |
| Cancel before spooling | Remote Win10 spool was cancelled while `Spooling` with zero host bytes; broker briefly opened the Winspool job and released it; final active/retained 0, charged 0; no capture; session connected; no host queue job; runtime 0 |
| Cancel during spooling | Host queue job cancelled while active; remote print completed; final active/retained 0, charged 110,503; no capture; session connected; no host queue job; runtime 0 |
| Disconnect RDP during spooling | Session closed while active; host job disappeared; worker and broker exited; runtime 0; no queue job |
| Kill worker during spooling | Worker hard-killed while active; session state `failed`/`WORKER_FAILED`; broker terminated by Job Object ownership; host queue job gone; runtime 0 |
| Kill helper during spooling | `rdp-print-broker.exe` hard-killed while active; worker observed `started=true, retired=true, joined=true, forced=false`, bounded active=1/uncertain=1 with 65,536 bytes charged, broker working set 0; session stayed connected until close; no broker/worker/host queue job after close; runtime 0 |
| Sibling session survival | Live Astra XRDP sibling session stayed `connected` with its own worker alive while the Win10 printer worker was killed; primary session failed as above; sibling closed cleanly and both runtimes were empty; no orphan processes/queue jobs |

Evidence: `build/live-print05-normal.log`,
`build/live-print05-cancel-after.log`,
`build/live-print05-cancel-remote-before.log`,
`build/live-print05-cancel-host-during.log`,
`build/live-print05-disconnect-during.log`,
`build/live-print05-kill-worker-during.log`,
`build/live-print05-kill-helper-during.log`,
`build/live-print-05-kill-worker-with-sibling.log`,
`build/print05-normal.raw` and `build/print05-cancel_after.raw`.

Across every live scenario the probe verified no owned worker/broker processes,
no host queue job, no owned runtime directory and no secret in output. The
host `BridgePrint04`/`BridgePrint05` queues, ports and temporary profile files
were removed between and after scenarios.

## Local checks

- Focused Node printer/session suites: **101 passed / 25 explicit skips / 0
  failed** (`build/iteration-543-focused-node.log`), including all 30 Winspool
  actual process cases; the 25 skips are the Linux-only CUPS native profiles.
- Native executable checks recorded above (`build/iteration-543-focused-native.log`).
- The complete Windows workspace check from Iteration 542 remains
  **1,423 passed / 303 skipped / 0 failed / 0 cancelled** across 1,726 tests
  (`build/iteration-542-pnpm-check.log`); this iteration changed no product
  source, native code, wire protocol or package manifest.
- Workspace version remains `0.8.0`; immutable `v0.8.0` and published artifacts
  are unchanged.

## Outcome

- **PRINT-03 checked**: live Astra 1.7.5 and RED OS 7.3 CUPS profiles pass
  basic document capture, queue-unavailable, timeout and cancellation behavior.
- **PRINT-04 checked**: live Windows 10 Winspool virtual queue profile passes
  exact job completion, broker start/stop, missing/removed-queue failure
  propagation and generic text driver behavior.
- **PRINT-05 checked**: local native/process and live Winspool/Astra-sibling
  profiles verify cancellation before/during/after spooling, disconnect, worker
  helper/worker kill ownership, bounded retained jobs, joined cleanup and
  unaffected sibling session.
- **Open:** PRINT-06 physical printer/driver; PRINT-07 Windows Server
  generic-driver matrix; all other unlisted V1 gates remain open.
