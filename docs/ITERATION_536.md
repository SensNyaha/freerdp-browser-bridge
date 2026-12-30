# Iteration 536 - Browser spool limits, blocked control and recovery (PRINT-09)

Verification work on `test/print-09-limits-recovery` (base `master`
`d7a18b3`). No product, wire or published artifact source changed. The
workspace remains **0.8.0**; the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. Printer redirection remains opt-in/experimental outside the 0.8.0
capability claims.

## Local native coverage

`native/printers/browser_spool_tests.cpp` adds focused PRINT-09 cases:

| Case | Coverage |
| --- | --- |
| Active and retained job count | Two active drafts fill `max_active_jobs`; a third open is `busy` and creates no draft. A backend limited to two retained jobs accepts two completed jobs, refuses a third with no extra notice or draft, and still refuses after both notices are acknowledged. |
| Independent per-job and session quotas | Exact per-job bytes succeed; one byte beyond the job limit is refused with `quota`, aborts the draft, leaves one sealed job and no second notice, and a fresh job still succeeds. Exact session total accepts two jobs; the next write is refused before further backend growth and leaves two sealed jobs/notices only. |
| Shared sandbox quota families | Shared byte quota rejects a spool write against an ordinary file, preserves the ordinary bytes and sealed job, then succeeds after the ordinary file is removed. Shared entry quota refuses a second spool entry and recovers after the ordinary entry is removed. Shared per-file limit refuses a spool write over its limit without publishing or changing the existing notice. |
| Blocked control queue | All 64 bounded output control slots are filled; `printer_job_ready` admission returns `full` and the backend retains the unacknowledged job. Draining one slot admits the fixed 24-byte notice once; acknowledgement empties the retained notice; draining yields exactly one matching notice and the sealed body downloads byte-for-byte. |
| Actual disk full | Hidden `[.spool-disk-full-control]` on a dedicated bounded 1 MiB tmpfs writes 64 KiB chunks until real `ENOSPC`: confirmed file bytes equal store usage (partial writes settle), no notice is published, `finish` aborts and removes the draft, reused bytes allow a fresh 4-byte job, and the exact body downloads once. |

Verification:

- Windows MSVC foundation `browser-spool-tests "[browser-spool]"`: **360
  assertions / 11 cases passed**
  (`build/print09-spool-tests-foundation.log`).
- Windows MSVC linked `browser-spool-tests "[browser-spool]"`: **360
  assertions / 11 cases passed** (`build/print09-spool-tests-linked.log`).
- Linux GCC 8.3.0 `browser-spool-tests "[browser-spool]"`: **360 assertions /
  11 cases passed** (`build/print09-spool-tests-gcc83.log`; rebuilt in
  `bridge-gcc83-linux-linked`).
- Linux GCC 8.3.0 `browser-spool-tests "[.spool-disk-full-control]"` on a
  private `--tmpfs /spoolfull:rw,noexec,nosuid,nodev,size=1m`: **57 assertions
  / 1 case passed** (`build/print09-spool-tests-diskfull-gcc83.log`).
- Windows foundation CTest: **36/36 passed** (`build/print09-ctest-foundation.log`).
- Windows linked CTest: **56/56 passed** (`build/print09-ctest-linked.log`).
- Linux GCC 8.3.0 linked CTest: **57/57 passed**
  (`build/print09-ctest-gcc83.log`).

The hidden disk-full test is included in the Windows foundation build and
would use the existing private 16 MiB NTFS VHD fixture, but mounting that VHD
requires elevation unavailable in the current non-elevated host session. The
actual `ENOSPC` evidence above is the bounded Linux tmpfs run; no Windows VHD
spool result is claimed.

## Local Node protocol and API coverage

`tests/fixtures/printer-cache-worker.mjs` adds a synthetic `no-spool` worker
reporting `fileService` and `printerCacheControl` without `browserSpool` and
rejecting any unexpected prepare/connect sequence. `tests/integration/browser-spool.test.mjs`
adds three cases (now **7/7 passed**):

1. Spool selection with `bindHostPrinterCache`, `onPrinterJob` or `fileCommand`
   missing refuses with `RDP_SETTING_NOT_IMPLEMENTED` before worker start,
   terminates the unstarted worker, and never binds or selects host printing,
   even with a host-printer allowlist present.
2. The synthetic older worker without `browserSpool` refuses during
   preparation before cache setup or RDP connect, exits with code 0, leaves no
   runtime, emits no ready notice and rejects a stale download locator; the
   configured host-printer fallback is never selected.
3. A paused real control WebSocket is flooded with valid cursor updates;
   the bounded 64 KiB send budget terminates only that socket (close code
   1006), the job remains stored and downloadable once over HTTP, and a fresh
   control attachment receives no replayed `printer.job.ready`.

`tests/unit/browser-spool-wire.test.mjs` remains **3/3 passed** (bounded notice
wire validation and extension gating).

## Live Windows 10 browser-spool profile

`build/current-validation/print09-win-probe.mjs` ran nine fresh live scenarios
against the Windows 10 lab at `127.0.0.1:13389` with the bundled linked worker
(SHA-256
`740c15bc6f5107658a0990a154141536ab2dbe20abff6947bf978c32c2dff582`) and the
older linked worker without `browserSpool` (SHA-256
`db55bc27c306c25571a3006fd77d05d687d1f0b87a5f9f8ef5ba43fe377ad99c`). Evidence:
`build/print09-win-probe.log` (mirrored as `.json`), probe SHA-256
`3c6900f6595138739523364ae1c37dcfcebc456c5feed87ffa9695331a98abd0`, all nine
checks true.

| Scenario | Live result |
| --- | --- |
| Older worker lacking spool extension | The older worker reported `connectCore`, `verifiedPeer`, `fileService` and `printerCacheControl` true and `browserSpool` absent. Creation failed with `RDP_SETTING_NOT_IMPLEMENTED` before any certificate prompt; no notice or job existed; the configured host-printer fallback never spawned a broker; only the foreign sentinel remained in the runtime root. |
| Strict certificate refusal | With both spool and host-printer fallback configured, strict policy failed with `RDP_CERTIFICATE_REJECTED` without a prompt; zero notices/jobs, no worker/broker processes, no runtime left except the foreign sentinel. |
| Per-job quota | Policy `maxJobBytes=4096`, `maxTotalBytes=4 MiB`; a real 24-page print was refused with zero notices, zero jobs and a still-connected session; runtime cleanup kept only the sentinel. |
| Session total quota | Policy `maxJobBytes=200000`, `maxTotalBytes=250000`. First job produced one 157,670-byte PDF, one notice and one matching locator; a full repeated download had the same SHA-256. A second real print was refused with notices still 1/jobs still 1, connection alive and no truncated job or extra notice. |
| Shared file entry quota | Files policy `maxEntries=2`; one ordinary 64-byte seed entry plus one completed 157,670-byte PDF filled the sandbox. A second print was refused with notices 1/jobs 1, the seed downloaded intact, and the first PDF downloaded completely. |
| Shared file byte quota | Files policy `maxTotalBytes=200000`; one 60,000-byte ordinary seed entry left insufficient shared bytes for the PDF print. The print produced zero notices/jobs while the session stayed connected and the seed downloaded intact (60,000 bytes). |
| Paused control WebSocket | Through HTTP/WS `createSessionServer`, the control socket was paused while a real print completed. `/print-jobs` listed exactly one job; destroying and reattaching control produced zero replayed ready notices; HTTP download returned the complete 157,670-byte PDF; `DELETE` returned 200 and runtime cleanup kept only the sentinel. |
| Kill worker during write | The worker was hard-killed after its private `.uploads` spool draft was observed open for an in-flight remote print (observed 5.2 s after task launch, 0 bytes committed at that instant; the remote print was still running). No notice or job was published; stale job listing failed (`FILES_NOT_CONNECTED`); manager cleanup removed only the owned worker runtime and preserved the sentinel; host worker/broker counts were 0. |
| Kill worker after close | Completed 157,670-byte PDF downloaded and closed; worker hard-killed; the old locator was rejected with `FILE_NOT_FOUND` and 0 bytes; exactly one notice remained; cleanup removed only the owned runtime and preserved the sentinel; host worker/broker counts were 0. |

Every live scenario used a fresh private runtime root containing a foreign
`preserve.txt` sentinel. After all scenarios the host had no `rdp-worker` or
`rdp-print-broker` processes, no local `print09-*` temporary roots, and the
Windows guest had no `bridge-print09-*` scheduled tasks, `print09-*` processes
or files, or redirected `Virtual*` printers.

## Workspace verification

Full Windows workspace `pnpm check` completed with exit 0: **1,417 passed /
303 explicitly skipped / 0 failed / 0 cancelled** across 1,720 tests
(`build/iteration-536-pnpm-check.log`).

PRINT-09 is closed for the named local native and live Windows 10
browser-spool profile. CUPS/Winspool live matrices, physical devices,
Windows Server/driver comparisons (PRINT-03..07) and hardware-dependent
device gates remain separate. Existing combined-load limitations for
SYS-01/GFX-04/SYS-02/SYS-06/SYS-07 are unchanged.
