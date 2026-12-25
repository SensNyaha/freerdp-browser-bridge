# Iteration 467 - Linux worker serial admission and class capability

Unreleased work on `feature/host-port-service`. The product version remains
**0.7.0**. A linked Linux worker now admits an allowlisted serial terminal
path for its private Linux backend. Windows workers still refuse host ports,
no parallel OS backend exists, and live device/platform gates remain open.

## Implementation

- `618f377` defines HELLO extension bit **262144** (`hostParallel`). It requires
  bit **131072** (`hostPorts`). Node exposes `hostParallel` in `WorkerBuild`
  and refuses parallel selections before CONFIGURE/SECRET unless both bits
  are present. Serial selections require `hostPorts`. The updated decoder
  accepts the new bit and still rejects higher bits. A linked Linux
  worker advertises only `hostPorts`; no worker advertises `hostParallel`
  yet.
- `native/ports/linux_host_ports.hpp/.cpp` adds a bounded admission plan for
  trusted serial descriptors. All requests are validated before any host
  descriptor opens: aliases must be 1..7 bytes from the PreferredDosName
  alphabet with no leading/trailing space, `driver` must be empty and
  `permissive` false on Linux, case-insensitive seven-byte duplicates and
  drive alias collisions (including truncated seven-byte names) are refused,
  then each path goes through `admit_linux_serial`. A failure releases every
  earlier admitted backend and exposes only a stable failure code, never a
  path. PTY tests cover successful admission and release, each validation
  category before open, collision truncation, and partial-admission rollback.
- `Connection::configure` on Linux linked builds calls the admission plan
  before acknowledging CONFIGURE or accepting SECRET. Parallel descriptors
  are refused. The admitted backends and aliases are owned by `Connection`
  and remain alive until after `rdpContext` destruction and final SDK
  `DEVICE.Free` callbacks. On the RDP thread, `run()` builds the
  `ports::rdpdr::Registration`, includes the serial role in `DeviceTypes`, and
  binds it either through `Provider::bind_ports` or, with deferred printers,
  through the extended `Provider::bind_deferred_printers(..., ports)` path.
  Ports-only sessions use the managed channel loader without adding an
  implicit audio channel.
- `tests/integration/host-port-config.test.mjs` adds a Linux-only PTY worker
  test. It spawns a real linked worker, checks its HELLO capability, sends a
  schema-16 serial descriptor for a fresh PTY, requires CONFIGURE_ACK without
  the path in stderr, closes stdin and requires exit code zero. The test skips
  on non-Linux hosts or an unlinked worker that does not advertise
  `hostPorts`. [Iteration 468](ITERATION_468.md) repeats and extends this
  test in the GCC 8.3 offline container.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1359 passed, 270 skipped, 0 failed (1629 total) | 467-check.log |
| MSVC foundation CTest | 33/33 | 467-foundation.log |
| MSVC linked CTest | 52/52 | 467-linked-msvc.log |
| Linux GCC 8.3.0 linked CTest, offline container | 54/54 | 467-gcc83-linked.log |
| Linux linked worker host-port Node test | Incomplete log ending at build step 75/200, superseded by iteration 468 | 467-linux-worker-node.log |
| Focused host-port Node tests on Windows | 10 passed, 1 Linux skip (11 total) | 467-focused-node.log |

The combined printer-plus-serial provider path compiled but failed during
printer attachment because ports were registered too early. Iteration 468
corrects the order and adds a dedicated test. No live RDP server, physical serial port, Windows
COM/LPT backend or Astra 1.7.5/RED OS 7.3 platform result is claimed.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Admission failure currently terminates the worker before
CONFIGURE_ACK without a path leak; typed public error mapping, IO deadlines or
cancellation, Windows COM/LPT, parallel OS backends, driver profiles, sensitive
device audit and actual RDP loopback remain required. `hostParallel` stays
unset until a parallel OS backend exists. PRINT-07 through PRINT-09 also remain
open.
