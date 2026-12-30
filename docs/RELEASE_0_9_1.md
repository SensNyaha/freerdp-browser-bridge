# 0.9.1 release acceptance

## Status

**Prepublication acceptance — all local gates pass; no 0.9.1 tag, public
archive or publication has been made at this checkpoint.** Release branch
`release/0.9.1` was created from shared `master` `16f53ef` on 2026-12-30 after
merging the focused Windows NLA fix (`b0d3fb4`, merge `16f53ef`). The ten
product manifests and CMake/native project are aligned at **0.9.1** in
`6e5237d`; both standalone production locks are bound to the exact local
0.9.1 archives in `fb00b2b`.

This is a scoped patch release over published **0.9.0**, not a v1.0.0 release.
It fixes the retained public 0.9.0 post-publication Windows MSI qualification
failure while preserving all published 0.9.0 and 0.8.0 tags/artifacts. All
0.9.0 capabilities, V1 limitations and the unmerged USB/URBDRC isolation remain
unchanged. The explicit standalone upgrade predecessor is **v0.9.0**.

## Fix scope

- Ordinary Windows workers retain native SSPI. `WINPR_NATIVE_SSPI=0` and
  `OPENSSL_MODULES=<worker directory>` are now set only when the trusted
  caller selects restricted-admin mode (`NativeSessionWorker` derives this
  from validated restricted-admin config; direct `WorkerProcess` callers pass
  `start({ restrictedAdmin: true })`). Direct Windows restricted-admin
  `connect()` without that selected environment refuses with
  `RDP_SETTING_NOT_IMPLEMENTED`.
- Linux restricted-admin and installed OpenSSL legacy-provider behavior is
  unchanged. Restricted-admin password/NT-hash live and linked compatibility
  remains covered by the existing restricted-admin tests.
- Regression coverage: `worker-environment.test.mjs` asserts ordinary Windows
  worker env has neither WinPR override nor OpenSSL provider path and
  restricted-admin env has both; `security-boundary.test.mjs` asserts ordinary
  linked worker env omits both; `restricted-admin.test.mjs` asserts
  restricted-admin worker start selects the WinPR environment.
- The retained public 0.9.0 failure was Windows Server 2025 loopback NLA ending
  in `RDP_CONNECT_FAILED` after the accepted certificate prompt
  (`docs/RELEASE_0_9_0.md#retained-post-publication-windows-msi-qualification-failure`).
  The diagnostic native-SSPI override passed the exact 0.9.0 installed MSI
  flow, isolating this release fix to the worker environment.

## Verification

- Focused tests: **5/5** passed (`build/561-fix-focused.log`).
- Full `pnpm check` on the fix branch: **1438 passed / 303 skipped / 0 failed /
  0 cancelled**, 1741 tests (`build/561-fix-check.log`).
- Full `pnpm check` on `release/0.9.1` with updated locks: **1438 passed / 303
  skipped / 0 failed / 0 cancelled**, 1741 tests, 739.8 s
  (`build/561-release-check.log`).
- Windows bundled linked build + CTest: **56/56**; worker reports version
  `0.9.1`, `gitCommit 6e5237d`, FreeRDP `3.32.1`
  (`build/561-windows-bundled.log`).
- GCC 8.3.0/glibc 2.28 linked container build (`BRIDGE_NODE_IPC=ON`) + CTest:
  **57/57**; worker reports `0.9.1`, `gitCommit 6e5237d`
  (`build/561-linux-gcc83-build.log`, `build/561-linux-gcc83-ctest.log`).
- Exact local 0.9.1 archives built from clean `6e5237d` in
  `build/release-0.9.1-archives/`; both standalone production locks advanced
  and all ten archive metadata/SHA-512 bindings verified
  (`build/561-local-archive-lock-verification.json`).
- Four exact-archive Windows consumers (**4/4**) pass strict TypeScript,
  framework/TLS/assets, host-inventory and synthetic-RDP managed-file profiles:
  `build/561-consumer-{http,express,nestjs,fastify}-win.log`.
- Windows SBOM generation/artifact-only validation pass
  (`build/561-sbom-generate.log`, `build/561-sbom-artifacts.log`); known-local
  secret audit over `freerdp-bridge-native-0.9.1-win64.zip` and
  `freerdp-bridge-sbom-0.9.1-win64.zip` passes in UTF-8/UTF-16LE
  (`build/561-secret-audit-win.log`).
- All ten exact archives pass isolated-config official `npm publish --dry-run`
  with matching SHA-512 (`build/release-0.9.1-artifact-audit.json`,
  `build/release-0.9.1-npm-dry-run.json`, `build/561-npm-dry-run.log`).
- Windows standalone candidates built from the exact archives and locks
  (`candidateOnly: true`, 4212 payload files):
  - host supervisor build/CTest **1/1** (`build/561-standalone-host.log`);
  - `freerdp-bridge-0.9.1-win32-x64.msi` — 37,057,244 bytes, SHA-256
    `ba971d79a115e2f6f91414f49677e39207330a09f7f3e77118ff915b530168f3`;
  - `freerdp-bridge-0.9.1-win32-x64.zip` — 48,180,469 bytes, SHA-256
    `017a9685ffd903d2abb41f354990fe10836235b989064858550542e1f887a50f`;
  - Windows standalone supervisor/live-worker tests **10/10**
    (`build/561-standalone-windows-test.log`); portable relocation/startup/
    cleanup test **1/1** (`build/561-standalone-portable-test.log`).
- Native archive hashes:
  - `freerdp-bridge-native-0.9.1-win64.zip` — 6,610,278 bytes, SHA-256
    `b68fb97c59d41d42e9f20ceac8e994bef772e820bb17fe292b416579aa9c40c5`;
  - `freerdp-bridge-sbom-0.9.1-win64.zip` — 32,711 bytes, SHA-256
    `5e4600203106ed1a797bfb600718c789286e8ee25ddfd585e032259a7ad5e69b`.
- Shipping worker hashes:
  - Windows `rdp-worker.exe`:
    `2725a0cb54122e86b36254e78d0ff375c3b3e6170ffdf971e4c1913324e282ec`;
  - Linux `rdp-worker`:
    `a2eb407cbf64d907b8bc3c1667d76eb7fa241f11a66f2409d36a2a16a537323d`;
  - Linux `rdp-ipc.node`:
    `1898c3d51a951b7509e140e815da26f2eff5a82382119cd17d68fad1908b1a72`.

## Exact local npm archives

These ten exact local archives were built from clean commit `6e5237d`, are
bound into both standalone production locks, and require separate hosted/public
publication and exact download verification.

| Package | Bytes | SHA-256 |
| --- | --- | --- |
| `@freerdp-bridge/api@0.9.1` | 122860 | `9c1fc416b101bfd827ba49cfd54ab48dc59e776f6aa72f6498a789cc7d1b2f39` |
| `@freerdp-bridge/config@0.9.1` | 17013 | `c3edf5a96f257c9d7f813b4a3889798065b8b093816c20dc6619da146298b378` |
| `@freerdp-bridge/express@0.9.1` | 6640 | `d0092ce68c823a8e0fcd3e5bf4b3d15f486e2f868e95230d431408c50b7a7156` |
| `@freerdp-bridge/fastify@0.9.1` | 5220 | `f744144a3fc45dc28d200423ee1d0e37dfff7b7eef37d85f845f471254c86a22` |
| `@freerdp-bridge/http@0.9.1` | 9176 | `333073f29415a640d660c9e9b4820e759bad5b61661c8f02cf53f6093d9bd9c1` |
| `@freerdp-bridge/nestjs@0.9.1` | 10071 | `5818aea06723cda7c4edfe28871b022c2ee45cadbad2e8c8bc9bbdfa3408e065` |
| `@freerdp-bridge/node@0.9.1` | 218595 | `0320c0c7ad0a498cf7aa2b82093b33d132e5e03d1d7281debcb05f42c6a5a44d` |
| `@freerdp-bridge/protocol@0.9.1` | 75562 | `bbba557191986947ed3905f7976e098d0eee06ec05c1219031f249d4266135c5` |
| `@freerdp-bridge/runtime-linux-x64-gnu@0.9.1` | 76905412 | `faa6a40c7185261aba967c0c755b0170e683f718ebf944b0c71c0fe45cf4293c` |
| `@freerdp-bridge/runtime-win32-x64@0.9.1` | 7198105 | `9e7974cd54f8535022f007cbd1459e47b6e28f4a3f8bcb04d5db11e1fbb088d6` |

## Remaining gates

1. Tag private `v0.9.1` on the final prepublication acceptance commit, export
   the five public source repositories with exact archives/audit/dry-run
   inputs, publish five GitHub Releases and ten npm packages via OIDC, and push
   public core main for hosted foundation/GCC 8.3 and standalone release.
2. Download and verify all public release/npm/standalone bytes, including the
   exact public Windows MSI post-publication qualification on Windows Server
   2025 loopback NLA/HTTP/RDPDR/bounded-NTFS. Record public delivery separately
   and keep 0.9.0/0.8.0 tags/artifacts immutable and all V1 limitations open.
