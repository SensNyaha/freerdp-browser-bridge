# Iteration 460 — owner-thread printer resource publication

Work remains on `feature/host-printer-cache`; the latest public release and all
product manifests remain **0.7.0**. This block adds a coalesced, nonblocking
resource-sample request through the worker-owned RDPDR printer registration.
The dispatch owner thread reads a fixed scalar-only backend snapshot and
publishes it with a monotonic sequence. Winspool implements the snapshot using
its existing helper/process and retained-job counters. The backend is not
sampled from the session or RDP callback thread.

## Verification

- MSVC focused `host-printer-dispatch-tests`: **1/1 passed**.
- Full linked Windows native CTest: **49/49 passed**.
- GCC 8.3.0 focused `host-printer-dispatch-tests`: **1/1 passed**.
- Full Windows `pnpm check`: **1339 passed / 268 skipped / 0 failed**.
- `git diff --check`: passed.

The regression verifies coalescing, owner-thread sampling, scalar publication,
sequence advancement and refusal after dispatch shutdown. This is native
publication plumbing only. It is not connected to Node/session resource policy
or public metrics, and it does not advertise printer support. Connected RDPDR
print-job execution, successful OS spooling, post-crash cancellation, actual
Astra/RED OS printer acceptance and Windows generic-driver compatibility remain
open.
