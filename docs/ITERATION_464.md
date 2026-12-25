# Iteration 464 — port validation, RDPDR requests and Linux PTY

Unreleased work in the main checkout. The product version remains **0.7.0**.
The feature branch contains the fix branch. Neither has been merged to master.

## Review and implementation

- `24d98b9` on `fix/host-ports-policy-record-validation` corrects a schema-16
  regression. Encoding a single port class previously required the absent
  class to pass a nonempty-list check. Either class now works alone, and two
  empty classes fail. The C++ parser enforces the same ASCII alias grammar.
  Node reads own data fields and bounded array slots, rejects accessors,
  snapshots selected descriptors and refuses missing HELLO support before
  preparing other services. The linked worker rejects direct port CONFIGURE
  before acknowledgement. No supported worker advertises bit 131072.
- `df5b499` on `feature/host-port-service` integrates the pending backend
  interface and refusing implementation. The serialized RDPDR request handler
  uses caller-provided reply storage and checks lengths before IO. It handles
  CREATE, READ, WRITE, CLOSE and serial GET/SET baud only. Each view holds
  one open handle. The generation changes on reopen. A request cannot supply
  a path. Transfers are limited to 65536 bytes. Partial successes report
  their actual size. Uncertain results retire the view without replay.
  LinuxSerial takes ownership of an authorized nonblocking, close-on-exec
  terminal descriptor. Its local integration test uses a real PTY pair.
- `0ddb7e4` adds a separately linked adapter for the public FreeRDP DEVICE
  and IRP callbacks. The test uses an actual FreeRDP context and WinPR
  streams, a synthetic device manager and a refusing backend. Both classes
  check context, alias, callback ownership, oversized input, completion
  failure and retirement. The adapter rejects aliases longer than seven
  bytes to avoid truncating PreferredDosName. No loader or worker activates it.

## Verification

The SDK checkout matched the pinned 3.32.1 commit
`bf217a504e54cc719880c228e82353382cd7d4fa`. Logs are local build outputs.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1393 passed, 234 skipped, 0 failed | 464-check.log |
| MSVC foundation CTest | 33/33 | 464-final-ctest.log |
| MSVC linked CTest | 52/52 | 464-linked-final-ctest.log |
| Linux GCC 8.3.0 linked CTest, offline container | 54/54 | 464-sdk-gcc83.log |
| Windows linked host ports, spool and printer cache suites | 16/16 | 464-focused.log |
| Windows Edge PCM and Opus viewer, synthetic media | 2/2 | 464-viewer.log |

The new `tests/integration/host-port-config.test.mjs` was added after the
full Node run started. It passed separately with both Windows worker builds
and was linted separately. The focused run includes it. The linked printer
tests establish local TLS admission and clean failure against a peer without
a desktop. They do not print. The prior Edge Opus timeout did not recur.

To repeat the port checks after building, set `BRIDGE_TEST_BINARY_DIR` to
the selected native build directory and run
`node --test tests/unit/host-ports.test.mjs tests/integration/host-port-config.test.mjs`.
Run `ctest --test-dir <native-build> -R port --output-on-failure` for the
available native targets. The PTY case requires Linux with devpts. The DEVICE
case requires a linked SDK build.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Complete OS device admission, DOS alias collision policy, provider
and worker wiring, driver semantics, IO deadlines and cancellation, Windows
COM, parallel backends and audit before advertising support. Test through a
remote application and qualify actual hardware. The isolated handler-to-PTY
test does not exercise an RDP channel. GCC 8.3 container success provides no
new Astra 1.7.5 or RED OS 7.3 platform result. PRINT-07 through PRINT-09
remain open.
