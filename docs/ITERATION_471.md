# Iteration 471 - Typed worker refusal for host-port configuration

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. This is synthetic protocol coverage only; physical devices, remote
RDP application IO and platform acceptance remain open.

## Changes

- `79532d0` makes `Connection::configure` throw a dedicated
  `PortConfigurationError` for a refused host-port selection. Linked workers
  answer a refused schema-16 port selection with the existing fixed `Error`
  packet carrying code **12** for
  the matching `CONFIGURE` request id before exiting with status 2. The packet
  contains no path, alias, driver or peer text; unrelated malformed or
  unsupported configuration paths keep their existing behavior.
- `WorkerProcess.request` maps an `Error` code 12 received while awaiting
  `CONFIGURE_ACK` to `WorkerError('RDP_SETTING_NOT_IMPLEMENTED')`; any other
  unexpected code or reply still fails closed as `IPC_UNEXPECTED_REPLY`.
  `NativeSession` already maps that worker code to the public
  `RDP_SETTING_NOT_IMPLEMENTED` session error. Missing capabilities still
  refuse before CONFIGURE/SECRET.
- Worker integration tests assert the exact Error reply and code for linked
  workers (including a second worker refused while a serial PTY is held), and
  add a `WorkerProcess.connect` test that requires an invalid serial selection
  to reject with `RDP_SETTING_NOT_IMPLEMENTED` without exposing the path.
  The Linux TLS/PTY reacquisition test also expects the busy-worker reply to
  be a typed Error rather than a silent exit.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1359 passed, 271 skipped, 0 failed (1630 total) | 471-check.log |
| MSVC foundation CTest | 35/35 | 471-foundation.log |
| MSVC linked CTest | 54/54 | 471-linked.log |
| Windows focused host-port Node tests, foundation worker | 10 passed, 2 skipped (12 total) | 471-node-foundation.log |
| Windows focused host-port Node tests, linked worker | 11 passed, 1 skipped (12 total) | 471-node-linked.log |
| Linux GCC 8.3.0 linked CTest, offline container | 55/55 | 471-gcc83.log |
| Linux Node 24 linked worker host-port test, offline container | 3/3 | 471-gcc83-node.log |

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Typed refusal reports only that the trusted worker refused the
port selection; it does not replace live hardware, remote application,
driver-profile, unplug/replug, Windows LPT or Astra Linux 1.7.5 / RED OS 7.3
acceptance. Sensitive-device audit, lifecycle deadline qualification and
PRINT-07 through PRINT-09 remain open.
