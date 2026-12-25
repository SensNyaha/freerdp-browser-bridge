# Iteration 475 - Astra Linux and RED OS VM validation

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. This iteration records local VM validation of the GCC 8.3 linked
Linux binaries and fixes one ownership-test fixture assumption exposed by
RED OS. No product runtime behavior changed; no live RDP, physical device,
installed package or exact platform/toolchain acceptance is claimed.

## Changes

- `6f1d533` sets `.rdp-worker-owned` to mode 0600 explicitly in
  `native/runtime/ownership_tests.cpp` `Directory::marker`, matching the
  production Node marker (`mode: 0o600`) and the recovery-test fixture. RED OS
  SSH defaults to umask 0002; without the explicit mode the fixture created a
  group-writable marker (0664) and `RuntimeLease` correctly refused it with
  `RUNTIME_OWNERSHIP_REFUSED`. The security check was not relaxed.

## Lab VM configuration

- Astra Linux 1.7.4 (1.7.4.11, kernel 5.15.0-70-generic, glibc 2.28,
  OpenSSH 8.4p1) and RED OS MUROM 7.3 (kernel 6.1.52-1.el7.3.x86_64,
  glibc 2.28, OpenSSH 8.9, SELinux Enforcing) were configured over SSH via
  VirtualBox NAT forwards `127.0.0.1:2222->22` and `127.0.0.1:2223->22`. The
  lab account and credentials stay in git-ignored `.local-tests/`.
- Linked Linux binaries and libraries were built from the source state at
  `6f1d533` / `e49e8a1` in the offline GCC 8.3.0 Debian glibc 2.28 container
  with FreeRDP 3.32.1 and `BRIDGE_NODE_IPC=ON`, then deployed to
  `~/bridge/{bin,lib,src}` on each VM. Node 24.21.0 was unpacked to
  `~/bridge/node`. Root symlinks `/out` and `/src` point to the bundle so
  build-time fixture and worker paths resolve; no product code or build file
  was changed for the VMs.
- The VM artifacts report `gitCommit: uncommitted` in
  `rdp-worker --capabilities` because the build used an exported source tree
  without `.git`; the source state for the fixture fix is `6f1d533`.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under `build/` |
| --- | --- | --- |
| Windows Node 24 / full `pnpm check` | 1359 passed / 271 skipped / 0 failed, 1630 total | 475-check.log |
| MSVC foundation CTest after fixture change | 36/36 | 475-foundation.log |
| GCC 8.3.0 container `runtime-ownership-tests` with `umask 0002` | 69 assertions in 6 cases passed | 475-gcc83-ownership.log |
| Astra Linux 1.7.4 VM, GCC 8.3 linked binaries, 56 planned CTest-equivalent cases | 55 passed / 0 failed / 1 skipped (`compiler-policy-tests`: no cmake/compiler on guest) | linux-vm-astra-ctest.log |
| RED OS MUROM 7.3 VM, same linked binaries, `umask 0002`, SELinux Enforcing | 55 passed / 0 failed / 1 skipped (`compiler-policy-tests`) | linux-vm-redos-ctest.log |
| Linked `rdp-worker --capabilities` on both VMs | FreeRDP 3.32.1, `os=linux`, `arch=x64`, `transport=framed-pipes`, `hostPorts=true`, `hostParallel=true` | checked on both VMs |
| Node 24 actual linked worker + real Linux PTY + strict TLS fixture (`host-port-config.test.mjs`) on Astra Linux | 3 passed / 0 failed / 0 skipped | linux-vm-astra-node-hostport.log |
| Same Node integration on RED OS | 3 passed / 0 failed / 0 skipped | linux-vm-redos-node-hostport.log |

The VM runner executed each CTest entry directly with the manifest timeout
and library path because the guests have no cmake/ninja installation;
`host-port-serial-sync-stall` was checked for exact child exit 205 and its
marker text. Both VMs passed all 55 executed cases after the fixture fix,
including `host-port-pty-tests`, `host-port-parallel-tests`,
`runtime-ownership-tests`, `linux-seqpacket-worker-tests` and the linked
Node PTY lifecycle/TLS/refusal tests. The Windows emulated COM VM evidence
from Iteration 474 remains separate.

## Remaining acceptance

[SYS-06](V1_ACCEPTANCE_MATRIX.md#stage-10-reliability-security-and-release)
and [DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. The VMs are Astra Linux 1.7.4 (not exact 1.7.5) and RED OS 7.3;
binaries were cross-built by GCC 8.3 in a Debian glibc 2.28 container and
executed on the guests, not built with native installed Astra 1.7.5 or RED OS
GCC 11 toolchains, and `compiler-policy-tests` was skipped on the guests.
Linked live RDP/XRDP desktop, physical COM/LPT/ppdev devices, CUPS/Winspool
spooling, USB/smartcard, package installs and exact platform profiles remain
open.
