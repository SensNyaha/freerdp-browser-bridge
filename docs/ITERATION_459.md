# Iteration 459 — Winspool helper resource snapshot

Work remains on `feature/host-printer-cache`; product and native manifests stay
at **0.7.0**. Commit `f769709` adds an owner-thread snapshot for helper working
set and cumulative CPU while the helper is live, cumulative Job Object CPU
after it exits, an explicit sample error, and a count of retained jobs with
uncertain OS outcomes. The exact process handle is used for live measurements;
the Job Object preserves cumulative CPU after process exit. This snapshot is
backend-local and does not yet feed Node/session resource policy or public
metrics.

## Verification

- Windows Winspool private-pipe / Job Object / synthetic print API suite:
  **30/30 passed**. It includes a real Winspool refusal for a fresh nonexistent
  local queue without submitting a job.
- Linked Windows native CTest: **49/49 passed**.
- Edge viewer integration set: **24/24 passed**.
- Full Windows `pnpm check`: **1339 passed / 268 explicitly skipped / 0 failed**.
- The full check first exposed an ignored local `rdp-worker.runtime.json` whose
  worker hash predated a rebuilt `rdp-worker.exe`. The CMake
  `bridge-runtime-manifest` target regenerated the receipt; both worker and
  helper hashes then matched, and the affected viewer tests passed on repeat.

These checks do not accept connected RDP printer IRPs, successful OS spooling,
post-crash spool-job cancellation, Astra/RED OS printing, session-level helper
resource enforcement, or Windows generic-driver compatibility. Physical
printing remains unavailable until those gates pass.
