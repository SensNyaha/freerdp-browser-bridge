# Iteration 513 - Linux-linked restricted-admin verification and corrected Windows 10 evidence

Feature work on `feature/linux-linked-verification` (base `master` `e3eb3ca`).
The workspace remains **0.8.0**; published npm packages, GitHub Releases,
standalone archives and the immutable private `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

This iteration corrects the Iteration 512 live evidence over-claim, adds the
installed-Linux-worker OpenSSL legacy-provider environment hook, builds the
GCC 8.3.0 / glibc 2.28 Linux-linked worker and verifies it live against the
Windows 10 RDP target. It also verifies Windows-host `mstsc` against the Linux
XRDP guests and completes the Windows 10 + Samba AD Restricted Admin lab
matrix. Live RDP Gateway connection (CON-02), wider Windows Server OS/domain
profiles and physical device gates remain open.

## Corrections to Iteration 512

- The 12,915-byte JPEG recorded by Iteration 512 was the initial blank
  framebuffer, not a rendered desktop. It does not by itself establish desktop
  capture or live CON-05 refusal evidence. `docs/ITERATION_512.md`,
  `docs/V1_ACCEPTANCE_MATRIX.md` and `TODO.md` now record this explicitly.
- An earlier local-account Restricted Admin attempt in the lab stayed on the
  Welcome/login transition (15,328-byte frame). That observation came from a
  stale disconnected session; after logging off non-SSH sessions, the clean
  recheck recorded stable displayed-desktop frames for the local administrator
  (`ralocal`) restricted-admin password (35,923 bytes) and NT hash (35,919
  bytes). The stale-session limitation is operational, not a product claim.
- A non-admin domain user (`LAB\duser`) is refused by Windows for
  Restricted Admin: it connects, receives the Windows account-restriction
  screen (27,523-byte frame), is not a desktop, and the server closes with
  `ERRINFO_LOGOFF_BY_USER` (native error 65548). It is not counted as a
  successful restricted-admin session.

## Lab setup

- `win10` (`WIN10.lab.test`, `10.10.0.10/24` on internal network `adlab`) is
  domain-joined to Samba AD DC `dc1.lab.test` (`10.10.0.2`, realm `LAB.TEST`,
  domain `LAB`) running on the RED OS 7.3 lab guest. Accounts include domain
  administrator `dadmin` (member of `LAB\Domain Admins`), non-admin `duser`, and
  local administrator `ralocal`; `LAB\Domain Admins` and `WIN10\ralocal` are in
  the local Administrators group (SID `S-1-5-32-544`). The target sets
  `HKLM\SYSTEM\CurrentControlSet\Control\Lsa\DisableRestrictedAdmin` DWORD `0`
  and OpenSSH Server provides lab configuration access. Target certificate
  fingerprint: `sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4`.
- All lab credentials remain only in Git-ignored `.local-tests/` files and are
  supplied to workers over private IPC/SECRET. No production or lab secret is
  present in tracked files, argv, worker environment, logs, outputs or commits.
- Astra Linux 1.7.4/1.7.5 and RED OS 7.3 guests have `xrdp` active and
  listening. Windows-host `mstsc` connected to and rendered Linux XRDP desktops
  for Astra 1.7.4 (host forward `13390`, `build/current-validation/mstsc-step12.png`),
  Astra 1.7.5 (`13392`, `mstsc-astra175-4.png`) and RED OS 7.3 (`13391`,
  `mstsc-redos-5.png`). These host-to-Linux checks are separate from the
  bridge Linux-to-Windows checks below.

## Installed Linux worker environment

`packages/node-bridge/src/worker-environment.ts` centralizes sanitized worker
environment construction. Windows behavior is unchanged (`WINPR_NATIVE_SSPI=0`,
`OPENSSL_MODULES=<worker directory>`). On Linux, if
`<worker bin directory>/../lib/ossl-modules/legacy.so` exists, the worker
receives non-secret `OPENSSL_MODULES=<prefix>/lib/ossl-modules`; sanitized
`HOME` remains available for pinned FreeRDP settings creation. No credential
is passed in the environment. `packages/node-bridge/src/index.ts` uses the
helper for `spawnWorker`.

Without this hook the Linux-linked worker connected far enough to request a
certificate but could not initialize MD4/NTLM (`OpenSSL LEGACY provider failed
to load`, `Failed to initialize digest md4`). With the hook the recorded child
environment keys are exactly `HOME`, `OPENSSL_MODULES`, `PATH`, and live NLA
and pass-the-hash checks succeed.

## Linux-linked GCC 8.3.0 build and live checks

The dependency prefix was built offline-ish with vcpkg
(`x64-linux-bundled`, OpenSSL 3 legacy provider included), paired with pinned
FreeRDP 3.32.1, then compiled with GCC 8.3.0 / glibc 2.28 in the Debian 10
container. `cmake --install` layout is 66 MB with
`RUNPATH=$ORIGIN/../lib:$ORIGIN`, no `ldd` missing libraries and
`lib/ossl-modules/legacy.so` present (`build/linux-linked-layout.log`).

The installed runtime (`bin/rdp-worker`, `lib`, `share`), Node 24 Linux binary,
workspace `dist` packages and TypeBox were staged to Astra Linux 1.7.4
(`/home/sens/bridge-live`) and connected from the Linux worker to the Windows 10
target at `10.0.2.2:13389`. The probe used a fresh certificate decision per
run, private IPC/SE Packet transport, no credential argv/environment, and
checked secret absence and runtime cleanup.

| Scenario (`LAB\dadmin` unless noted) | Result | Stable JPEG bytes | Evidence |
| --- | --- | --- | --- |
| Normal domain password (`auto`) | connected, desktop | 35,912 | `build/linux-live-normal-domain.log` |
| Restricted-admin password (`auto`) | connected, desktop | 35,959 | `build/linux-live-restricted-password.log` |
| Restricted-admin password (explicit NLA) | connected, desktop | 35,930 | `build/linux-live-restricted-password-nla.log` |
| Restricted-admin NT hash (`auto`) | connected, desktop | 35,929 | `build/linux-live-restricted-nt-hash.log` |
| Restricted-admin uppercase NT hash (`auto`) | connected, desktop | 35,924 | `build/linux-live-restricted-nt-hash-uppercase.log` |
| Restricted-admin uppercase NT hash (explicit NLA) | connected, desktop | 35,927 | `build/linux-live-restricted-nla-hash-uppercase.log` |
| Restricted-admin wrong password | `RDP_AUTHENTICATION_FAILED` (131092), no frame | 0 | `build/linux-live-restricted-wrong-password.log` |
| Restricted-admin wrong NT hash | `RDP_AUTHENTICATION_FAILED` (131092), no frame | 0 | `build/linux-live-restricted-wrong-hash.log` |
| Normal local admin (`ralocal`, domain `WIN10`) | connected, desktop | 36,127 | `build/linux-live-local-normal.log` |
| Non-admin domain (`duser`) restricted-admin | connected, 27,523-byte restriction screen, then server `closed`/65548; not a desktop | 27,523 (not accepted) | `build/linux-live-nonadmin-restricted.log` |

Every Linux live scenario reported one certificate prompt, `secretsAbsent: true`,
`argvOnlyAllowed: true`, `envHasOpenSslModules: true`, and no leftover runtime
content. The Astra guest is not configured for domain Kerberos/DNS, so FreeRDP
logs KDC lookup errors and completes NLA via NTLM with the supplied credentials;
this is a lab-network observation, not a failure of the restricted-admin path.

## Windows native worker live checks

The bundled Windows MSVC worker was revalidated with desktop-stability waits
(threshold above 30,000 bytes) and stale-session logoff between restricted
runs. Evidence is sanitized and contains no credential values.

| Scenario | Result | Evidence |
| --- | --- | --- |
| Local normal auth (`sens`) | connected, 109,718-byte desktop frame; wrong password `RDP_AUTHENTICATION_FAILED` (131092) | `build/win10-auth-probe-513.log` |
| CON-05 live refusal with sibling alive | correct local session achieved 109,743-byte desktop frame (SHA-256 `e65efc646ac350770e85f1b37c4986a434e887859d4f06e2a155f29ee63721f7`); wrong-password second session failed `RDP_AUTHENTICATION_FAILED` (131092); sibling stayed connected and re-captured the same nonblank desktop frame after refusal and after the failed worker closed; both runtimes empty | `build/win10-auth-refusal-sibling-513.log` |
| Domain admin restricted-admin password over explicit NLA | connected, stable 35,918-byte desktop frame | `build/win10-edge-domain-password.log` |
| Domain admin restricted-admin uppercase NT hash over explicit NLA | connected, stable 35,928-byte desktop frame | `build/win10-edge-domain-hash-uppercase.log` |
| Restricted-admin certificate rejection | `RDP_CERTIFICATE_REJECTED` (131080), no frame, one prompt | `build/win10-edge-domain-cert-rejected.log` |
| Restricted-admin against XRDP not advertising support | `RDP_CONNECT_FAILED` (131084), no frame, zero prompts | `build/win10-edge-domain-xrdp.log` |
| Domain admin restricted-admin password/hash (auto) | stable desktop frames 34,426 / 35,966 bytes after clearing stale session | `build/domain-wait-dadmin-password.log`, `build/domain-wait-dadmin-hash2.log` |
| Local admin (`ralocal`) restricted-admin password/hash | stable desktop frames 35,923 / 35,919 bytes | `build/win10-local-ralocal-password-513.log`, `build/win10-local-ralocal-hash-513.log` |
| Local admin (`ralocal`) normal auth | connected, 101,081-byte desktop frame | `build/win10-local-ralocal-normal-513.log` |

A 22-file sanitized log scan confirmed all lab secret values are absent
(`build/live-secret-scan.log`, `all_secrets_absent=True`).

## Checks

| Check | Result | Evidence |
| --- | --- | --- |
| Focused worker-environment unit test | **2/2 passed** | `node --test tests/unit/worker-environment.test.mjs` |
| Full workspace `pnpm check` (canonical Windows path, Node 24; version, READMEs, build, lint, format, tests) | **1409 passed / 296 skipped / 0 failed / 0 cancelled**, 1705 total | `build/linux-linked-pnpm-check.log` |
| Linked restricted-admin integration + worker-environment tests against bundled Windows worker (`BRIDGE_TEST_BINARY_DIR=build/bundled`) | **3/3 passed** | `build/linux-linked-restricted-admin-targeted.log` |
| Windows native CTest (unchanged native sources) | **36/36 foundation and 56/56 bundled passed** | `build/linux-linked-native-foundation-ctest.log`, `build/linux-linked-native-bundled-ctest.log` |
| Linux-linked GCC 8.3.0 build + CTest (`BRIDGE_WITH_FREERDP=ON`) | **57/57 passed**, exit 0 | `build/linux-linked-build.log` |
| Linux install layout (`RUNPATH`, `ldd`, legacy provider, size) | **passed**, 66 MB, no missing libs | `build/linux-linked-layout.log` |

## Remaining scope

- Live RDP Gateway connection (CON-02) remains blocked: no real supported RDP
  Gateway lab is available and no Windows Server VM is being created.
- Wider Windows Server/domain OS profiles, server policy combinations and
  combined OS application/device acceptance remain open. Domain policy is now
  tested only on Windows 10 joined to Samba AD; Windows Server profiles remain
  unverified.
- Physical device gates remain limited to emulation/fixtures; all real device
  types are not available.
- Published 0.8.0 artifacts, tags and release identities remain immutable and
  unchanged.
