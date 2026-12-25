# Iteration 466 - Linux serial device admission for trusted host paths

Unreleased work on `feature/host-port-service`. The product version remains
**0.7.0**. No worker selects or opens a port and the `hostPorts` HELLO bit
stays unset.

## Implementation

- `bb7af38` adds `native/ports/linux_device.hpp` and
  `native/ports/linux_device.cpp`. `admit_linux_serial` accepts one trusted
  absolute path of at most 1024 bytes, rejects empty or relative paths,
  trailing or repeated separators, `.`/`..`, control bytes and components
  over `NAME_MAX`, then walks every component from `/` with
  `openat(..., O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)`. Neither an intermediate
  nor a final symlink is followed. The final `openat` uses
  `O_RDWR | O_NOCTTY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW`.
- On the opened descriptor, admission requires `S_ISCHR`, a successful
  `tcgetattr` (retrying `EINTR`) so only terminal devices are accepted, a
  nonblocking exclusive `flock(LOCK_EX | LOCK_NB)` and `TIOCEXCL`. The held
  descriptor is wrapped in the existing `LinuxSerial` backend. The caller owns
  a `SerialAdmission` with a stable `AdmissionFailure` code
  (`invalid_path`, `not_found`, `not_directory`, `symlink`,
  `not_character_device`, `not_terminal`, `permission_denied`, `busy`,
  `io_error`); no path is stored in the result or diagnostics.
- Every refusal closes the descriptor. This revision issued `TIOCNXCL` on
  every close, including descriptors that had never acquired exclusivity.
  [Iteration 468](ITERATION_468.md) corrects this ownership error.
- `bridge_host_ports` compiles `linux_device.cpp` only on Linux and
  `host-port-pty-tests` includes `linux_device_tests.cpp` only there. Windows
  targets and sources are unchanged.
- New PTY-backed tests cover exclusive admission, `busy` refusal of a second
  admission, a usable `LinuxSerial` after admission and reacquisition after
  release. Invalid paths are refused without opening the host; missing paths,
  directories, regular files, FIFOs, `/dev/null` and final or intermediate
  symlinks produce the expected codes. Permission denial is exercised with
  `chmod 0000` for a non-root runner or a forked `setresuid(65534)` child for
  root; the unprivileged child also sees `busy` while the lock is held and
  succeeds once the holder is released.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24, pnpm check, foundation worker | Node/TS untouched; clean workspace check after Iteration 467: 1359 passed, 270 skipped, 0 failed | 467-check.log |
| MSVC foundation CTest | 33/33 | 466-foundation.log |
| MSVC linked CTest | 52/52 | 466-linked-msvc.log |
| Linux GCC 8.3.0 linked CTest, offline container | 54/54 | 466-gcc83-linked.log |

To repeat the native checks after building, run
`ctest --test-dir <native-build> --output-on-failure` and filter with
`-R host-port-pty-tests` on Linux. The Linux admission tests need devpts and
run as root in the container; permission cases drop to UID 65534. No Node or
TypeScript files changed in this iteration.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open. Admission is local serial groundwork: no worker calls it, no
parallel OS backend exists, and Windows COM/LPT, serial driver profiles,
IO deadlines or cancellation, audit events and Astra 1.7.5 or RED OS 7.3
platform results are still required. The HELLO `hostPorts` capability must
stay unset until a worker integrates the guarded provider and a supported OS
backend. PRINT-07 through PRINT-09 also remain open.
