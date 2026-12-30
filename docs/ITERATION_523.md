# Iteration 523 - Managed-file quota boundary verification (FILE-01)

Verification work on `feature/file-01-quota-boundaries` (base `master`
`ebe96c8`). No product, native or wire source changed; ignored lab/test logs
and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Coverage

| Requirement | Verification |
| --- | --- |
| Per-file limits below, at and one byte above | Real HTTP/native fixture with an 8-byte file limit accepts 7 and 8 bytes and refuses 9 bytes before native mutation. |
| Per-session limits below, at and one byte above | The same fixture with a 12-byte total limit accepts 11 and 12 committed bytes and refuses the next byte; every committed file remains byte-for-byte readable. |
| Duplicate-name refusal and replacement policy | Duplicate upload returns 409 `FILE_EXISTS` without changing the destination; explicit DELETE returns 204, the former locator returns 404, and a fresh upload under the old name receives a new opaque locator. |
| Concurrent uploads | A second operation during an admitted upload returns 429 `FILE_BUSY` without dispatching another native upload; a session transfer is exclusive. |
| Cancellation and staged quota return | A peer disconnect and an oversized chunked upload both abort the unpublished native upload, leave the listing empty and allow the full quota to be used again. A stalled upload times out with `FILE_TIMEOUT` and removes its temporary entry. |
| Quota return after success, refusal and worker termination | Delete-then-replace and refused-over-limit paths leave exact usage; after a worker is terminated with staged data, the shared runtime is reclaimed and a replacement session with the same single-session capacity starts with an empty quota ledger. |
| Linked RDPDR quota | The linked pinned FreeRDP 3.32.1 RDPDR test fills a managed file to its exact per-file limit, receives `STATUS_DISK_FULL` with zero bytes written on the next byte, overwrites without growth, and verifies a second file cannot grow while the shared session quota is full until the first file is truncated by one byte. |
| Native quota reservation rules | Native tests cover exact entry/byte boundaries, reservation before growth, settling only verified partial IO/shrink, conservative retention on lost results, retirement without replacement, moved reservations, overflow refusal and concurrent producers attempting to double-spend capacity. |

The linked RDPDR tests use the actual pinned FreeRDP client channel with a
simulated SVC peer; actual remote CRUD is covered separately by FILE-03
evidence. The HTTP tests use the actual native worker and native files with a
synthetic RDP connection state.

## Verification runs

| Check | Result | Evidence |
| --- | --- | --- |
| Unit synthetic file backend/quota ownership (`tests/unit/managed-files.test.mjs`) | **14/14 passed** | `build/file01-unit.log` |
| Actual HTTP/native worker fixture (`tests/integration/files-api.test.mjs`, Windows bundled worker, framed IPC) | **12/12 passed** | `build/file01-files-api.log` |
| Linked Windows MSVC CTest `rdpdr-device-tests` and siblings | **3/3 passed**; `rdpdr-device-tests` 7,353 assertions / 32 cases | `build/file01-ctest-linked.log`, `build/file01-rdpdr-device-tests.log` |
| Foundation Windows `safe-root-tests`, `runtime-recovery-tests` | **passed**; 10,368 assertions / 88 cases and 66 assertions / 8 cases | `build/file01-safe-root-tests.log`, `build/file01-runtime-recovery-tests.log` |
| Linux GCC 8.3 linked CTest `rdpdr-device-tests` and foundation/recovery | **passed**; `rdpdr-device-tests` 7,461 assertions / 33 cases, `safe-root-tests` 9,645 assertions / 90 cases, recovery 70 assertions / 8 cases | `build/file01-ctest-gcc83.log`, `build/file01-gcc83-safe-root.log`, `build/file01-gcc83-rdpdr.log`, `build/file01-gcc83-recovery.log` |

These runs preserve the earlier Iteration 482/486/487 acceptance records and
confirm the same quota boundaries at current source HEAD. FILE-02 physical
disk-full behavior and FILE-04 transfer fairness remain separate gates.
