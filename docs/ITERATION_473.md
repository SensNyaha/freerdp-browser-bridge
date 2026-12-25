# Iteration 473 - Bounded Linux serial synchronous calls

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. This is local synthetic Linux backend coverage; no physical serial
device, remote RDP application or platform acceptance is claimed.

## Changes

- `a46829e` makes Linux serial admission and `LinuxSerial`
  open/close/control/baud/line operations share one lazy two-second fail-stop
  watchdog through
  `native/ports/linux_serial_api.hpp`. Blocking `openat`, `fstat`, `tcgetattr`,
  `tcsetattr`, `flock`, `ioctl` and `close` calls exit the process with status
  205 before a caller stack or shared terminal state can be reused. Error
  codes are captured inside each bounded call before the watchdog scope is
  released. Nonblocking `poll`/read/write IO remains unchanged.
- `detail::SerialApi` provides a test-only termios boundary over a real PTY.
  A hidden child test installs a `tcgetattr` that prints a fixed marker and
  never returns. The Linux CTest script requires exit status 205 and that
  marker, so a timeout, unrelated crash or empty Catch2 selection cannot pass.
  Existing PTY wire, admission, refusal, exclusivity and reacquisition tests
  continue to cover the normal paths.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24 / pnpm check | not rerun: no Node or Windows source changed; latest clean check in Iteration 472 | 472-check.log |
| MSVC foundation CTest | 36/36 | 473-foundation.log |
| MSVC linked CTest | 55/55 | 473-linked.log |
| Linux GCC 8.3.0 linked CTest, offline container | 56/56 (including `host-port-serial-sync-stall`) | 473-gcc83.log |

To repeat, run `ctest --test-dir <native-build> --output-on-failure`; the
Linux serial tests require devpts and never open a physical port.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Fail-stop watchdog coverage is synthetic; real-driver latency
qualification, physical COM/LPT/ppdev loopback, remote application transfer,
unplug during IO, Windows LPT, driver profiles and Astra Linux 1.7.5 / RED OS
7.3 platform acceptance remain open. Sensitive-device audit and PRINT-07
through PRINT-09 also remain open.
