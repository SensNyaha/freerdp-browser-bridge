# Iteration 534 - Automatic FreeRDP-built smoke before merge

Pre-release process fix on `ci/freerdp-smoke` (base `master` `0feb809`; plus
pending documentation/TODO notes). No product version, wire contract or
published artifact changes; the workspace remains **0.8.0** and `v0.8.0` remains
immutable.

## Change

The automatic foundation CI builds with `BRIDGE_WITH_FREERDP=OFF`; the full
`bundled-native` workflow remains manual. This change adds an automatic
`freerdp-smoke` workflow for connection, IPC, protocol, native and build changes
on pull requests and pushes to `master`/`main`, with a manual dispatch option.
The workflow runs the pinned FreeRDP 3.32.1 build on Windows/MSVC and on Linux
at the GCC 8.3.0/glibc 2.28 baseline using the same pinned dependency cache,
builder inputs and cache keys as `bundled-native`.

`scripts/build-bundled.mjs --smoke` performs the exact configured bundled build
but builds only the native smoke targets (`rdp-worker`; plus
`rdp-runtime-directory` on Windows) without packaging, SBOM or full test
matrices. The new `tests/integration/freerdp-smoke.test.mjs` then verifies:

- linked worker startup, FreeRDP 3.32.1 version/capability expectation,
  heartbeat and joined exit with an empty runtime directory;
- strict TLS certificate refusal without a prompt, verified-peer claim or
  application bytes, while the worker remains responsive;
- explicit prompt refusal without application bytes;
- bounded close while awaiting a certificate prompt, joined process exit and
  empty runtime directory.

The smoke test skips on the foundation build for ordinary local runs but the CI
workflow sets `BRIDGE_FREERDP_SMOKE_REQUIRED=1`, so a missing linked worker
fails instead of silently skipping.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| `freerdp-smoke` workflow YAML lint | actionlint exit 0 | local check |
| Prettier parse/format check for workflow and smoke test | passed | local check |
| Smoke test against local `build/bundled` with `BRIDGE_FREERDP_SMOKE_REQUIRED=1` | **4/4 passed** in 1,990.7 ms / 2,440.3 ms (start/heartbeat/cleanup, strict refusal, prompt refusal, close during prompt) | `build/freerdp-smoke-local.log`, `build/freerdp-smoke-test.log` |
| `build:freerdp-smoke` option syntax/lint | `node --check`, ESLint and Prettier passed | local check |
| Local re-run of `build:freerdp-smoke` configure | blocked by pre-existing local `.deps` prefix/FreeRDP override state (`Dependency escaped local prefix`, stale SDK override receipt); no product/native source change | `build/freerdp-smoke-build.log`, `build/freerdp-refresh-local.log`, `build/freerdp-refresh-native.log` |
| Full workspace `pnpm check` (Windows canonical path, Node 24) | **1414 passed / 303 skipped / 0 failed / 0 cancelled**, 1717 tests | `build/iteration-534-pnpm-check.log` |
| Native CTest (unchanged native sources) | **36/36 foundation** and **56/56 bundled** passed | `build/iteration-534-ctest-foundation.log`, `build/iteration-534-ctest-bundled.log` |
| Hosted workflow execution | not run from local checkout | open |

## Next load-lab run

The next stand run remains a separate open verification task (SYS-01/SYS-04 and
related GFX-04/AUDIO-03/FILE-04 gates): combine active desktop, audio and a
large file transfer, repeat at controlled 5% and 10% packet loss, and record
p95 latency, queue depths, CPU and RSS bound to the exact source commit and
worker SHA-256 separately for Astra Linux 1.7.5/GCC 8.3 and RED OS 7.3/GCC 11.
This iteration does not claim that run or close those gates. During this
iteration the recorded Astra Linux 1.7.5/RED OS 7.3 lab endpoints were not
reachable from the workstation (bounded TCP probes timed out), and no active
audio source was confirmed, so no load-lab performance numbers are reported.
