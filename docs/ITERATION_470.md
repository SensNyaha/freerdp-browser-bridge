# Iteration 470 - Linux ppdev parallel admission and worker capability

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. Stage 8 and
[DEVICE-02](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb) remain
open; physical parallel hardware and remote RDP application acceptance have
not been exercised.

## Changes

- `c614990` adds the Linux ppdev backend in `native/ports/linux_parallel.hpp`,
  `linux_parallel.cpp`, `parallel_fixture.hpp` and `linux_parallel_tests.cpp`.
  Only canonical `/dev/parport0` through `/dev/parport15` names are accepted.
  Admission opens the leaf under `/dev` with `O_NOFOLLOW`, verifies the
  character-device major/minor identity and inode, requires an exclusive
  advisory `flock`, then performs `PPEXCL` and `PPCLAIM` before returning a
  `Backend`. A shared `ParallelDeadline` watchdog bounds blocking ppdev calls
  to two seconds and exits the worker with status 205 if a kernel call cannot
  return, so an SDK request/response buffer is never detached from a live
  thread. Transfers stay within the existing 64 KiB RDPDR limit; serial
  control requests are rejected; the ppdev claim is retained across FileId
  reuse and released with `PPRELEASE` plus descriptor close on shutdown.
- `8d49f65` unifies serial and parallel selection in
  `plan_host_ports`. Before opening any device it checks counts (16 per class,
  32 ports plus drives within the 48-device ceiling), alias grammar and
  seven-byte DOS collisions, duplicate devices, drive collisions and
  unsupported driver options. Any admission failure rolls back earlier opens.
  Linux accepts serial terminal paths and canonical ppdev paths; Windows still
  refuses parallel selections.
- On linked Linux builds the worker now admits both descriptor classes before
  `CONFIGURE_ACK`, constructs one port roster on the RDP thread, includes
  serial and parallel roles in the RDPDR `DeviceTypes` gate, and releases
  backend descriptors before publishing terminal state. HELLO and the
  `--capabilities` report both advertise `hostPorts` (131072) and
  `hostParallel` (262144); Windows advertises only `hostPorts`.
- Tests cover mixed COM/LPT validation before open, duplicate aliases and
  device paths, drive collisions and the 48-device ceiling; a linked RDPDR
  client test routes LPT IO through a real descriptor pair with simulated
  ppdev admission and claims; a separate child test checks the stalled
  `PPCLAIM` fail-stop; the Linux worker TLS/PTY integration test checks
  HELLO/CLI capability agreement and serial exclusivity. The Windows serial
  roster test is updated for the shared plan structure and refuses parallel.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1359 passed, 270 skipped, 0 failed (1629 total) | 470-check-final.log |
| MSVC foundation CTest | 35/35 | 470-final-foundation.log |
| MSVC linked CTest | 54/54 | 470-final-linked.log |
| Linux GCC 8.3.0 linked CTest, offline container | 55/55 | 470-final-gcc83.log |
| Linux Node 24 linked worker host-port test, offline container | 2/2 | 470-final-gcc83.log |

To repeat, run `ctest --test-dir <native-build> --output-on-failure` and the
focused Node port tests with `BRIDGE_TEST_BINARY_DIR` pointing at the selected
worker build. The Linux parallel tests need only a real POSIX descriptor pair
with simulated ppdev identity/ioctls; no `/dev/parportN` node or ppdev kernel
module is required. The Linux worker TLS test needs devpts, Python 3 and the
OpenSSL CLI.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Linux ppdev admission and worker capability are local synthetic
coverage: no real `/dev/parportN` hardware, kernel ppdev driver, remote RDP
application transfer, unplug/replug, Windows LPT backend, physical COM
loopback, Astra Linux 1.7.5 or RED OS 7.3 platform result is claimed. Serial
driver profiles, synchronous call deadlines, typed admission failures and
sensitive-device audit remain separate work. PRINT-07 through PRINT-09 also
remain open.
