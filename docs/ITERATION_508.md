# Iteration 508 - Linux standalone 0.8.0 candidates and live 0.7.0-to-0.8.0 upgrades

Unreleased release-preparation work on `release/0.8.0`. Public stable remains
**0.7.0**; no 0.8.0 tag, public archive or publication has been made. Public
0.7.0 artifacts stay immutable.

## Delivered

- Built the Linux 0.8.0 standalone payload from the exact local 0.8.0 archives
  and production lock in the GCC 8.3.0 / glibc 2.28 container (`4301` payload
  files, `candidateOnly: true`; `build/508-linux-payload.log`).
- Built the local Linux candidate set in the ignored
  `build/release-0.8.0-standalone-linux/` directory:
  - `freerdp-bridge_0.8.0_amd64.deb` — 122,452,654 bytes, SHA-256
    `281917b9e6c45d48a318729553039e08d79fd30f00b0c0da45b07a6f665b9eaa`.
  - `freerdp-bridge-0.8.0-1.x86_64.rpm` — 123,049,162 bytes, SHA-256
    `5b49bbdacfee7bfa8cc990d3e26413c099b2ab529200a92bceece8c254379e17`.
  - `freerdp-bridge-0.8.0-linux-x64-gnu.tar.gz` (portable) — 122,811,317
    bytes, SHA-256
    `d5d70123be8b66f65b57f8f7ef2221a2029bcd8b9cb42ac30f9fa1ca98d6d696`.
  - `freerdp-bridge-0.8.0-corresponding-source-linux-x64-gnu.tar.gz` —
    4,007,420 bytes, SHA-256
    `6eb369befda39cc3b6deb82b48c52a4140659c9bb8d5b5d403a01b32f132a0e9`.
- Verified the Linux artifacts in isolated Linux environments:
  - DEB extraction/policy/mode/maintainer-script test 1/1 passed
    (`build/508-linux-deb-portable-tests.log`).
  - Portable relocation, packaged runtime lifecycle, host inventory and
    managed-file startup/refusal checks 1/1 passed; packaged version `0.8.0`,
    USB inventory `available` / count `0`, no certificate approved
    (`build/508-linux-deb-portable-tests.log`).
  - RPM gzip payload, noreplace config, ownership/modes/digests and extracted
    bytes test 1/1 passed (`build/508-linux-rpm.log`).
- Ran actual installed upgrades on the owned Linux lab guests using the
  immutable public `v0.7.0` packages as the seed and the new 0.8.0 candidates
  as the target. Each test exercised fresh install of 0.7.0, inventory as the
  service account, upgrade to 0.8.0 while a worker was pending, old-session
  refusal, certificate strict/prompt refusal, crash recovery, reinstall with
  configuration preserved, uninstall, retained default configuration, owned
  context removal and post-test preflight:
  - Exact Astra Linux 1.7.5 (`owned-astra-1.7.5`): public 0.7.0 DEB
    `5957dc22...` (122,254,156 bytes) to 0.8.0 DEB `281917b9...`; all checks
    passed, inventory records for 0.7.0/0.8.0 reported `limit`/`3` devices,
    retained default `bridge.json`; cleanup and preflight passed
    (`build/508-upgrade-astra.log`,
    `build/current-validation/upgrade080-evidence/result-astra.json`).
  - RED OS 7.3 (`owned-redos-7.3`): public 0.7.0 RPM `a155601a...`
    (122,800,226 bytes) to 0.8.0 RPM `5b49bbda...`; all checks passed,
    inventory records for 0.7.0/0.8.0 reported `available`/`2` devices,
    retained default `bridge.json.rpmsave`; cleanup and preflight passed
    (`build/508-upgrade-redos.log`,
    `build/current-validation/upgrade080-evidence/result-redos.json`).

## Still open

- Fresh hosted standalone acceptance for Windows Server 2025 and Ubuntu 24.04
  (`standalone-release.yml` / installer workflow), including Windows actual
  installed MSI lifecycle and MSI database/policy extraction test. Local
  Windows MSI/portable candidates from Iteration 507 remain local candidates.
- Full Linux `pnpm check`/CI, exact native RED OS GCC 11 platform matrix,
  Linux artifact SBOM/known-secret audits and any remaining platform profiles.
- Final release notes/scope-limitation publication, source/publication evidence
  and explicit authorization before any 0.8.0 tag or public artifact.

No product or tracked source code changed in this iteration.
