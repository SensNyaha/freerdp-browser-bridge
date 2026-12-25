# Iteration 461 — worker/session printer resource diagnostics

Work remains on `feature/host-printer-cache`. Product manifests remain **0.7.0**;
public printer support stays disabled.

This block connects the backend resource snapshot to private worker IPC and
Node session supervision. RWI1 kind 62 requests a sample and kind 63 carries a
fixed 52-byte snapshot. The RDPDR registration reads the backend only from its
dispatch owner thread. A 16-entry request queue, monotonic backend sequence,
fixed counters and reserved-bit checks bound the exchange. Node coalesces
periodic requests, validates sequence/counters, folds valid helper RSS/CPU into
the existing worker resource policy and publishes sanitized
`host-printer.resources` diagnostics. Helper PID and native sampling error are
not exposed in the public event.

The CMake IPC fixture paths now use paths relative to the source root, with the
CTest working directory set to that root. The prior absolute UTF-8 path failed
on Windows when the checkout had non-ASCII directory names; the corrected
configuration passes without changing the protocol vectors.

## Verification

- Full Windows `pnpm check`: **1342 passed / 268 skipped / 0 failed**.
- MSVC foundation CTest: **31/31 passed**.
- MSVC linked FreeRDP 3.32.1 Release build, including `rdp-worker` and the
  changed `connection.cpp`: succeeded.
- Full linked Windows CTest: **49/49 passed**.
- GCC 8.3.0 foundation build completed; CTest passes **31/31** when the test
  inventory runs from a Linux-native `/tmp` working directory. Running from the
  Windows bind-mounted build directory makes `renameat2(RENAME_NOREPLACE)` return
  `EINVAL`; the same built `safe-root-tests` binary passes all **88 cases / 9,094
  assertions** from `/tmp`. This is a bind-mount filesystem limitation, not a
  source change.
- GCC 8.3.0 linked Linux build against the pinned FreeRDP 3.32.1 SDK compiled
  `rdp-worker`, the Node IPC addon and all test targets. CTest passes **50/50**
  from a Linux-native build volume. The linked suite includes printer RDPDR
  unit/fixture coverage, not a connected remote print job or OS spool acceptance.
- `git diff --check`: passed.

The checks cover the fixed IPC vector, malformed lengths/flags/counters,
worker compilation and the linked native regression. They do not prove a
connected printer job, successful OS spooling, post-crash job cancellation,
real Astra/RED OS printing or generic-driver compatibility. Those remain
required before advertising printer redirection.
