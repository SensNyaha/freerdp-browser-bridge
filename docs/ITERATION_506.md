# Iteration 506 - 0.8.0 version alignment and exact archive/lock binding

Unreleased release-preparation work on `release/0.8.0`. Public stable remains
**0.7.0**; no 0.8.0 tag, public archive or publication has been made. Public
0.7.0 artifacts stay immutable.

## Delivered

- `e3dc8df` aligned all ten product manifests and `CMakeLists.txt` at **0.8.0**
  for the unpublished branch, updated CHANGELOG/TODO/VERSIONING/release matrix,
  and recorded the frozen CON-03/CON-05 limitations and experimental Stage 8
  boundary from Iteration 505.
- Built exact local 0.8.0 npm/runtime archives from clean source commit
  `e3dc8df` (no product code changed in this iteration):
  - Windows MSVC Release linked stage/worker (`bridgeVersion: 0.8.0`,
    `gitCommit: e3dc8df`, FreeRDP 3.32.1) and `package-native-npm` runtime
    archive (`build/506-package-native-win.log`).
  - Linux GCC 8.3.0 container Release linked worker/runtime (same version and
    clean commit, FreeRDP 3.32.1) and `package-native-npm` runtime archive
    with all four Linux corresponding-source components
    (`build/506-gcc83-package-clean.log`).
  - Eight JavaScript package archives via `pnpm pack`; all ten `.tgz` candidates
    reside in the ignored local directory `build/release-0.8.0-archives/` and
    are not published or tagged.
- `d77dfd8` advanced both standalone production locks from 0.7.0 to **0.8.0**
  through `advanceStandaloneLockFromArchives`, preserving the external
  dependency graph and binding each platform's five exact archive SHA-512 and
  registry URL. `verifiedStandaloneCandidateArchives` confirmed both platforms'
  local archive bytes and metadata match the locks
  (`build/506-local-archive-lock-verification.json`).
- Updated [RELEASE_0_8_0.md](RELEASE_0_8_0.md), [VERSIONING.md](VERSIONING.md),
  [CHANGELOG.md](../CHANGELOG.md), [TODO.md](../TODO.md) and
  [V1_ACCEPTANCE_MATRIX.md](V1_ACCEPTANCE_MATRIX.md) for the aligned
  prepublication state.

## Verification

| Check | Result | Local log/receipt |
| --- | --- | --- |
| `pnpm version:check` / `pnpm npm:readme:check` | 0.8.0 product/native, 10 manifests / 10 npm READMEs | command output in `build/506-check-final.log` |
| `pnpm build` | 9 workspace projects built | `build/506-check-final.log` |
| Exact local archives vs both locks | 5 archives per platform match lock metadata/SHA-512 | `build/506-local-archive-lock-verification.json` |
| Targeted release/lock suites | 18/18 passed | `build/506-targeted-locks-clean.log` |
| Full `pnpm check` at aligned state (before clean Linux `gitCommit` archive rebind) | 1397 passed / 293 skipped / 0 failed / 0 cancelled, 1690 total | `build/506-check-final.log` |
| Full `pnpm check` repeat after final Linux archive rebind | 1396 passed / 293 skipped / 0 failed / 1 cancelled: Edge synthetic viewer audio-observation test exceeded its unchanged 15 s timeout; isolated unchanged rerun passed (7576 ms) | `build/506-check-final2.log`, `build/506-viewer-audio-isolated.log` |
| Windows MSVC Release linked CTest | 56/56 passed | `build/506-linked-ctest.log` |
| Windows foundation build + CTest | 36/36 passed | `build/506-foundation-ctest.log` |
| GCC 8.3 container CTest | 3/3 passed (`compiler-policy-tests`, `ipc-tests`, `certificate-tests`) | `build/506-gcc83-clean-build.log` |
| GCC 8.3 targeted assertions (clean `e3dc8df` worker) | Redaction 1134; logging schema v20 171; TLS v19 118; host port 174; proxy 27 | `build/506-gcc83-targeted-clean.log` |

An earlier full run (`build/506-check.log`) was stopped by the caller timeout
while still executing tests; it is retained. The Edge audio-observation timeout
in the final repeat is retained without weakening its assertion or timeout.
No product code changed; the earlier complete full pass used identical code and
differed only in the Linux runtime archive `gitCommit`/lock digest.

## Remaining gates

1. Repeat the full versioned `pnpm check` to closure on the final aligned state
   and record Linux full-check evidence.
2. Run exact-archive npm consumers, secret/SBOM/provenance audits, and actual
   standalone candidate packaging checks.
3. Build and verify the 0.8.0 standalone MSI/ZIP/DEB/RPM/portable candidates and
   run installed 0.7.0-to-0.8.0 upgrade/cleanup profiles with explicit v0.7.0
   seeds on Windows Server 2025, Ubuntu 24.04, Astra Linux 1.7.5 and RED OS 7.3.
4. Record source/publication evidence and explicit authorization before any
   tag or publication. Public stable remains 0.7.0 and its artifacts stay
   immutable.
