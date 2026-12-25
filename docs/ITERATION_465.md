# Iteration 465 — guarded provider wiring for host serial and parallel ports

Unreleased work on `feature/host-port-service`. The product version remains
**0.7.0**. No worker selects or opens a port and the `hostPorts` HELLO bit
stays unset.

## Implementation

- `74d39b5` installs pre-bound port devices through the existing guarded
  provider. `bridge::ports::rdpdr::Registration` owns an immutable roster of
  at most 16 serial and 16 parallel bindings within the shared ceiling of 48
  RDPDR descriptors. Construction rejects empty selections, unknown classes,
  a reused backend instance and case-insensitive duplicate DOS names over
  seven bytes. `configure_settings` refuses both FreeRDP redirect booleans,
  an exceeded descriptor count, non-drive/non-printer prior descriptors and
  aliases colliding with existing drives or printers. Only the alias reaches
  the SDK descriptor; host paths and driver selectors are never supplied.
- `Provider::bind_ports` attaches the roster to the context-bound loader
  scope and the shared `StaticGate`. The loader now answers `serial` and
  `parallel` selectors with the registered device entry only inside an active
  scope and the synchronous RDPDR CONNECTED callback. The refused legacy,
  extended and dynamic ABI paths match the existing drive/printer behavior.
  The managed channel loader also refuses `FreeRDP_RedirectParallelPorts`.
- `Device::Init` now resets the request handler on each server
  announcement. A new RDPDR epoch closes the previous handle and never
  recycles its FileId. `Wire::reset` shares the CLOSE path. Port requests
  and installation check the gate's admission flag and require a successful
  PORT capability exchange followed by a nonempty device announcement.
  Reinitialization clears negotiated and announced state, and a missing PORT
  set fails the gate before any device announcement.
- `StaticGate` tracks port capability negotiation and admission with the
  failure latch published before revoking admission. `static_devices_only`
  requires exact selected class counts and rejects SDK `Path`, `Driver` and
  `Permissive` port fields entirely.
- Linked tests use a simulated RDPDR peer with serial-only, parallel-only,
  both and both-with-drive profiles. They check announced descriptor names and
  counts, independent IRP routing, stale-handle refusal, re-announcement
  handle reset, missing-PORT refusal and final `Free` join. On Linux a second
  test routes serial IRPs through the scoped provider into a real PTY. The
  shared PTY fixture lives in `native/ports/pty_fixture.hpp`.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1394 passed, 234 skipped, 0 failed | 465-check.log |
| MSVC foundation CTest | 33/33 | 465-final2-foundation.log |
| MSVC linked CTest | 52/52 | 465-final2-linked.log |
| Linux GCC 8.3.0 linked CTest, offline container | 54/54 | 465-final2-gcc83.log |

To repeat the native checks after building, run
`ctest --test-dir <native-build> --output-on-failure` and filter with
`-L host-ports` for the linked provider tests. The Linux PTY test needs
devpts. No Node or TypeScript files changed in this iteration.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. The linked tests exercise a simulated peer with synthetic
backends; they do not open Windows COM/LPT, qualify serial driver profiles,
cover IO deadlines or cancellation, or provide Astra 1.7.5 or RED OS 7.3
platform results. OS device admission, Windows serial/parallel backends,
worker integration, audit events and the HELLO capability announcement must
land before any worker advertises `hostPorts`. PRINT-07 through PRINT-09 also
remain open.
