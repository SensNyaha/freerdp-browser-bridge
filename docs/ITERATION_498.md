# Iteration 498 - Exact Astra Linux 1.7.5 lab validation

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. The user-provided Astra Linux 1.7.5 VM was configured as an XRDP lab
and used to validate the current GCC 8.3 linked Linux bundle and the live
certificate/trust, TLS-settings and proxy browser paths. No product code changed
in this iteration.

## VM configuration

- Astra Linux 1.7.5 (`1.7.5`, kernel `6.1.50-1-generic`, glibc 2.28, SSH
  account `sens`; credentials stay in git-ignored `.local-tests/`). A temporary
  VirtualBox NAT rule forwards `127.0.0.1:2224 -> guest:22`; the guest storage
  and services were unchanged apart from test XRDP setup.
- The matching DVD image `installation-1.7.5.16-06.02.24_14.21.iso` was
  attached to the VM's DVD drive. Packages `xrdp 0.9.23.1-0astra3` and
  `xorgxrdp 1:0.9.19-0astra4` were installed from the DVD repository; the
  `xrdp` service account was added to the existing `ssl-cert` group so it can
  read the snakeoil private key, then `xrdp` was restarted. `sshd` and `xrdp`
  are active and port 3389 listens.
- XRDP presents `CN=astra` (`DNS:astra`), SHA-256
  `sha256:39c8101e3ea293e11ab1536bbfea18c87903624d302bd569c8bd396545a40e5f`.
  No compiler or cmake is installed on this guest; the DVD has no compiler
  packages selected.

## Current-source GCC 8.3 linked bundle

The current source state (`4529edd`, Linux built from the same tree in the
offline GCC 8.3.0/FreeRDP 3.32.1 container) was staged as a 57-case manifest
including the new `certificate-tests` target and deployed to `~/bridge` with
the root `/out` and `/src` symlinks used by build-time fixtures. The VM runner
executed all tests with `LD_LIBRARY_PATH=~/bridge/lib` as user `sens`.

| Scope | Result | Evidence |
| --- | --- | --- |
| Full Astra Linux 1.7.5 CTest-equivalent run (57 planned cases) | 56 passed / 0 failed / 1 skipped (`compiler-policy-tests`: no cmake/compiler on guest) | `build/497-astra175-ctest.log`, `build/497-astra175-results-astra.json` |
| Linked `rdp-worker --capabilities` (Linux x64, FreeRDP 3.32.1, certificateValidity, TLS settings, proxy routes) | Passed through the full test bundle | `build/497-astra175-ctest.log` |

## Live Windows linked-worker checks against Astra 1.7.5 XRDP

The Windows linked worker and Node SDK from `4529edd` connected through local
SSH forwards to the guest's XRDP service. Exact guest certificate verification
was required for every accepted session.

| Check | Result | Evidence |
| --- | --- | --- |
| CON-04 persistent trust: remember -> reconnect without prompt -> changed fingerprint reject -> wrong-name reject -> forget restores prompt | All phases passed; remembered and reconnected sessions captured 1024 x 768 JPEG 12915 bytes; runtime directory joined empty | `build/497-astra175-trust.log` |
| CON-06 explicit TLS settings: default target-name mismatch, `serverName: astra` match, `tlsSecurityLevel: 5` refusal before prompt | Passed; explicit name connected with 1024 x 768 JPEG 12915 bytes; level 5 failed `RDP_CONNECT_FAILED` with no prompt | `build/497-astra175-tls.log` |
| CON-03 headless Edge browser through authenticated HTTP CONNECT (JPEG) and SOCKS5 username/password (H.264) proxies | Passed; 1024 x 768 canvas contrast 255, one tunnel per session, exact certificate match and joined cleanup | `build/497-astra175-browser.log` |

These results provide exact Astra Linux 1.7.5 execution evidence for the
current linked Linux bundle and live XRDP paths. `compiler-policy-tests` was
skipped on the guest and remains verified only in the GCC 8.3 container.
RED OS 7.3 with a native GCC 11 toolchain, Windows server/application profiles,
packaging/consumer checks, hardware/device gates and the remaining `SYS-06`
matrix stay open.
