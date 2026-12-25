# Iteration 507 - Versioned closure, exact consumers, Windows standalone candidate and provenance audits

Unreleased release-preparation work on `release/0.8.0` at commit `a246dd6`.
Public stable remains **0.7.0**; no 0.8.0 tag, public archive or publication has
been made. Public 0.7.0 artifacts stay immutable.

## Delivered and verified

- **Full versioned check closure:** repeated `pnpm check` on the final aligned
  and lock-bound state passed **1397 passed / 293 skipped / 0 failed /
  0 cancelled**, 1690 total (`build/507-check.log`). The earlier retained Edge
  timeout (`build/506-check-final2.log`) remains recorded; no assertion or
  timeout was weakened.
- **Exact-archive npm consumers:** all eight independent consumers pass
  (`http`, `express`, `fastify`, `nestjs` on Windows and Linux) using the exact
  local 0.8.0 archives in `build/release-0.8.0-archives/`. Each checks strict
  TypeScript, no checkout imports, packaged browser assets, actual native TLS
  refusal, synthetic host-inventory metadata (no device opened) and synthetic
  RDP managed-file profiles. Logs: `build/506-consumer-*-win.log`,
  `build/507-consumer-http-linux.log`, `build/507-consumer-linux-other.log`.
- **Windows standalone candidate:** built the current `bridge-service.exe`
  host supervisor (`build/507-standalone-host.log`, CTest 1/1), a 4,194-file
  0.8.0 payload from the exact candidate archives, a 0.8.0 MSI
  (`build/standalone-msi-O5nfBV/freerdp-bridge-0.8.0-win32-x64.msi`, 36,999,616
  bytes, SHA-256 `e38826bb15e6a2717c488c85a92be4f867479eb4f76cab70efc5d4d91466a17f`)
  and a 0.8.0 portable ZIP
  (`build/standalone-portable-9X1O3I/freerdp-bridge-0.8.0-win32-x64.zip`,
  SHA-256 `b6aae5dd37bc879058625e1b82eab34af0f09da9dee28e6968493114694860fb`).
  Local `ci-build.mjs` wrapper execution hit two host/tool-cache issues (the
  first fresh Node extraction exceeded its unchanged 180 s step while Windows
  Defender warmed, and the freshly extracted WiX tree lacked the flattened
  `wixnative.exe` expected by `wix.exe`); after retaining that evidence and
  supplying the tool-cache copy, the direct MSI and portable steps passed. A
  fresh hosted workflow run remains required for final standalone acceptance.
- **Portable and Windows payload checks:** `tests/packaging/standalone-portable.test.mjs`
  1/1 passed (relocation with exact payload bytes, inventory status/count without
  names, managed-file startup/refusal/joined cleanup, no certificate approved;
  `build/507-portable-test.log`); `tests/packaging/standalone-windows.test.mjs`
  10/10 passed (startup diagnostic, stop-byte/parent-EOF/invalid-control/host-crash
  process-tree reclamation and six recovery refusals; `build/507-windows-bundle-test.log`).
- **SBOM and known-secret audit:** `node scripts/generate-sbom.mjs` passed on
  the architected Windows native ZIP (11 packages, 7 upstream documents, 57
  relationships, schema validated, FreeRDP override recorded;
  `build/507-sbom-generate.log`), `node scripts/test-sbom-artifacts.mjs` passed
  (`build/507-sbom-artifacts-test.log`), and
  `node scripts/audit-local-artifact-secrets.mjs --windows` passed for the native
  and SBOM ZIPs with the authorized local lab password over UTF-8/UTF-16LE
  (`build/507-secret-audit-win.log`).

## Still open

- Linux standalone MSI/DEB/RPM/ZIP/TGZ and corresponding-source candidate builds,
  fresh hosted standalone workflow runs, MSI database/policy extraction test and
  actual installed service lifecycle checks.
- Actual installed **0.7.0-to-0.8.0** upgrade/cleanup acceptance from the
  immutable public v0.7.0 seed on Windows Server 2025, Ubuntu 24.04, Astra Linux
  1.7.5 and RED OS 7.3 (and the separate exact RED OS native GCC 11 platform
  matrix); Linux full `pnpm check`/CI and Linux artifact SBOM/secret audits.
- Final release notes/scope-limitation publication, source/publication evidence
  and explicit authorization. No 0.8.0 tag or public artifact exists.
