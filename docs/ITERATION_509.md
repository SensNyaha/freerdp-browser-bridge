# Iteration 509 - Cross-platform test fixes, Linux closure, MSI policy and exact RED OS GCC 11

Unreleased release-preparation work on `release/0.8.0`. Public stable remains
**0.7.0**; no 0.8.0 tag, public archive or publication has been made. Public
0.7.0 artifacts stay immutable.

## Test-only compatibility fixes (`c06a589`)

- `tests/integration/free-rdp-log.test.mjs` now requests `framed-pipes`
  explicitly for its fake-worker spawn override. On Linux a foundation worker
  with `rdp-worker.ipc.json` otherwise auto-selects `unix-seqpacket-rws1`,
  which the stdio fake worker does not speak. Focused reruns passed on Windows
  (`4 passed / 1 skipped`) and Linux (`14 passed / 1 skipped`).
- `native/files/safe_root_tests.cpp` and `native/ipc/host_printers_tests.cpp`
  use `const auto&` loop bindings, fixing GCC 11 `-Werror=range-loop-construct`.
- `native/printers/cache_outbox_tests.cpp` parenthesizes comparison expressions
  passed to Catch2 inside generic lambdas, fixing GCC 11
  `-Werror=parentheses`. Test semantics are unchanged.
- Targeted native tests (`safe-root-tests`, `host-printer-cache-tests`,
  `ipc-tests`) pass **3/3** on Windows MSVC bundled
  (`build/509-windows-targeted-fixes.log`) and on GCC 8.3 foundation
  (`build/509-gcc83-targeted-fixes.log`).

## Verification closure

| Check | Result | Local evidence |
| --- | --- | --- |
| Full Linux `pnpm check` (GCC 8.3 / glibc 2.28 container with foundation binaries and linked managed-drive worker) | **1402 passed / 312 skipped / 0 failed / 0 cancelled**, 1714 total | `build/509-linux-check-final2.log` |
| Linux foundation build + CTest | **36/36 passed** | `build/509-linux-foundation.log` |
| Exact RED OS 7.3 native GCC 11.4.1 linked build + CTest | **57/57 passed**; `bridgeVersion 0.8.0`; source hash `e1d5f5b1…`; worker SHA-256 `916d3659…`; source tar SHA-256 `619f750f…`; owned build context removed | `build/current-validation/redos080-gcc11-linked.json`, `build/current-validation/redos080-gcc11-linked.log` |
| MSI database/policy extraction test (actual MSI tables + 7-Zip-extracted 4,195 files) | **2/2 passed** | `build/508-msi-policy-test.log`, `build/msi080-test/` |
| Linux application SBOM generation + artifact-only test | **passed**: 76 packages, 13 upstream documents, 106 files, 214 relationships, schema validated, override recorded | `build/509-linux-sbom.log` |
| Linux runtime image build + Syft SPDX scan | **passed**: image `sha256:516e7914…`, 304 packages (89 deb / 209 npm / 5 binary), 1,277 files, 1,154 relationships | `build/509-service-image-build.log`, `build/509-runtime-image-sbom.log` |
| Linux known-secret audit (UTF-8 / UTF-16LE) | **passed** for native/node/service-runtime/SBOM/SPDX inputs | `build/509-linux-secret-audit.log` |

Earlier Linux full-check attempts (`build/509-linux-check.log`,
`build/509-linux-check-final.log`) are retained: they exposed missing
foundation/linked binary paths and the fake-worker transport mismatch fixed in
`c06a589`; no assertion or timeout was weakened. The exact RED OS GCC 11 gate
required installing the missing lab toolchain (`g++ 11.4.1`, `cmake 3.25.1`,
`ninja 1.10.0`) on the RED OS guest; temporary source/build contexts were
removed and no installed service/program was left behind.

## Remaining gates

- Fresh hosted Windows Server 2025 and Ubuntu 24.04 standalone acceptance runs
  (actual installed MSI/DEB service lifecycle and upgrade/cleanup); local
  Windows MSI policy/lifecycle-adjacent checks, Linux package checks and owned
  Astra/RED OS upgrades pass.
- Wider V1 platform/application profiles and final release notes/provenance
  evidence plus explicit publication authorization. No 0.8.0 tag or public
  artifact exists; public 0.7.0 remains immutable.
