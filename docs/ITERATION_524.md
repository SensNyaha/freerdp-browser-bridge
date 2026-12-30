# Iteration 524 - Disk-full, partial-write and commit-failure verification (FILE-02)

Verification work on `feature/file-02-disk-full-verification` (base `master`
`c2f2703`). No product, native or wire source changed; ignored test logs and
documentation are added. The workspace remains **0.8.0**; published artifacts
and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged.

## Coverage

| Requirement | Verification |
| --- | --- |
| Forced short/partial writes | Linux `safe-root-tests` hidden `*disk-full*` controls settle every partial `write` result against the actual file size, keep reserved bytes at zero, reject publication before commit, and prove verified cleanup and quota release (102 assertions / 2 cases). Native quota unit cases cover reserve-before-growth, settle only verified partial IO/shrink, conservative retention after lost results, retirement and concurrent producers. |
| Real ENOSPC and quota exhaustion | Linux GCC 8.3 worker on a fresh 1 MiB tmpfs: twelve admitted HTTP uploads each receive native disk-full and public 507 `FILE_DISK_FULL`, staging and listings stay empty, confirmed successful native writes exceed the 8 MiB session quota (12,020,789 bytes) while physical free space reaches zero, and quota/space are refunded for fresh 64 KiB upload/download/delete and empty-runtime close. |
| Failure during final commit | The Windows linked HTTP fixture commits a 128 KiB destination, writes a complete 128 KiB replacement, receives native `commit` status `exists`, joins `abort`, preserves the original bytes and listing, and reuses the refunded quota for a fresh file (409 `FILE_EXISTS` / 413 at full quota). Linux `safe-root-tests` inject ENOSPC at `renameat2` and verify the old file, hidden staged entry, charged reservation until abort, then fresh publication. Windows SafeRoot covers an independent reader without delete sharing causing replacement refusal; Linux covers `renameat2` unavailable without copy/overwrite fallback. |
| Atomic visibility and stable errors | Failed uploads never appear in listings, present files remain byte-for-byte readable, stale locators return 404, native stage entries stay hidden until commit, and callers see stable `FILE_DISK_FULL` (507), `FILE_EXISTS` (409), `FILE_QUOTA_EXCEEDED` (413) or `FILE_FAILED` (502) envelopes without path/content leakage. |
| Retained/released reservations | Failed commit and ENOSPC keep usage/reservations bounded and explicitly charged until joined abort; successful abort releases them; a new upload reaches the exact quota. No replacement capacity is granted before cleanup completes. |
| Cleanup after restart | `runtime-recovery-tests` pass on Windows MSVC and Linux GCC 8.3 (8 cases; 66/70 assertions). `files-retirement.test.mjs` passes 3/3: capacity is released only after verified cleanup, unknown cleanup retains files and capacity, and a cohort mismatch retains files/capacity. Actual HTTP worker termination with staged data reclaims the runtime and admits a clean replacement session/ledger. |

Earlier accepted named OS profiles remain in [FILES.md](FILES.md): the real
Windows NTFS VHD/HTTP and installed Windows MSI LocalService full-volume
checks, the bounded Linux tmpfs framed/RWS1 checks, and the installed Astra
1.7.5 / RED OS 7.3 DEB/RPM full-volume and RDPDR exhaustion checks. Native
files production sources are unchanged since those public 0.6.0 acceptance
runs; current source logs confirm the native regression paths.

## Verification runs

| Check | Result | Evidence |
| --- | --- | --- |
| Current Windows HTTP/native worker fixture (`tests/integration/files-api.test.mjs`) | **12/12 passed** (commit refusal, exact quotas, cancellation, stalled upload, lost completion/worker termination) | `build/file01-files-api.log` |
| Current Windows linked CTest `rdpdr-device-tests` + siblings | **3/3 passed**; `rdpdr-device-tests` 7,353 assertions / 32 cases | `build/file01-ctest-linked.log`, `build/file01-rdpdr-device-tests.log` |
| Current Windows foundation `safe-root-tests` / `runtime-recovery-tests` | **passed**; 10,368 assertions / 88 cases and 66 assertions / 8 cases | `build/file01-safe-root-tests.log`, `build/file01-runtime-recovery-tests.log` |
| Current Windows `files-retirement.test.mjs` (`BRIDGE_FILE_TEST_BINARY_DIR=build/bundled`) | **3/3 passed** | `build/file02-files-retirement.log` |
| Linux GCC 8.3 linked `safe-root-tests` / `rdpdr-device-tests` / `runtime-recovery-tests` | **passed**; 9,645 assertions / 90 cases, 7,461 assertions / 33 cases, 70 assertions / 8 cases | `build/file01-ctest-gcc83.log`, `build/file01-gcc83-safe-root.log`, `build/file01-gcc83-rdpdr.log`, `build/file01-gcc83-recovery.log` |
| Linux GCC 8.3 bounded 256 KiB tmpfs hidden partial/ENOSPC tests | **passed**; 102 assertions / 2 cases | `build/file02-safe-root-disk-full.log` |
| Linux GCC 8.3 bounded 1 MiB tmpfs HTTP/native ENOSPC fixture, framed pipes | **passed**; 12 disk-full replies, 12,020,789 successful native write bytes across the 8,388,608-byte quota, zero free bytes at failures, fresh IO and clean close | `build/file02-linux-framed.log` |
| Linux GCC 8.3 bounded 1 MiB tmpfs HTTP fixture, RWS1 | Not rerun in the ad hoc host-mounted Node test container (Linux standalone packet addon unavailable); prior installed/public RWS1 acceptance retained in FILES.md | `build/file02-linux-framed.log` only for framed |

An initial ad hoc Linux run omitted the worker runtime manifest and was refused
by the fixture's managed-runtime-directory naming assertion; staging the actual
GCC 8.3 `rdp-worker.runtime.json` and recovery/check helpers from the same build
resolved it. That failed attempt is retained in local build logs and is not
counted as an acceptance result.

FILE-02 is closed for these named local/OS profiles. FILE-04 fairness,
complete resource/soak budgets and arbitrary server/device combinations remain
open.
