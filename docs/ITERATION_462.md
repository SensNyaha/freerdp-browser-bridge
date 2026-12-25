# Iteration 462 — browser-spool virtual printer

Work remains on `feature/browser-spool-printer`. Product manifests stay
**0.7.0**; the virtual printer is unreleased and no physical printing,
host queue or print helper is opened by this backend.

## Implementation

- `BrowserSpoolBackend` stores completed print jobs in the session file
  service's private staging directory. Drafts are hidden from ordinary
  file views, completed jobs are immutable and only the authenticated
  session owner receives an opaque download locator.
- Private HELLO extension bit 65536 requires bits 32768, 16384 and 1024.
- RWI1 kind 64 (`PrinterSpoolPrepare`) selects the virtual backend before
  connect; kind 65 (`PrinterJobReady`) carries the fixed 24-byte completion
  notice with a consecutive sequence, nonzero private file key and bounded
  size.
- File operation 13 (`open-spool`) admits only sealed print files and
  shares the existing bounded read/close-download transaction limit.
- Node adds the trusted `sessions.browserSpool` policy, `mode: "spool"`
  selection, the `printer.job.ready` control event, authenticated job
  listing and streaming download through `GET /v1/sessions/:id/print-jobs`
  and `GET /v1/sessions/:id/print-jobs/:jobId`.
- Tests cover the wire codecs, deployment policy admission, fake-worker
  session ownership, a synthetic framed child and the actual linked
  TLS worker in both host and spool modes.

[Wire and HTTP contracts](../PROTOCOL.md#virtual-printer-and-job-downloads-in-development),
[acceptance gates](V1_ACCEPTANCE_MATRIX.md#printer-redirection-and-spool-api).

## Verification

- Full Windows `pnpm check` (first combined run): version/readme/build/
  lint/format pass; `pnpm test` was terminated by the 600-second tool
  timeout after passing all tests executed up to that point. Retained
  log: `build/current-validation/iteration-462-pnpm-check.log`.
- Separate full `pnpm test`: **1348 passed / 1 failed / 269 skipped**.
  The single failure is `Edge reference opus viewer` in
  `tests/integration/pcm-viewer.test.mjs` — a transient `page.goto`
  3000 ms Edge navigation timeout, unrelated to browser-spool changes.
  Retained log: `build/current-validation/iteration-462-pnpm-test.log`.
- Unchanged focused repeat of the failing file: **2/2 passed**, including
  the exact failing opus profile. Retained log:
  `build/current-validation/iteration-462-pcm-viewer-repeat.log`.
- Native MSVC foundation CTest: **32/32 passed**.
- Native MSVC linked FreeRDP 3.32.1 CTest: **50/50 passed**.
- Focused browser-spool JS tests: **7/7 passed**.
- Linked printer-cache session tests (host and spool modes, actual TLS
  worker): **6/6 passed**.
- `git diff --check`: passed.

## Open gates

- PRINT-07 through PRINT-09 remain open: live Windows generic-driver
  printing, download/ownership edge cases, quota/disk-full limits and
  crash recovery, strict-certificate refusal and older-worker refusal
  without host-printing fallback.
- GCC 8.3 linked verification for this block is not yet recorded;
  compiler and platform acceptance stay separate per
  [compiler support](COMPILER_SUPPORT.md).
