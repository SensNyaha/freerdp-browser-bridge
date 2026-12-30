# Iteration 552 - GCC 8.3 host-drive build and live Linux RDPDR verification

Follow-up to [Iterations 550](ITERATION_550.md) and
[551](ITERATION_551.md) on `feature/host-drive-rdpdr`. The workspace remains
**0.8.0**; immutable `v0.8.0` and published artifacts are unchanged.

## GCC 8.3.0 build and fix

The existing offline `freerdp-bridge-gcc83-tools:local` container
(`bridge-gcc83-linux-linked`, GCC 8.3.0 / glibc 2.28) rebuilt the branch's
linked `rdp-worker`, `safe-root-tests` and `ipc-tests` against the current
`/src` source mount. The first compile exposed GCC 8.3 scalar aggregate-return
warnings as errors in `native/files/safe_root.cpp` for
`HostStatResult`/`HostDirectoryResult`; all such returns now initialize every
aggregate field explicitly. No behavior changed.

- GCC 8.3.0 linked CTest: **57/57 passed**
  (`build/hostdrive-gcc83-ctest.log`).
- Host-drive native filter `./safe-root-tests "*Host drive*"`: **3 cases /
  40 assertions passed** (`build/hostdrive-gcc83-unit.log`).
- Build transcript: `build/hostdrive-gcc83-build.log`.

## Live Astra Linux 1.7.5 / GCC 8.3 linked worker RDPDR matrix

The rebuilt Linux linked worker binary (`build/hostdrive-linux-rdp-worker`,
SHA-256
`84c7eaa49386acbca5c3a7b1c89557b4bc7812a137301ff8dc1f94120dd205ad`) was copied
into the lab Astra Linux 1.7.5 guest together with the current Node 24 package
build and the OpenSSL legacy provider in a private working tree. The worker
connected through Linux framed-pipe IPC to the existing authorized Windows
Server 2022 target (`10.0.2.2:15389`, certificate fingerprint verified) with a
trusted `hostDrives.allow` alias over an Astra host directory. The remote
interactive PowerShell task accessed `\\tsclient\Flash` in the real RDP
session.

`build/host-drive-linux-live.json` (schema 1, `ok=true`) records:

| Scenario | Result |
| --- | --- |
| Writable host directory | Connected through schema 24 over Linux framed pipes; remote listed the share, read the pre-existing binary exactly, created/wrote 44 bytes, renamed, created a directory and inner text file, and deleted both. Host observed every change; session closed cleanly and runtime was empty. |
| Read-only policy | Connected with policy `readOnly: true`; remote read the intact seed, but create-write, open-for-write and delete all returned Win32 error **5**; host saw no forbidden file and the seed stayed byte-identical. |
| Disclosure/cleanup | `secretLeaked=false`, `pathLeaked=false`, `noSecretLeak=true`, `runtimeEmpty=true`; guest working tree, temporary credentials, worker copy and remote scheduled task/script/result were removed; lab VMs were saved afterward. |

The git-ignored local lab SSH pins in `.local-tests/` were refreshed for the
current forwarded VM endpoints after the user requested reconnect; no product
host-key verification policy changed. All project lab VMs were restored to
`saved` after the run.

## Checks and remaining gaps

- Windows MSVC foundation CTest: **36/36**; bundled CTest: **56/56** after the
  aggregate-initializer edit.
- Full `pnpm check`: **1,444 passed / 303 skipped / 0 failed / 0 cancelled**
  (1,747 total, 693.886 s; build, lint, format and all tests included;
  `build/hostdrive-check-552.log`).
- Linux/GCC 8.3 compilation, native host-drive tests and live RDPDR CRUD/
  read-only verification for the named Astra 1.7.5 profile now pass. Active
  removable-medium removal/reinsertion during a live session and hardware gates
  without attached devices (physical printer, smartcard, touch, URBDRC
  transfer matrix) remain open; raw DEVICE-03 is unaffected.

## Evidence

- `build/host-drive-linux-live.json`
- `build/host-drive-linux-live.log`
- `build/hostdrive-gcc83-build.log`, `build/hostdrive-gcc83-unit.log`,
  `build/hostdrive-gcc83-ctest.log`
- `build/hostdrive-foundation-build.log`, `build/hostdrive-bundled-build.log`
