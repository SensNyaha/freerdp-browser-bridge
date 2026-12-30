# Iteration 557 - 0.9.0 version alignment, exact archives and production-lock binding

Unreleased release-preparation work on `release/0.9.0` after shared `master`
`9b0d2d1`. Public stable remains **0.8.0** and its published artifacts/tags stay
immutable. No 0.9.0 tag, public archive or publication has been made.

## Delivered

- `811d616` aligned all ten product manifests and `CMakeLists.txt` at **0.9.0**
  on the unpublished branch and updated the release-preparation docs.
- Built the exact local 0.9.0 archive set from clean source commit `811d616`
  in the ignored `build/release-0.9.0-archives/` directory:
  - Windows MSVC Release bundled stage from the clean tree (`bridgeVersion
    0.9.0`, `gitCommit 811d616`, FreeRDP 3.32.1); bundled CTest **56/56**
    passed; `package-native-npm` produced the Windows runtime archive.
  - Linux GCC 8.3.0 / glibc 2.28 container linked stage rebuilt with
    `BRIDGE_NODE_IPC=ON` (to include `rdp-ipc.node` and
    `rdp-worker.ipc.json`), `bridgeVersion 0.9.0`, `gitCommit 811d616`,
    FreeRDP 3.32.1; CTest **57/57** passed; `package-native-npm` produced the
    Linux runtime archive with all four corresponding-source components.
  - Eight JavaScript archives via `pnpm pack` (`api`, `config`, `express`,
    `fastify`, `http`, `nestjs`, `node`, `protocol`).
- Advanced both standalone production locks from 0.8.0 to **0.9.0** with
  `advanceStandaloneLockFromArchives`, preserving the external dependency graph
  and binding each platform's five exact archive SHA-512/integrity and registry
  URLs. `verifiedStandaloneCandidateArchives` confirmed all ten exact archive
  bytes and metadata against both locks
  (`build/557-local-archive-lock-verification.json`).

## Exact local 0.9.0 archives

| Archive | Bytes | SHA-256 |
| --- | --- | --- |
| `freerdp-bridge-api-0.9.0.tgz` | 122858 | `ccca72071124c4008c55c3f7c5634a02480617bbbe4cf1a7c4fefc9b23c795f0` |
| `freerdp-bridge-config-0.9.0.tgz` | 17013 | `113fb3dfe2d9dec617f910334837107e8d45268fb106b092f87247c41d8655d5` |
| `freerdp-bridge-express-0.9.0.tgz` | 6638 | `67b984ab8fb0ceef08402daaad7d8fb084d63caa377ac4ffcb0015bd05cee9b6` |
| `freerdp-bridge-fastify-0.9.0.tgz` | 5220 | `68485554e132ee7cebe195237a1ba394b9d7a1ebd9e0de68ffde77f736e7769d` |
| `freerdp-bridge-http-0.9.0.tgz` | 9176 | `d01b28e4f36840100c0f18987ebee8378d9c6345c801f08ef094685c5449ab9a` |
| `freerdp-bridge-nestjs-0.9.0.tgz` | 10070 | `5bf750a00b4d22dbdd522f121e98890ec8e05d489e0171bedb48fe53ed7a3c49` |
| `freerdp-bridge-node-0.9.0.tgz` | 218096 | `cf9a90d3780b24d6a91b1574bb580bd282e55d70bc4d4bcd443fed24e4164b87` |
| `freerdp-bridge-protocol-0.9.0.tgz` | 75562 | `d0486aeb6973fa3ae0e6b7643cf3c7f6e391e3c46ab423d22310ee0711e4c3b6` |
| `freerdp-bridge-runtime-linux-x64-gnu-0.9.0.tgz` | 76905309 | `760beafae0ae5e1e07a993d59a1958cacb8e98ff278df089ce5740b22a232df7` |
| `freerdp-bridge-runtime-win32-x64-0.9.0.tgz` | 7198105 | `ac7fa784187503b8fb973ba188a6194edf1c23e6ece874dca87d05acbc9f0281` |

Shipping native worker hashes:

- Windows `rdp-worker.exe`: `8e9e1af645444a3bd1d62fe45792f313262556157162cd262fe069db3b21a01e`.
- Linux `rdp-worker`: `8ff0f98612835f5777384b035cd16bdadb922c59212594f5cc144f45e33624d8`.
- Linux `rdp-ipc.node`: `1898c3d51a951b7509e140e815da26f2eff5a82382119cd17d68fad1908b1a72`.

## Verification

| Check | Result | Local log/receipt |
| --- | --- | --- |
| `pnpm version:check` | `0.9.0` product/native, 10 manifests | command output in release prep |
| Windows bundled build + CTest | **56/56 passed**; worker `0.9.0`, `gitCommit 811d616` | `build/557-windows-bundled-2.log` |
| Windows `package-native-npm` | archive 7,198,105 bytes; SHA-256 `ac7fa784...` | `build/557-package-native-win.log` |
| GCC 8.3 container linked build (node IPC ON) + CTest | **57/57 passed**; worker `0.9.0`, `gitCommit 811d616` | `build/557-linux-gcc83-ctest-ipc.log` |
| Linux `package-native-npm` | archive 76,905,309 bytes; SHA-256 `760beafae...`; 4 source components | `build/557-linux-native-receipt.json` |
| Both standalone locks vs exact archives | all 10 archives match lock metadata and SHA-512 | `build/557-local-archive-lock-verification.json` |
| Windows foundation build + CTest | **36/36 passed** on unchanged rerun | `build/557-foundation-2.log` |

## Retained attempts and notes

- The first Windows dependency/stage build exposed a stale ignored `.deps`
  libusb SBOM from the earlier USB-overlay working tree (`portfile.cmake`
  SHA-256 `9ae270...` instead of the clean tracked port `174822...`). The clean
  dependency install was rebuilt with `native-build.ps1 -Task dependencies`
  from the tracked overlay; the bundled stage was then rebuilt and packaged
  (`build/557-windows-deps.log`). No tracked dependency recipe changed.
- The first Windows foundation attempt (`build/557-foundation.log`) had one
  `safe-root-tests` failure: `FileOperation::retire` returned `retained` (12)
  in the fresh-run ownership/quota test. The isolated case passed, and an
  unchanged full foundation rerun passed **36/36**
  (`build/557-foundation-2.log`); no test assertion or timeout was changed.
- The GCC 8.3 linked stage initially had `BRIDGE_NODE_IPC=OFF` in the cached
  test build directory, which omitted the shipping `rdp-ipc.node`/IPC manifest.
  It was reconfigured with `BRIDGE_NODE_IPC=ON`, rebuilt, retested 57/57 and
  reinstalled before packaging.

## Remaining gates

1. Run the full versioned `pnpm check` and record the exact result/log.
2. Perform any local exact-archive consumer/standalone/SBOM/secret checks
   feasible for this slice and record them distinctly from hosted/public
   delivery.
3. Update [RELEASE_0_9_0.md](RELEASE_0_9_0.md) acceptance evidence and obtain
   explicit publication authorization before any tag, publication or merge.
   Public 0.8.0 remains immutable.
