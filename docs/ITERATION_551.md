# Iteration 551 - Physical removable flash-volume RDPDR host-drive verification

Follow-up to [Iteration 550](ITERATION_550.md) on `feature/host-drive-rdpdr`.
The workspace remains **0.8.0**; immutable `v0.8.0` and published artifacts are
unchanged. No product source changed in this iteration.

## Physical flash profile

The user attached a physical USB flash drive to the Windows client host:

- `DiskDrive`: `JetFlash Transcend 32GB USB Device`
  (`USBSTOR\DISK&VEN_JETFLASH&PROD_TRANSCEND_32GB&REV_1100\CCVP3P4ZFDRJBLBV&0`),
  USB `VID_8564&PID_1000`;
- volume `F:`: NTFS, removable, 32 GB class, health already reported
  `Warning` / `Full Repair Needed` before the run; it was not repaired,
  formatted or otherwise altered, and no host USB driver was installed;
- client build: the same bundled worker from Iteration 550, `rdp-worker.exe`
  SHA-256 `32cc74dc3cc0c9db9957dd7bc6b0bd8241b39628c49a1dbd7fa19dc01e4eb4d4`,
  helper `rdp-runtime-directory.exe` SHA-256
  `67c6a2e99a7c979c33a93953edca3987f489dcddafb9c99d00ab41edbf429387`;
- target: Windows Server 2022 Standard Evaluation (`10.0.20348`) VM
  `win-server-2022-gateway` at `127.0.0.1:15389`, certificate fingerprint
  `sha256:0fc621e537e72a1fd99f3e60fe148b93630418b47806233b6ccee992cbcb0a11`.

The trusted `SessionManagerOptions.hostDrives.allow` policy selected the actual
volume root `F:\` as alias `Flash`; session JSON carried only
`source: { kind: 'host-drive' }`. A uniquely named test directory
`bridge-hd-<hex>` with seed files was created on the flash for the run and was
removed afterward. The remote interactive PowerShell task ran inside the actual
RDP session and accessed `\\tsclient\Flash\<test-dir>`.

## Results (`build/host-drive-flash-live.json`)

| Scenario | Result |
| --- | --- |
| Writable volume root (`F:\`) | Connected through schema 24 and listed the physical volume root (test directory visible); remote read seed bytes matched exactly; remote created/wrote 44 binary bytes, renamed the file, created a directory and inner text, verified exact readback; host observed every write/rename/directory/delete on the flash; session closed cleanly and runtime was empty. |
| Read-only policy on the same physical volume | Connected with policy `readOnly: true`; remote read the intact seed, but create-write, open-for-write and delete attempts on the flash all returned Win32 error **5**; host confirmed no `readonly-denied` file and seed byte-identical. |
| Path/secret disclosure | `secretLeaked=false`, `pathLeaked=false` across logs/events/snapshot/scenario for the full host test path; no credential was written to the flash or remote task script. |
| Cleanup | `flashTestDirRemoved=true`; no `bridge-hd-*`/`bridge-host-*` leftovers on `F:\`; remote scheduled task/script/result removed; runtime empty; the Server 2022 VM was saved (`VMState="saved"`). |

This closes the physical removable-volume Windows RDPDR host-drive profile:
flash storage is redirected directly by RDPDR from the policy-selected drive
root without WinUSB/URBDRC or host driver installation. Linux/GCC 8.3 host-drive
compilation/live checks and active-medium removal/reinsertion during an ongoing
RDPDR session remain outside this named profile; follow-up
[Iteration 552](ITERATION_552.md) closes the Linux/GCC 8.3 compile and live
Astra profile, while active-medium removal and raw URBDRC DEVICE-03 gates
remain open.

## Evidence

- `build/host-drive-flash-live.json` (schema 1, `ok=true`)
- `build/host-drive-flash-live.log`
- Ignored harness helpers: `build/current-validation/host_drive_flash_live.mjs`,
  `host_drive_flash_remote.ps1`
- Prior source/full-check evidence: [Iteration 550](ITERATION_550.md)
