# Iteration 528 - Printer job download and ownership verification (PRINT-08)

Verification work on `feature/print-08-job-download-ownership` (base `master`
`0ba1f67`). No product, native or wire source changed; ignored lab helpers,
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged. Printer redirection remains opt-in/experimental outside the
0.8.0 capability claims.

## Live HTTP/WebSocket ownership probe

A fresh Windows 10 lab session used `createSessionServer` with the bundled
linked worker, trusted `browserSpool` policy (`Virtual`, driver
`Microsoft Print To PDF`, 4 MiB per job / 16 MiB total) and exact
`allowedOrigins`. The control WebSocket accepted only the exact lab certificate
prompt (`sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4`).
The remote application printed a 24-page fixed document through the redirected
default printer on RDPDR port `TS001`.

| Requirement | Live result |
| --- | --- |
| Exactly one `printer.job.ready` per completed job | Exactly one control event was observed for the completed job (`size: 157638`); the initial job list was empty before printing. |
| Control disconnect/reattach | The original control WebSocket closed, a new control attach token was minted and a new control socket opened; the existing job remained listed exactly once. |
| List jobs and download twice | `/print-jobs` returned the single opaque job with matching `jobId` and size. After control reattach, one complete download returned the full 157,638-byte `%PDF-` output and a second complete download returned byte-identical output. |
| Second download while active and abort mid-stream | A first download was left paused with the server response open; a concurrent restricted download received HTTP 429 with `FILE_BUSY`. Destroying the first connection aborted it mid-stream and released the transaction; a fresh complete download then returned 200 with the exact 157,638 bytes, followed by the matching second download. |
| Other sessions/principals | The same locator under another session id returned 404; the same locator with a different authenticated principal returned 404. |
| HEAD and ranges | `HEAD` on the job locator returned 404; a `Range` request returned 400; neither exposed content. |
| Unfinished jobs and drive/ordinary-file browsing | Native spool tests cover cancellation of unfinished jobs with no ready event, private drafts not readable/published/substituted through uploads, and sealed-file access only after completion. In the live probe the ordinary files route returned 501 without the job id/content and the job locator supplied as a file id returned 501 without PDF output. |
| Post-close downloads | After deleting the session, the job locator returned 404 without PDF content. |
| Cleanup | Session close produced an empty runtime and no lab process/task artifacts (`leftover: 0`). |

Evidence: `build/print08-live-probe.log` (all checks true, scalar statuses,
job size/hash/header; exact credential absent from printed outcome by
construction).

## Local/linked verification retained

- `tests/integration/browser-spool.test.mjs` (4/4) covers policy alias
  isolation, one active transaction/`FILE_BUSY`, duplicate/oversized event
  refusal, control event delivery, authenticated HTTP listing/download bytes,
  other-session/principal, range/HEAD, post-delete refusal, and framed-child
  preparation/notice/download/drain.
- `browser-spool-tests` native suite (118 assertions / 7 cases) covers bounded
  commit, cancellation/no ready event, job/total quotas before another write,
  retained-job bounds, shared session quota/no partial jobs, private draft
  isolation and synthetic RDPDR IRP-to-sealed-download separation.
- `printer-rdpdr-device-tests` and `browser-spool-tests` passed on Windows MSVC
  and Linux GCC 8.3 in Iterations 525/527.

PRINT-08 is closed for the named local and live Windows 10 browser-spool
profile. CUPS/Winspool live matrices (PRINT-03/04), crash/cancel lifecycle
inside spool helpers (PRINT-05), physical devices (PRINT-06), broader Windows
Server versions/driver comparison (PRINT-07) and quota/disk-full/blocked-control
recovery/older-worker fallback (PRINT-09) remain open.

## Workspace verification

After Iterations 523-528, the full Windows workspace check completed with
exit 0: **1,412 passed / 299 explicitly skipped / 0 failed / 0 cancelled**
across 1,711 tests (`build/iteration-528-pnpm-check.log`). Tracked product and
native sources were unchanged by these iterations.
