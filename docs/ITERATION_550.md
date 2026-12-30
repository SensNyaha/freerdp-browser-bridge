# Iteration 550 - Policy-gated RDPDR host-drive redirection (driver-free flash volumes)

Development work on `feature/host-drive-rdpdr` (base `f69fcdf`, containing
unmerged USB groundwork). The workspace remains **0.8.0**; immutable `v0.8.0`
and published artifacts are unchanged. This iteration replaces driver-dependent
WinUSB handling for flash storage with mstsc-style RDPDR drive redirection for
policy-allowlisted host directories or removable-volume roots. It does not
install host USB drivers and does not use URBDRC.

## Implemented contract

- Trusted deployment policy is `SessionManagerOptions.hostDrives.allow`, a
  bounded list of `{ name, path, readOnly? }` bindings (1..8 unique absolute
  host roots; paths at most 1024 UTF-8 bytes; no control characters, `.`/`..`
  components or symlink/junction roots; Windows requires drive-letter paths
  such as `E:\` or `E:\Folder`; Linux requires an absolute path). Aliases,
  DOS names and paths must be unique. Policy snapshots and descriptor objects
  are immutable.
- Session JSON may select only an alias through
  `redirection.drives: [{ name, source: { kind: 'host-drive' }, readOnly? }]`.
  `SessionConfigPolicy.hostDriveNames` enforces the allowlist. Unknown or
  duplicate aliases, raw paths and `host-path` sources are refused before
  worker allocation. Effective read-only is the OR of trusted policy and the
  session request. Host drives require the worker's existing `managedDrives`
  capability and do not require `filesPolicy` unless sandbox drives are also
  selected.
- Resolved descriptors travel only through private IPC. Private CONFIGURE
  **schema 24** retains the schema-23 gateway/auth/USB tail and appends a
  big-endian u16 host-drive count (**1..8**) and each alias (u16-length ASCII),
  UTF-8 path (u16-length), read-only byte and zero padding byte. Duplicate
  aliases/DOS names/paths, malformed tails, trailing bytes and payloads over
  the existing 16384-byte limit are refused. Schemas 1..23 remain unchanged.
  Host paths never enter argv, environment, FreeRDP settings, public
  snapshots, events, logs, errors or metrics.
- The worker opens each selected root before acknowledging CONFIGURE; failure
  returns stable Error code **12**, mapped by Node to
  `RDP_SETTING_NOT_IMPLEMENTED` without echoing the path. Reconnect and SSH
  jump with selected host drives are refused explicitly.
- The native `DriveShare`/`DriveFile` interfaces now support both
  `SandboxDriveShare` adapters and `HostDriveShare` over a policy-selected
  root. The host backend performs handle-relative traversal with reparse
  refusal on Windows and `openat2` beneath/no-symlink/no-xdev traversal on
  Linux, implements bounded CRUD, list, rename, metadata, volume queries and
  read-only enforcement, does not repair or impose private ACLs on the host
  root, caps cached records, and keeps host paths out of the wire/errors.
  Inaccessible hidden volume metadata entries (for example a protected
  `System Volume Information`) are skipped from listings rather than hiding
  the rest of the share.

## Live Windows Server 2022 evidence

Named profile:

- client build: Windows x64 bundled `rdp-worker.exe` SHA-256
  `32cc74dc3cc0c9db9957dd7bc6b0bd8241b39628c49a1dbd7fa19dc01e4eb4d4`
  and helper `rdp-runtime-directory.exe` SHA-256
  `67c6a2e99a7c979c33a93953edca3987f489dcddafb9c99d00ab41edbf429387`;
- target: Windows Server 2022 Standard Evaluation (`10.0.20348`) VM
  `win-server-2022-gateway` at `127.0.0.1:15389`, certificate fingerprint
  `sha256:0fc621e537e72a1fd99f3e60fe148b93630418b47806233b6ccee992cbcb0a11`;
- host binding: trusted `hostDrives.allow` alias `Flash` over a temporary host
  directory; credentials were read only from Git-ignored `.local-tests/` and
  `build/host-drive-live.json` records `secretLeaked=false` and
  `pathLeaked=false`;
- remote application: an owned PowerShell task running in the interactive RDP
  session (WinRM session 0 cannot see `\\tsclient`), checking actual redirected
  drive behavior. The temporary task/script/result files were removed and the
  VM was saved (`VMState="saved"`) after the run.

`build/host-drive-live.json` (schema 1) records:

| Scenario | Result |
| --- | --- |
| Writable host directory | Connected via schema 24; remote application listed the share, read the pre-existing binary byte-for-byte, created/wrote a 44-byte binary, renamed it, created a directory and file, read exact text, then removed file/directory. Host filesystem observed each create/write/rename/delete; session closed cleanly; runtime empty. |
| Read-only policy | Connected with session request `readOnly: false` against policy `readOnly: true`; remote read intact seed, but create-write and open-for-write both denied with Win32 error **5**; no host write occurred. |
| Missing host path | Refused `RDP_SETTING_NOT_IMPLEMENTED` before certificate prompt with no worker/runtime residue. |

**Scope limit:** no physical removable USB volume was attached during this
run, so live evidence uses a trusted host directory rather than a real `E:\`
FAT/exFAT flash volume and does not cover medium removal/reinsertion during an
active RDPDR session. The same `SafeRoot::open_host` path accepts Windows drive
roots (`E:\`) and Linux absolute roots, but that physical-volume live profile
and a GCC 8.3/Linux linked worker run remain open. Follow-up
[Iteration 551](ITERATION_551.md) verifies the actual physical removable NTFS
volume root (`F:\`) on Windows; medium removal/reinsertion and Linux/GCC 8.3
remain open.

## Checks and remaining gaps

- MSVC foundation build/CTest: **36/36** passed; bundled build/CTest:
  **56/56** passed (includes the new host-drive backend, schema-24 IPC and
  worker compile/link).
- Focused Node tests: `tests/unit/host-drives.test.mjs` **7/7**;
  `tests/integration/host-drives-config.test.mjs` **1/1** against foundation
  and linked bundled workers; existing host USB/managed-drive focused suites
  remain green (combined **22/22**).
- Full `pnpm check`: **1,444 passed / 303 skipped / 0 failed / 0 cancelled**
  (1,747 total, 703.671 s; build, lint, format and all tests included;
  `build/hostdrive-check.log`).
- Physical removable flash-volume root live CRUD/read-only/removal tests,
  Linux/GCC 8.3 build and live host-drive acceptance, and broader host-drive
  resource/soak coverage remain open. DEVICE-03 remains open for raw URBDRC
  transfers/hotplug acceptance; USB hotplug build evidence is recorded in the
  [Iteration 548 addendum](ITERATION_548.md#follow-up-windows-libusb-hotplug-build-f69fcdf).

## Evidence

- `build/host-drive-live.json`
- `build/hostdrive-foundation-build.log`
- `build/hostdrive-bundled-build.log`
- Ignored lab harness helpers under `build/current-validation/`:
  `host_drive_live.mjs`, `host_drive_remote.ps1`.
- New source/tests: `native/files/host_drive.{hpp,cpp}`,
  `native/files/host_drive_tests.cpp`, `packages/protocol/src/host-drives.ts`,
  `packages/node-bridge/src/host-drives.ts`, `tests/unit/host-drives.test.mjs`,
  `tests/integration/host-drives-config.test.mjs`.
