# Iteration 479 — Deliver port activity to the host audit callback

The worker can send the activity counters from Iteration 478 through private
RWI1. The Node SDK requests them only for selected host ports, an installed
audit callback and an advertised capability. Older workers keep their existing
policy audit behavior. A graceful retirement can deliver one frozen
`host-port.activity` record per selected class before terminal state.
The decoder rejects invalid widths, counters and correlation IDs. The
worker owner also rejects unsolicited, repeated and wrong-class activity.

| Check | Result |
| --- | --- |
| Node build and targeted SDK, framed IPC and HTTP tests | 27/27 passed, `build/479-audit-final.log` |
| MSVC linked CTest | 55/55 passed, `build/479-spool-linked462-ctest.log` |
| MSVC foundation CTest | 35/36 on the first run. Safe-root cleanup and IPC passed on the focused retry |
| Linux GCC 8.3.0 with FreeRDP 3.32.1 | Worker built. Both native lifecycle cases passed, including an actual PTY and zero audit counters on TLS refusal |

The isolated Linux runner also discovered unrelated tests because the
single-file path was placed after the name filter on the command line.
Those tests could not import packages absent from that container. The
two native lifecycle results and the compiler output are in
`build/479-gcc83-audit-retry.log`. The first full Windows Node run overlapped
native compilation and reported binary/manifest mismatch and browser timeouts.
A fresh full run was started after the native builds.

DEVICE-04 still requires explicit cancellation, physical attach and detach,
and other protected device classes. The delivered summary describes logical
remote port activity. It does not imply physical hardware acceptance and can
be absent after a worker crash.
