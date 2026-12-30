# Iteration 555 - Host-drive edge hardening and proof correction

Follow-up to [Iteration 554](ITERATION_554.md) on
`feature/host-drive-rdpdr` at commit `70ed662`. The workspace remains
**0.8.0**; immutable `v0.8.0` and published artifacts are unchanged. No lab VM
or physical device state was changed.

## Fixes

- **FILE-02 test-code UB:** `get_little()` in
  `native/files/host_drive_tests.cpp` now accumulates and returns `uint64_t`
  with a count guard (`<= 8`), removing the shift-by-32+ undefined behavior
  when asserting 64-bit RDPDR standard information fields.
- **FILE-06 full-cache refresh boundary:** `HostDriveShare::list()` now uses
  two-phase refresh. Phase 1 matches existing child identities, replaces the
  directory child map, and prunes disconnected stale records; Phase 2 registers
  new/replaced entries into the reclaimed capacity. A full cache therefore
  handles host-side delete-plus-create and same-name replacement identity in a
  single refresh without `StoreStatus::limit`. Added regression covering both
  cases while the cache is full.
- **FILE-03 rollback failure visibility:** Host entry creation rollback now
  returns `StoreStatus::retained` when physical removal fails instead of
  silently returning the original error; child-cache and listing invalidation
  still occur so the residual object is not hidden. Protocol documentation
  records the uncertain retained state.
- **FILE-09 timestamp-preservation failure behavior:** preserve/resume timestamp
  capture failure now aborts the operation before performing I/O; restoration
  failure after completed read/write/append returns retryable
  `StoreStatus::io` with the completed byte count, and resize reports `io`.
  Windows `basic_from_handle()` now returns `FileBasicResult` carrying the real
  `GetFileInformationByHandleEx` error status, and both `File::basic()` and
  `SafeRoot::stat_host()` propagate it instead of returning success with empty
  times. Added a read-only-share restore-failure regression producing `io`
  while returning the completed bytes. Behavior is documented in `PROTOCOL.md`.
- **Proof correction:** the Iteration 554 host-drive native count omitted the
  renamed-handle reopen-refusal test from its filter. At `70ed662` the correct
  focused count is **10 cases / 167 assertions** on Windows and **10 cases /
  165 assertions** on Linux/GCC 8.3; Iteration 554 now records the corrected
  numbers. After Iteration 555 regressions the totals are **12 cases / 187
  assertions** on Windows and **12 cases / 185 assertions** on Linux/GCC 8.3.

## Verification

- MSVC foundation build + CTest: **36/36** passed (`build/iter555-foundation.log`).
- Windows bundled linked build + CTest: **56/56** passed (`build/iter555-bundled.log`).
- GCC 8.3.0 offline container linked build + CTest: **57/57** passed
  (`build/iter555-gcc83.log`), host-drive focused **12 cases / 185 assertions**.
- Host-drive focused MSVC tests: **12 cases / 187 assertions**.
- Full `pnpm check`: **1,434 passed / 303 skipped / 0 failed / 0 cancelled**
  (1,737 total, 747.213 s; build, lint, format and tests included;
  `build/iter555-check.log`).

## Remaining boundaries

The previously recorded remaining boundaries are unchanged: raw URBDRC
DEVICE-03 hardware, physical smartcard/serial/parallel/touch/printer gates and
wider live/performance/soak profiles remain open. USB audit fixes remain on the
preserved stacked backup branch `backup/host-drive-rdpdr-with-usb` (`f599be9`)
for future porting to `feature/device-03-usb-urbdrc`.
