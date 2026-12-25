# Iteration 480 — Confirmed Windows COM cancellation in port audit

Windows overlapped IO now distinguishes cancellation confirmed by the
driver from other uncertain outcomes. Only a submitted cancellation
followed by `ERROR_OPERATION_ABORTED` increments `cancelledIo`.
A completed operation racing a cancellation remains an uncertain IO
retirement. Unjoined cancellation still stops the worker before borrowed
storage can be released. Cancelled requests are never replayed.

RWI1 kinds 68 and 69 and HELLO capability `hostPortActivityV2` carry the
extra counter. Node negotiates the format and omits `cancelledIo` for
the original format, so a missing measurement stays distinguishable
from a measured zero. The Windows test uses real overlapped named-pipe
IO with simulated COM settings.

| Check | Result |
| --- | --- |
| Windows pending read, pending write and disconnected peer | 34 assertions passed |
| Windows linked CTest | 55/55, see `build/480-linked-ctest.log` |
| Workspace TypeScript build, ESLint, Prettier | Passed |
| Node audit and framed IPC tests | 15/15, see `build/480-node.log` |
| Linux linked worker on GCC 8.3.0 | 2/2 native lifecycle tests, see `build/480-gcc83.log` |

The Linux PTY test receives the 40-byte summary before terminal state
after an untrusted local TLS peer is refused. A physical Windows COM
driver and remote application are still required for live acceptance.
The Linux backend has no overlapped cancellation path. DEVICE-04 remains open.
