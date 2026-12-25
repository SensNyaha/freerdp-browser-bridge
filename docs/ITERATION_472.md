# Iteration 472 - Bounded Windows COM synchronous driver calls

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. This is local synthetic Windows backend coverage; no physical COM
device or remote RDP application is claimed.

## Changes

- `b28233e` bounds every synchronous Windows COM driver-facing call with
  one shared two-second watchdog: `CreateFileW`, `GetFileType`,
  `GetCommState`, `GetCommTimeouts`, `SetCommState`, `SetCommTimeouts` and
  handle close. If a call cannot return before the boundary, the process exits
  with status 205 before its stack, driver state or caller buffer can be
  reused. The existing overlapped read/write cancellation and 250 ms join
  deadline remain separate.
- A Windows-only child test installs a simulated `GetCommState` that prints a
  fixed marker and never returns; the CTest script requires exit status 205
  and that marker, so an unrelated crash, empty selection or timeout cannot
  pass. Normal COM pipe, line-control, rollback, stale-handle and loopback
  fixture tests continue to cover the unaffected paths.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1359 passed, 271 skipped, 0 failed (1630 total) | 472-check.log |
| MSVC foundation CTest | 36/36 | 472-foundation.log |
| MSVC linked CTest | 55/55 | 472-linked.log |
| Linux GCC 8.3.0 linked CTest, offline container | 55/55 | 472-gcc83.log |

To repeat, run `ctest --test-dir <native-build> --output-on-failure`; the
Windows COM tests require a Windows host and never open a real port.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Synchronous call bounds are synthetic fail-stop coverage; driver
latency qualification, physical COM loopback, remote application transfer,
unplug during IO, Linux serial synchronous-call bounds, Windows LPT, driver
profiles and Astra Linux 1.7.5 / RED OS 7.3 platform acceptance remain open.
Sensitive-device audit and PRINT-07 through PRINT-09 also remain open.
