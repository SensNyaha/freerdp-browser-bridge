# Iteration 518 - GFX decoder admission, resource caps and fuzz/sanitizer verification

Verification work on `feature/gfx-02-verification` (base `master` `23e447a`).
No product/native/wire source changed; evidence logs, container-built local
fuzz/sanitizer tools and documentation are added. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Scope verified

`GFX-02` requires fixed refusal of malformed/oversized GFX and AVC admission
inputs before allocation, no crash, bounded process memory and recovery of the
next valid frame; parser fuzz and sanitizer targets are to run where available.
The existing implementation already provides allocation-free
`admit_gfx_pdus` / `admit_avc_decode` guards, Gfx surface/cache budgets and
pre-decoder AVC SPS admission. This iteration supplies the missing independent
verification and records the exact runs.

## Evidence

### Linked native suites

The bundled Windows MSVC linked build (`build/bundled`) and the GCC 8.3.0
Linux-linked build in `bridge-gcc83-linux-linked` ran the same six relevant
CTest targets. All passed:

- `dvc-bounds-tests`: 148 cases / 8,838 assertions;
- `avc-tests`, `avc-admission-tests`: 6 cases / 124 assertions;
- `gfx-pdu-admission-tests`: 5 cases / 53 assertions;
- `gfx-message-gate-tests`: 9 cases / 896 assertions, including actual pinned
  RDPGFX/DRDYNVC SDK fixtures;
- `gdi-tests`: 13 cases / 36,398 assertions, including malformed/oversized AVC
  command refusal, unchanged pixels/revision and the following valid recovery
  frame after refusal and after rebinding.

Windows linked CTest: **6/6 passed**, `build/gfx02-windows-bundled-ctest.log`.
Linux GCC 8.3 linked CTest: **6/6 passed**,
`build/gfx02-linux-linked-ctest.log`.

Peak resident measurements for the Windows linked executables were collected
by polling the owned process while each suite ran:
`gfx-message-gate-tests` 95.5 MiB, `dvc-bounds-tests` 82.4 MiB,
`gdi-tests` 45.7 MiB, `gfx-pdu-admission-tests` 5.7 MiB,
`avc-admission-tests` 4.8 MiB (`build/gfx02-windows-linked-rss.log`).

### Linux Clang 18 ASan/UBSan build and parser fuzzers

A fresh `ubuntu:24.04` container with Clang 18 built the foundation
`-DBRIDGE_FUZZ=ON` targets with `-fsanitize=fuzzer,address,undefined`
(`bridge-gfx02-fuzz-img`). The sanitizer admission tests passed:
`avc-admission-tests` 124 assertions / 6 cases (peak 20,736 KiB) and
`gfx-pdu-admission-tests` 53 assertions / 5 cases (peak 4,480 KiB)
(`build/gfx02-sanitizer-tests.log`, `build/gfx02-linux-sanitizer-rss.log`).

Both parser fuzzers ran for 61 seconds each against their seeded corpora with
`-timeout=5 -rss_limit_mb=512 -max_len=65536` and no crash or sanitizer report:

| Fuzzer | Executions | Peak libFuzzer RSS | Evidence |
| --- | ---: | ---: | --- |
| `avc-admission-fuzz` | 865,865 | 261 MiB | `build/gfx02-avc-fuzz.log` |
| `gfx-pdu-admission-fuzz` | 3,717,269 | 265 MiB | `build/gfx02-gfx-fuzz.log` |

The fuzzers exercise hard and reduced trusted limits, truncated headers,
contradictory counts and malformed Annex-B/SPS inputs without allocation.
The container was removed after the run; build/source artifacts remain in
ignored `build/fuzz-linux` and `build/catch2-src` directories only.

## Result

**GFX-02** is closed for the named Windows linked/GCC 8.3 linked native suites
and Linux Clang 18 ASan/UBSan fuzz verification. This does not establish broad
server codec compatibility, total upstream DVC/OpenH264 allocations, pool
retention/RSS under long soak or negotiated remote AVC444 profiles; those
remain under GFX-01/CON-06/SYS-02/SYS-04 and the DVC hardening checklist.
