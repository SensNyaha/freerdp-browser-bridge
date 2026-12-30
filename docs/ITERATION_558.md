# Iteration 558 - 0.9.0 verification closure and prepublication acceptance

Unreleased release-preparation work on `release/0.9.0`. Public stable remains
**0.8.0** and published 0.8.0 artifacts/tags stay immutable. No 0.9.0 tag,
GitHub Release or npm publication has been made at this checkpoint.

## Verified gates

- `pnpm version:check` reports `productVersion 0.9.0`, `nativeVersion 0.9.0`,
  ten manifests; `pnpm npm:readme:check` reports all ten npm READMEs.
- Full versioned Windows `pnpm check` (build, lint, format, all tests):
  **1437 passed / 303 skipped / 0 failed / 0 cancelled**, 1740 total,
  700.452 s (`build/557-check-2.log`).
- The first full run (`build/557-check.log`) passed 1436 with one failure in
  `tests/integration/ninja-dependencies.test.mjs`: the local Russian console
  emitted CP866 `/showIncludes` lines while `rules.ninja` carried UTF-8
  prefixes, leaving `main.cpp.obj` with `#deps 0`. Rebuilding the ignored
  `build/foundation` objects with a UTF-8 console code page and running the
  unchanged full suite passed; no tracked code, assertion or timeout changed.
- Foundation CTest **36/36** (`build/557-foundation-3.log`); an earlier fresh
  foundation run retained one transient `safe-root-tests` `FileOperation::retire`
  failure (`build/557-foundation.log`), and an unchanged rerun passed 36/36
  (`build/557-foundation-2.log`).
- Windows bundled linked CTest **56/56** (`build/557-windows-bundled-2.log`);
  GCC 8.3.0/glibc 2.28 container linked build and CTest **57/57** with
  `BRIDGE_NODE_IPC=ON` (`build/557-linux-gcc83-ctest-ipc.log`).

## Exact-archive and local delivery checks

- Four independent Windows consumers using only the exact local 0.9.0
  archives in `build/release-0.9.0-archives/` pass strict TypeScript,
  framework/TLS/assets, host-inventory and synthetic-RDP managed-file profiles:
  HTTP, Express, NestJS (`build/557-consumer-*-win.log`) and Fastify
  (`build/557-consumer-fastify-win.log`). Fastify's offline pnpm attempt
  retained a missing `typescript@5.9.3` store entry; the unchanged consumer
  passed using npm online.
- Windows SBOM generation and artifact-only validation pass
  (`build/557-sbom-generate.log`, `build/557-sbom-artifacts.log`), and the
  known-local-secret audit passes over the 0.9.0 native and SBOM ZIPs in
  UTF-8/UTF-16LE (`build/557-secret-audit-win.log`).
- All ten exact archives pass isolated-config official `npm publish --dry-run`
  with matching SHA-512; durable local inputs
  `build/release-0.9.0-artifact-audit.json`,
  `build/release-0.9.0-npm-dry-run.json`,
  `build/557-npm-dry-run.log`.
- Windows standalone candidates built from the exact archives and production
  lock (`candidateOnly: true`, 4212 payload files):
  - host supervisor build/CTest **1/1** (`build/557-standalone-host.log`);
  - `freerdp-bridge-0.9.0-win32-x64.msi` — 37,057,244 bytes, SHA-256
    `940ef8eaa68ee991a45e38854d9101f1e1a5bc73a6cc5816a3d4d3ecf436306f`;
  - `freerdp-bridge-0.9.0-win32-x64.zip` — 48,179,893 bytes, SHA-256
    `a83c5fe088a52820ed3ff01508082963c3c9fe400243e88aedd998f6c7a7485e`;
  - Windows supervisor/live-worker packaging tests **10/10**
    (`build/557-standalone-windows-test.log`) and portable
    relocation/startup/cleanup test **1/1**
    (`build/557-standalone-portable-test.log`).
  - The first MSI attempt failed in WiX `wixnative.exe` on the non-ASCII
    canonical workspace path; the same script/payload succeeded via the
    existing ASCII workspace subst alias. No packaging code changed.
- Native archive hashes: `freerdp-bridge-native-0.9.0-win64.zip` 6,610,282
  bytes, SHA-256 `92dccde5b0eb6e74d34d19a0f0f753b58cf06f34e4fb141dc10faecd29802c40`;
  `freerdp-bridge-sbom-0.9.0-win64.zip` 32,709 bytes, SHA-256
  `681ef2d280415cd8b495afeeb1baee0d8559249b4f8e0f27e621bf32b4a776a7`.
- [RELEASE_0_9_0.md](RELEASE_0_9_0.md) now records the prepublication acceptance
  and the exact ten-archive table required by the public delivery exporter.

## Remaining gates

1. Create the annotated private `v0.9.0` tag on the prepublication acceptance
   commit and export the five public source repositories with exact archives,
   audit and dry-run inputs.
2. Publish GitHub Releases and npm OIDC packages in dependency order, push the
   public core main to run the standalone release workflow, and verify final
   public bytes/provenance and installed standalone artifacts separately from
   these local checks.
3. Record public delivery evidence and merge the accepted release branch while
   preserving immutable 0.8.0 artifacts/tags and all open V1 limitations.
