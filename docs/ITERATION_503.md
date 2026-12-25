# Iteration 503 - Scoped v0.8.0 release preparation and explicit predecessor

Unreleased release-preparation work on `feature/host-port-service`. The
workspace remains at **0.7.0** across all ten product manifests, CMake/native
version and standalone locks. No 0.8.0 version bump, tag, archive or public
delivery was created.

## Delivered

- Added explicit standalone upgrade-predecessor mapping `0.8.0 -> 0.7.0` in
  `scripts/standalone/upgrade-seed.mjs` (`f77e340`). Future unassigned minors
  (for example 0.9.0) continue to refuse; 0.8.1 resolves to the 0.8.0 line.
- Updated release-version and standalone manifest tests to cover the 0.8.0
  predecessor and reject older/same-version/missing/mixed installed upgrade
  receipts. The existing 0.7.0 and earlier historical seed controls remain.
- Added [RELEASE_0_8_0.md](RELEASE_0_8_0.md): proposed scoped candidate
  capabilities, explicit exclusions, and gates required before a version bump
  or publication.
- Updated [VERSIONING.md](VERSIONING.md), [CHANGELOG.md](../CHANGELOG.md),
  [TODO.md](../TODO.md) and [V1_ACCEPTANCE_MATRIX.md](V1_ACCEPTANCE_MATRIX.md)
  with the current preparation status and immutable 0.7.0 boundary.

## Scope summary

The proposed 0.8.0 candidate includes the accepted connection-core/security/
reliability slices recorded in the release document: explicit authenticated
HTTP CONNECT/SOCKS5 proxy routes, explicit TLS security level and certificate
server name, persistent certificate trust, bounded worker-replacement reconnect,
manager idle-session timeout, safe input release, and per-session FreeRDP
logging with native redaction. Open named limitations such as CON-03 independent
proxy profiles and CON-05 live authentication refusal must be closed or
explicitly scoped before publication.

Host serial/parallel redirection, host printer/cache and browser-spool printer
work, Gateway, RemoteApp/custom channels, restricted-admin/pass-the-hash,
auto-reconnect cookies, full V1 matrix/platform and physical-device gates remain
outside the proposed 0.8.0 release slice until their separate gates pass.

## Verification

| Check | Result | Local log |
| --- | --- | --- |
| Focused release seed/manifest tests (update seed, publisher seed and inventory release tests) | 19/19 passed | `build/503-release-seed-tests.log` |
| `pnpm version:check` | 0.7.0 product/native, 10 manifests | local command output |
| `pnpm build` | 9 workspace projects built | `build/503-build.log` |
| Targeted ESLint and Prettier checks for changed scripts/tests | passed | local command output |
| Full workspace `pnpm check` on unchanged product code `f7a2cf6` (iteration 502) | 1395 passed / 293 skipped / 0 failed, 1688 total | `build/502-check-final.log` |

No product runtime or native source changed in this iteration, so the
iteration-502 native/GCC/live evidence remains applicable; the new release
tooling is covered by the focused tests above.

## Open gates

1. Freeze an accepted release slice/`release/0.8.0` branch without unaccepted
   printer/host-port capabilities; resolve or explicitly record CON-03 and
   CON-05 limitations.
2. Only after that, align manifests/CMake/locks to 0.8.0 and run the full
   versioned Windows/Linux/GCC8.3/platform checks, exact npm/standalone
   candidates, 0.7.0-to-0.8.0 installed upgrades on all four target lab
   platforms, consumer checks, secret/SBOM/provenance audits and publication.
3. 0.7.0 remains the current public stable release and its artifacts stay
   immutable.
