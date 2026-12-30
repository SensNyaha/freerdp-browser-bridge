# Iteration 554 - Host-drive audit hardening and clean branch extraction

Follow-up audit hardening for the external review of `feature/host-drive-rdpdr`
at `94b14a5`. The workspace remains **0.8.0**; immutable `v0.8.0` and published
artifacts are unchanged. No RDP lab VM or physical device state was changed in
this iteration.

## Branch separation (REL-01)

The earlier host-drive commits were stacked on the unmerged USB/URBDRC commits
`0c2c08d`, `02f180e` and `f69fcdf`. `feature/host-drive-rdpdr` is now
reconstructed from `master` `291bb84` with only the driver-free RDPDR host-drive
feature, its tests and documentation. The old stacked tip is preserved at
`backup/host-drive-rdpdr-with-usb` (`f599be9`), including the USB audit fixes;
`feature/device-03-usb-urbdrc` remains separate and unmerged.

This clean branch has no URBDRC source, dynamic-channel registration, host-USB
policy/API or USB wire schema. CONFIGURE schema 23 is reserved/unsupported here;
schema 24 retains the exact host-drive-only wire layout with a zero USB count
field so previously recorded zero-USB host-drive configurations remain
compatible.

## Findings addressed

- **FILE-01:** Renamed handles now erase the handle when reopening the backing
  object fails instead of leaving a ready handle with a null file/directory.
  Added a failing-reopen regression covering both the renamed handle and an
  unaffected sibling.
- **FILE-02:** Host directory listing now computes `FilePage::next` when more
  entries remain after the requested page. Added real `rdpdr::Wire` filtered
  continuation coverage and 63/64/65/128/129-entry pagination boundaries.
- **FILE-03:** Host entry creation prechecks the bounded record limit and rolls
  back the physical file/directory if metadata/registration fails. Added the
  inventory-limit no-physical-leftover regression.
- **FILE-04:** Cached records are keyed on `FileIdentity`; replacing a name with
  a different object allocates a fresh internal ID and removes the stale record
  subtree while open native handles remain valid. Added replacement coverage.
- **FILE-05:** Metadata read errors map to retryable/appropriate non-terminal
  statuses, identity/kind mismatch maps to `missing`, and no host-drive path
  emits `StoreStatus::retained`/terminal `device_not_ready` for metadata errors.
- **FILE-06:** Directory refresh prunes unreachable records after replacing the
  child map; bounded cache pressure also reclaims unreachable records.
- **FILE-07:** Windows `NameLess` returns strict equivalence (`false` both ways)
  for `CSTR_EQUAL`, so case variants share one cached identity instead of
  becoming distinct keys.
- **FILE-08:** Host volume size queries use the held root handle:
  `NtQueryVolumeInformationFile(FileFsFullSizeInformation)` on Windows and
  `fstatvfs` on Linux, with checked multiplication and availability clamping.
- **FILE-09:** RDPDR preserve/resume semantics now preserve access/write times
  across read/write/resize. Windows restores through a separate identity-checked
  attribute handle (avoiding the same-handle timestamp-update suppression);
  Linux uses `futimens`. Platform limits (host-managed creation/change times
  and deferred last-write visibility) are documented in `PROTOCOL.md`.
- **IPC-01:** Added optional fixed HELLO extension schema 2 with bit 0
  `hostDrives`, advertised only when the worker links the user-mode RDPDR host
  drive path, requiring `connectCore` and schema-1 `managedDrives`. Node gates
  host-drive selection on this explicit capability, so older schema-22 workers
  that advertise only `managedDrives` are refused before CONFIGURE/SECRET.
  Older Node readers reject the extra extension block and must upgrade with the
  worker.
- **IPC-02:** Aligned validation across Node policy, TypeScript protocol and the
  C++ decoder: absolute path formats, control-character rejection, `.`/`..`
  component refusal, case-insensitive path/alias uniqueness with a shared
  simple Unicode folding range, combined DOS-name uniqueness across managed and
  host drives, and the combined 32-share RDPDR ceiling. Added TypeScript,
  Node and native decoder regressions.
- **USB-01:** Empty optional redirection collections (`usb: []`, etc.) are
  ignored by `selectManagedDrives()` instead of being rejected; non-empty
  unsupported collections still fail. Added unit coverage.
- **USB-02/USB-03/TEST-02/TEST-03 (preserved stacked backup):** The in-process
  USB lease scope is documented as per `SessionManager` instance, Windows
  preflight claim/release behavior and release-result checking are aligned with
  protocol text, the adapter integration test forces actual CONFIGURE rather
  than an early `selectManagedDrives` refusal, and USB binding-failure tests
  retry the same alias to prove lease release. USB-01 and shared validation
  fixes are also present on the clean branch.
- **DOC-01:** Corrected the TODO top summary to state that the physical flash
  profile is verified (Iterations 551/553) rather than open.

## Verification

- MSVC foundation build + CTest: **36/36** passed (`build/clean-foundation.log`).
- Windows bundled linked build + CTest: **56/56** passed (`build/clean-bundled.log`).
- GCC 8.3.0 offline container linked build + CTest: **57/57** passed
  (`build/clean-gcc83.log`).
- Host-drive focused native tests: **10 cases / 167 assertions** on Windows and
  **10 cases / 165 assertions** on Linux/GCC 8.3 (including the renamed-handle
  reopen refusal regression; corrected from the earlier count that omitted it).
- Focused host-drive, managed-drive-selection, config, protocol and native
  worker capability/refusal Node tests pass on foundation and bundled workers,
  including schema-2 capability decode and bundled-worker CONFIGURE refusal.
- Full `pnpm check`: **1,434 passed / 303 skipped / 0 failed / 0 cancelled**
  (1,737 total, 758.014 s; build, lint, format and tests included;
  `build/audit-hardening-check.log`).

## Remaining boundaries

Raw URBDRC DEVICE-03 hardware, physical smartcard/serial/parallel/touch/printer
gates, wider live/performance/soak profiles and other V1_ACCEPTANCE_MATRIX
items remain open. This iteration closes the host-drive/files audit findings and
branch-separation blocker for the named host-drive profiles only.
