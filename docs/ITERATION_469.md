# Iteration 469 — Windows COM and serial line control

Unreleased on `feature/host-port-service`. The workspace remains at 0.7.0.
Stage 8 and [DEVICE-02](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open.

## Changes

- `98bc822` shares serial selection across Linux and Windows. A linked
  Windows worker with managed channels advertises `hostPorts` in HELLO
  and the CLI. The administrator can set
  `hostSerial: { allow: [{ name: 'COM7', path: 'COM107' }] }`.
  The session requests `redirection: { serial: [{ name: 'COM7' }] }`.
  The worker validates the complete selection before opening devices.
  Both Windows path spellings resolve to one numeric ID. No arbitrary
  namespace, device path from the peer, permissive mode or driver override
  is accepted. A failed admission rolls back the roster before CONFIGURE_ACK.
- `d4c2a22` adds WinPR GET/SET line control to the existing baud controls.
  The three bytes are stop bits, parity and data bits. The wire test checks
  144 combinations and passes 40 valid ones to a fake backend. Actual
  support depends on the driver. On both platforms SET checks readback
  and retires the device on an uncertain result. Linked tests pass binary
  data and control requests through the pinned FreeRDP 3.32.1 RDPDR client
  with a simulated server. Linux uses a PTY. Windows uses a local named
  pipe for real overlapped IO and substitutes admission and serial state.
- `800b7e1` adds a manual, test-build-only Windows probe. It checks exclusive
  admission, 9600 8N1, a 16-byte binary echo with a changing suffix, close,
  stale FileId refusal, profile readback and reacquisition. Local pipe tests
  exercise exact and corrupted echoes. Missing arguments and an invalid
  name each returned 2. CTest never selects a physical COM port.
- `999b2eb` adds an isolated test that leaves a real pipe read outstanding
  while simulating a driver that accepts cancellation without completing
  it. CTest requires a specific child marker and exit 205. A test failure,
  unrelated crash or supervisor timeout fails the check.

## Windows IO lifetime

CONFIGURE acquires a non-inheritable, exclusive overlapped handle and
records the original DCB and timeouts. CREATE selects binary IO without
NUL filtering or software flow control. Reads poll for buffered bytes.
The driver write timeout is 50 ms. Pending operations have a 100 ms wait
before cancellation and a further 250 ms completion wait. The bridge
never retries an uncertain write. If it cannot establish that the driver
has released the borrowed buffer, the process exits with code 205.
CLOSE attempts to restore both saved settings and retires the device on
failure. Normal teardown also attempts restoration. No restoration guarantee
is made after forced termination. Synchronous driver calls, including
open, settings and close, still need separate latency qualification.

Win32 references cover [exclusive communications handles](https://learn.microsoft.com/en-us/windows/win32/devio/communications-resource-handles),
[COMMTIMEOUTS](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-commtimeouts)
and [cancellation versus completion](https://learn.microsoft.com/en-us/windows/win32/api/ioapiset/nf-ioapiset-cancelioex).
The timeout values above are bridge choices.

## Checks

| Scope | Result | Local evidence under `build/` |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | 1394 passed, 235 skipped, 0 failed | 469-com-check.log |
| MSVC foundation CTest | 35/35 | 469-stall-foundation-ctest.log |
| MSVC linked CTest | 54/54 | 469-stall-linked-ctest.log |
| Windows linked host ports, printer cache and browser spool | 16 passed, 1 Linux skip | 469-stall-node.log |
| Linux GCC 8.3.0, linked CTest | 54/54 | 469-line-gcc83.log |
| Linux backend and wire, PTY, linked RDPDR client | 387, 256 and 1391 assertions respectively | 469-line-gcc83.log |
| Linux Node 24, actual linked worker, local TLS and PTY | 2 passed | 469-line-gcc83.log |

The full Node run covered the updated session tests. Native-only changes
continued during and after that run. Final Windows builds reran CTest and
the linked Node subset. Linux checks include the shared line-control changes.
Later probe and cancellation changes are Windows-only. Reproduce the native
subset with `ctest --test-dir <build> -R 'host-port|rdpdr-device' --output-on-failure`.
The regular Windows COM suite passed 169 assertions in 8 cases. The separate
`host-port-com-stalled-cancel` case also passed three consecutive repeats
on each Windows build with `--repeat until-fail:3`.

## Remaining acceptance

No physical port, remote desktop, printer or external host was used.
Run the dedicated loopback and remote application cases in DEVICE-02b
separately. Verify unplug during IO, cross-session isolation, restoration,
driver profiles, synchronous call deadlines, typed failures and audit.
The isolated GCC 8.3.0 build does not qualify Astra Linux 1.7.5 or RED OS
7.3. The parallel backend is still absent and `hostParallel` remains off.
