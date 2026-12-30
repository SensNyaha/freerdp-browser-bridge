# Iteration 553 - Active flash removal and same-session RDPDR recovery

Follow-up to [Iterations 550](ITERATION_550.md),
[551](ITERATION_551.md) and [552](ITERATION_552.md) on
`feature/host-drive-rdpdr`. The workspace remains **0.8.0**; immutable
`v0.8.0` and published artifacts are unchanged.

## Finding

The first physical removal probe (before the fix) showed that while the flash
volume was absent, remote list/read/write failed with Win32 errors
`5377`/`1167`/`5`, and the RDP session then failed with `RDP_DISCONNECTED`.
The trigger was the host-drive backend returning `DriveStatus::unavailable` on
volume/IO errors: RDPDR maps that to `STATUS_DEVICE_NOT_READY`, which its
device adapter treats as terminal (`Device::fail()` + `DriveSession::retire()`),
retiring the RDPDR provider for the whole session.

## Fix

- `native/files/safe_root.cpp` maps Windows removable-medium errors
  (`ERROR_DEVICE_NOT_CONNECTED`, `ERROR_NOT_READY`,
  `ERROR_NO_MEDIA_IN_DRIVE`, `ERROR_INVALID_HANDLE`) and Linux
  `ENODEV`/`ENOMEDIUM` to internal `Status::unavailable`.
- `native/files/host_drive.cpp` maps that transient host-volume loss to
  retryable `Status::io`/`StoreStatus::io` (`DriveStatus::io` on volume query)
  instead of terminal `device_not_ready`. A transient missing/unavailable
  drive no longer retires the whole RDPDR session or sibling drives.
- `HostDriveState::ensure_root_locked()` is invoked under the state mutex
  before host-drive operations. When the existing root handle is invalid it
  reopens the **trusted policy path** only; the reopened root must have the
  same recorded volume/root identity (`FileIdentity`), otherwise it returns
  retryable I/O and refuses to expose a different medium under the same drive
  letter. Same-volume reinsertion therefore resumes the existing share and
  cached identity checks remain valid.
- GCC 8.3.0 linked rebuild and tests were rerun after the change: host-drive
  filter **3 cases / 40 assertions**, linked CTest **57/57**
  (`build/flash-remove-gcc83-build.log`, `build/flash-remove-gcc83-test.log`).
- Windows MSVC foundation CTest **36/36** and bundled CTest **56/56** passed
  (`build/flash-remove-foundation-build.log`,
  `build/flash-remove-bundled-build.log`).

## Live Windows Server 2022 physical flash matrix

Profile: physical JetFlash Transcend 32GB USB drive, removable NTFS volume
`F:` (same device and Server 2022 target/fingerprint as Iterations 550/551),
trusted `hostDrives.allow` alias over `F:\`, bundled worker with the fix.
The user physically unplugged the drive during an active RDPDR session and
reinserted it into the same port. Evidence:
`build/host-drive-remove-live.json` (schema 1, `ok=true`),
`build/host-drive-remove-live.log`.

| Phase | Result |
| --- | --- |
| Before removal | Connected schema 24; remote listed/read the seed file and wrote `probe-before.txt` successfully. |
| During physical absence | Host saw `F:` gone. Remote list failed (5377), read and write failed (31); the RDP session stayed **connected**, worker remained alive, and no `RDP_DISCONNECTED` event occurred. |
| Reinsertion into same active session | Host saw the seed readable again; remote listed the root, read the original seed exactly, and wrote a new probe file successfully **without a new RDP session**. Session still `connected`. |
| Clean close and fresh session | Original session closed `closed` with empty runtime; a subsequent fresh session connected and completed the probe again, then closed cleanly. |
| Cleanup | Test directory removed from `F:\`, no flash leftovers, runtime empty, `secretLeaked=false`, Server 2022 VM saved (`VMState="saved"`). |

## Checks and remaining gaps

- Full `pnpm check`: **1,444 passed / 303 skipped / 0 failed / 0 cancelled**
  (1,747 total, 768.885 s; build, lint, format and all tests included;
  `build/flash-remove-check.log`).
- This closes the active removable-medium removal/reinsertion scope for the
  named Windows physical NTFS host-drive profile. Raw URBDRC DEVICE-03
  (non-control endpoints, two supported devices, active URBDRC hotplug) and
  physical printer/smartcard/serial/touch gates remain hardware-dependent and
  open.
