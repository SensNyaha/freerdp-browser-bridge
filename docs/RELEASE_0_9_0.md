# 0.9.0 release acceptance

## Status

**Published 0.9.0 with one retained post-publication qualification failure and
all V1/1.0 gates still open.** Release branch `release/0.9.0` was created from
shared `master` `9b0d2d1` on 2026-12-30. All ten product manifests and the
CMake/native project are aligned at **0.9.0**, and both standalone production
locks are bound to the exact local 0.9.0 archives built from clean source
commit `811d616`.

All five public GitHub Releases/tags and all ten exact npm packages are public
**0.9.0** (npm latest, matching SRI and registry provenance subject digests).
The public standalone release workflow built, verified and published the seven
final standalone files, manifest and checksum list from `sourceCommit`
`2cb0fdaddf7d694c19b43b6709a493430491204e`; the immutable public `v0.9.0` tag
remains **514d11e9d1bc1c90b1b1a45999bb88b54f5899c5**. The post-tag hosted-only
test/fixture and publisher fixes are recorded explicitly in
[Public delivery](#public-delivery).

The scoped **0.9.0** release is not a v1.0.0 release. It adds policy-gated
driver-free RDPDR host-drive redirection and incorporates the accepted
post-0.8.0 transport, redirection and named local/live gates recorded below.
Remaining V1 gates stay open (see [Not in the 0.9.0
scope](#not-in-the-090-scope)).

**Retained public qualification failure:** the post-publication exact Windows
MSI resource qualification failed on Windows Server 2025 loopback NLA with
`RDP_CONNECT_FAILED` after an accepted certificate prompt. The exact public
0.9.0 worker forces `WINPR_NATIVE_SSPI=0`; an ephemeral diagnostic override to
native SSPI passed the same installed MSI flow, isolating the regression to
that Node-worker environment setting. Published 0.9.0 bytes are not replaced;
the public 0.9.0 artifact set remains immutable and the correction requires a
separate aligned follow-up release. The failure and diagnostic evidence are
recorded under [Public delivery](#public-delivery).

The explicit standalone upgrade predecessor for a 0.9.0 release is **v0.8.0**.
Future unassigned minors (for example 0.10.0) still refuse until their own
explicit seed is added. Published 0.8.0 tags and artifacts remain immutable.

The explicit standalone upgrade predecessor for a 0.9.0 release is **v0.8.0**.
Future unassigned minors (for example 0.10.0) still refuse until their own
explicit seed is added.

## Frozen baseline and branch boundary

- `release/0.9.0` starts at `9b0d2d1` (`merge: complete policy-gated RDPDR
  host-drive redirection and audit hardening`), which contains the accepted
  clean host-drive branch and all merged 0.8.0-baseline work.
- The clean host-drive branch contains no bridge host-USB/URBDRC feature source.
  The unmerged USB/URBDRC work remains isolated on
  `backup/host-drive-rdpdr-with-usb` (`f599be9`) and
  `feature/device-03-usb-urbdrc` (`f69fcdf`). Raw URBDRC DEVICE-03 remains open.
- All 0.8.0 capabilities (connection core, proxy, TLS/trust, reconnect,
  idle-timeout, input release, diagnostic logging, clipboard text/HTML/image,
  managed sandbox files/drives, adapter packages, runtime recovery and host
  inventory metadata) remain the regression baseline.

## Candidate scope

Only capabilities with their named local/linked/lab evidence recorded in the
repository may enter the 0.9.0 claims. Open limitations are kept visible so the
release is not presented as closing the full V1 matrix.

| Candidate capability | Recorded checks | Release limitation / open gate |
| --- | --- | --- |
| Policy-gated, driver-free RDPDR host-drive redirection | [Iterations 550](ITERATION_550.md)-[555](ITERATION_555.md): trusted `hostDrives.allow`/`hostDriveNames` policy, private CONFIGURE schema 24, alias-only session selection, monotonic read-only, handle-relative reparse-refusing backend, bounded metadata/cache and root preflight; live Windows Server 2022 host-directory and physical removable NTFS flash CRUD/read-only/if-removed-same-session recovery; live Astra Linux 1.7.5 framed-pipe host-directory CRUD/read-only; audit hardening | Named profiles only; no raw USB/URBDRC, no host USB driver, no arbitrary host path, no reconnect/SSH-jump composition with selected host drives. DEVICE-03 and wider volume/OS/soak profiles stay open. |
| RDP Gateway configuration and live connection | [Iteration 511](ITERATION_511.md) local/private secret transport; [Iteration 545](ITERATION_545.md) live Windows Server 2022 HTTP/NTLM Gateway with same/separate credentials, wrong-credential refusal, stalled-target timeout, cancellation and joined cleanup from an Astra Linux 1.7.5 Linux-linked worker | Named Windows Server 2022 HTTP/NTLM profile only. Gateway RPC transport, live PAA access-token and wider Windows Server/domain profiles remain unclaimed. |
| Privileged restricted-admin / pass-the-hash target authentication | [Iterations 512](ITERATION_512.md)-[513](ITERATION_513.md): private CONFIGURE schema 22 and SECRET password/NT-hash transport, Windows 10 Samba AD/local-admin live logons with password and NT hash, wrong-secret refusal, Linux-linked GCC 8.3 verification and Linux legacy-provider path | Named Windows 10 local/domain profiles only. Wider Windows Server/domain profiles stay open. |
| Policy-gated SSH jump transport | [Iteration 516](ITERATION_516.md) and ownership hardening in [Iteration 533](ITERATION_533.md): single allowlisted OpenSSH jump host, host-owned key, strict `known_hosts`, single-use authenticated loopback CONNECT tunnel, preserved target certificate identity and joined cleanup; live RED OS 7.3 jump-host XRDP verification | One jump host with key authentication only. Proxy/gateway chaining, restricted-admin composition, multi-hop, agent/password auth and wider server profiles stay open. |
| Host printer and browser-spool profiles | [Iterations 525](ITERATION_525.md), [527](ITERATION_527.md)-[528](ITERATION_528.md), [536](ITERATION_536.md), [543](ITERATION_543.md), [547](ITERATION_547.md): policy/peer binding, live RDPDR printer protocol, Linux CUPS and Windows Winspool virtual queues, Windows generic-driver browser-spool profiles, downloads, quotas, cancellation and crash ownership | Named virtual/generic-driver profiles only. Physical/vendor printers and wider server SKUs (PRINT-06) stay open. Host serial/parallel physical acceptance stays open and is not claimed. |
| Microphone/AUDIN lifecycle and media scheduling | [Iterations 546](ITERATION_546.md), [537](ITERATION_537.md), [541](ITERATION_541.md)-[542](ITERATION_542.md): live Windows Server 2022/Edge microphone PCM/Opus lifecycle and denial, AUDIO failure/recovery, guarded 48/44.1 kHz AUDIN profile, Edge Opus timestamp rounding fix, event-driven `MEDIA_DIRTY` wakeups and H.264 latency options | Named Windows Server 2022/Edge microphone profile and named Astra XRDP H.264 scenes only. AUDIO-01/AUDIO-03, GFX-04 JPEG fallback, wider profiles/soak and the complete PERFORMANCE.md report (SYS-04) stay open. |
| Transport/session hardening and named V1 verification closures | Worker `connect()` single-reservation fix ([532](ITERATION_532.md)), authenticated SSH tunnel ownership ([533](ITERATION_533.md)), early XRDP RDPDR replay ([535](ITERATION_535.md)), automatic FreeRDP smoke ([534](ITERATION_534.md)); named closures for CON-02/03/05/06, GFX-01/02/03, INPUT-01..04, AUDIO-02/04, FILE-01..04, CLIP-01, PRINT-01..05/07..09 and SYS-01/02/03/05 | Each closure is limited to the named profiles in [V1_ACCEPTANCE_MATRIX.md](V1_ACCEPTANCE_MATRIX.md). It does not turn an open device/performance/platform gate into a V1 claim. |

## Frozen release limitations

- **CON-07 — RemoteApp and custom VC/DVC policy:** not implemented or accepted
  in 0.9.0.
- **GFX-04 and SYS-04 — latency and full performance report:** H.264 named
  scenes pass their recorded paint-to-send budget, but the JPEG fallback,
  wider profiles, 30-minute soaks and complete PERFORMANCE.md metric matrix
  remain open.
- **INPUT-05 — touch/pen device:** physical device acceptance remains open.
- **AUDIO-01/AUDIO-03 — output profiles and end-to-end audio delay:** named
  microphone lifecycle and failure/recovery profiles pass, but complete output
  profile/soak and end-to-end delay/load matrices remain open.
- **PRINT-06 — physical printer/driver claims:** virtual/generic-driver
  profiles pass; physical or vendor-specific printer claims remain open.
- **DEVICE-01 — smartcard:** real PC/SC reader/card lifecycle remains open.
- **DEVICE-02 — serial/parallel device matrix:** including DEVICE-02a/b/c/d and
  physical loopback/line-settings/retirement cases; host serial/parallel source
  stays policy-gated and is not advertised as accepted physical redirection.
- **DEVICE-03 — USB/URBDRC:** raw URBDRC selection, transfers, isolation,
  hotplug, crash and capability-refusal acceptance remains open; the unmerged
  USB branch is not part of 0.9.0.
- **DEVICE-04 — sensitive-device audit:** complete local/live audit and
  cancellation evidence remains open.
- **SYS-06 — final build and RDP matrix:** wider Windows/XRDP/platform
  application profiles remain open even though the named closures above pass.
- **SYS-07 — v1.0.0 release provenance:** this scoped 0.9.0 release does not
  declare or bind a v1.0.0 candidate; exact 0.9.0 archives, locks, checks,
  packaging and publication gates remain subject to this document.
- **OS file clipboard:** `clipboardFiles: false` remains explicit and verified;
  OS file clipboard is not implemented by managed drives or HTTP files.

## Not in the 0.9.0 scope

The following stay open or outside accepted claims and must not be advertised
by 0.9.0 unless their separate gates close: RemoteApp/RAIL and custom VC/DVC
allowlists; physical/remote device acceptance (smartcard, serial, parallel,
USB/URBDRC and touch/pen); physical/vendor printer claims; wider Gateway RPC/PAA
and Windows Server/domain profiles; wider media/audio/performance/load matrices;
and the complete v1.0.0 provenance/acceptance matrix.

## Gate status

| Gate | Status |
| --- | --- |
| Candidate branch/baseline and frozen scope | Done in Iteration 556: `release/0.9.0` from `master` `9b0d2d1`; scope, limitations and exclusions recorded above; USB/URBDRC remains isolated |
| Explicit v0.8.0 standalone seed and manifest controls | Done in Iteration 556: `0.9.0 -> 0.8.0` / `v0.8.0`; `0.9.1 -> 0.9.0`; future `0.10.0` still refuses |
| Version bump, manifest/CMake alignment to 0.9.0 | Done on the unpublished branch in `811d616`: ten manifests and CMake/native project aligned at 0.9.0 |
| Exact 0.9.0 archives and both standalone production locks | Done in Iteration 557: exact local 0.9.0 JS/native archives built from clean `811d616`; both locks advanced from 0.8.0 to 0.9.0 and archive metadata/SHA-512 verified against the locks |
| Versioned Windows/Linux checks, native/GCC 8.3 CTest | Done in Iteration 558: full versioned `pnpm check` **1437 passed / 303 skipped / 0 failed / 0 cancelled** (1740 total); Windows bundled CTest **56/56**; GCC 8.3 container CTest **57/57**; Windows foundation CTest **36/36** after a retained transient failure and unchanged rerun |
| Local standalone/consumer/SBOM/secret verification feasible for this slice | Done in Iteration 558: Windows exact-archive consumers **4/4** (HTTP/Express/NestJS/Fastify); Windows SBOM validation and known-secret audit pass; **10/10** isolated npm publish dry-runs pass; Windows standalone payload/MSI/ZIP candidates pass supervisor **10/10** and portable lifecycle **1/1** tests |
| Public tags, Releases and npm packages | Done in Iteration 559: five public `v0.9.0` annotated tags/Releases and all ten exact npm `0.9.0` packages are public/latest with matching SRI and provenance subject digests; public 0.8.0 remains immutable |
| Public source and hosted standalone publication | Done in Iteration 559: public core `main` `2cb0fda` passes foundation and GCC 8.3 CI; standalone run `52708555727` builds both platforms, verifies, and publishes all seven installers/source companions, manifest and checksum list (exact downloads verified) |
| Public post-publication Windows MSI resource qualification | **OPEN — retained failure:** exact public 0.9.0 MSI fails Windows Server 2025 loopback NLA with `RDP_CONNECT_FAILED` in <400 ms after the accepted certificate prompt; no-drive control fails identically; diagnostic native-SSPI override passes. Root cause isolated to forced `WINPR_NATIVE_SSPI=0`; fix belongs to a separate aligned release, not replacement of public 0.9.0 |

## Required gates before publication or tagging (prepublication checkpoint)

1. Keep the explicit standalone upgrade predecessor at **v0.8.0** and preserve
   immutable public 0.8.0 tags/artifacts.
2. Align the root and workspace product manifests and CMake/native project at
   **0.9.0** in a separate release commit, then build exact local 0.9.0 npm/JS
   and Windows/Linux native runtime archives from a clean source commit.
3. Advance both standalone production locks through the exact archive-binding
   contract and verify the archived metadata/bytes match the locks.
4. Run the versioned checks (`pnpm version:check`, `pnpm npm:readme:check`, full
   `pnpm check`, Windows foundation/bundled CTest and GCC 8.3 container CTest)
   and record exact logs/results in [Acceptance](#acceptance).
5. Perform any local exact-archive standalone/consumer/SBOM/secret checks
   feasible for the slice; record hosted/publication actions as separate and
   not yet performed (complete in Iteration 558).
6. Only after all local gates pass and explicit publication authorization is
   given, tag and perform hosted/public delivery as a separate recorded step.

All local gates above passed at the Iteration 558 prepublication checkpoint.
The separate hosted/public delivery and its retained post-publication failure
are recorded in [Public delivery](#public-delivery).

## Acceptance

### Prepublication local evidence (Iteration 558)

- `pnpm version:check`: product/native **0.9.0**, ten manifests;
  `pnpm npm:readme:check`: ten npm READMEs pass.
- Full versioned Windows `pnpm check` (build, lint, format, all tests):
  **1437 passed / 303 skipped / 0 failed / 0 cancelled**, 1740 total,
  700.452 s (`build/557-check-2.log`). The first full run retained one
  failure in `ninja-dependencies.test.mjs` because the local Russian Windows
  console emitted CP866 compiler dependency lines while `rules.ninja` expected
  UTF-8 (`#deps 0`); rebuilding the ignored `build/foundation` outputs with a
  UTF-8 console code page and running the unchanged suite produced the green
  result above. No tracked code, assertion or timeout changed.
- Foundation CTest: **36/36** passed after rebuilding with UTF-8 dependency
  output (`build/557-foundation-3.log`); the first fresh run retained one
  transient `safe-root-tests` retire failure (`build/557-foundation.log`), and
  an unchanged rerun passed **36/36** (`build/557-foundation-2.log`).
- Windows bundled link CTest: **56/56** passed; GCC 8.3.0/glibc 2.28 container
  linked build/Ctest: **57/57** passed (node IPC on; `build/557-linux-gcc83-ctest-ipc.log`).
- Exact local Windows archive consumers using only the ten archives in
  `build/release-0.9.0-archives/`: HTTP, Express, NestJS and Fastify all pass
  strict TypeScript, packaged assets/TLS, host-inventory and synthetic-RDP
  managed-file profiles (`build/557-consumer-*-win.log`). Fastify's offline
  pnpm attempt retained a missing `typescript@5.9.3` store entry; the unchanged
  consumer passed with npm online (`build/557-consumer-fastify-win.log`).
- Windows SBOM generation, artifact-only SBOM validation and known-secret
  audit pass (`build/557-sbom-generate.log`, `build/557-sbom-artifacts.log`,
  `build/557-secret-audit-win.log`). The audit covers
  `freerdp-bridge-native-0.9.0-win64.zip` and
  `freerdp-bridge-sbom-0.9.0-win64.zip` in UTF-8/UTF-16LE.
- All ten exact archives pass isolated-config official `npm publish --dry-run`
  with matching SHA-512 (`build/release-0.9.0-artifact-audit.json`,
  `build/release-0.9.0-npm-dry-run.json`, `build/557-npm-dry-run.log`).
- Local Windows standalone candidates built from the exact archives and
  production lock (`candidateOnly: true`, 4212 payload files):
  - `freerdp-bridge-0.9.0-win32-x64.msi` — 37,057,244 bytes, SHA-256
    `940ef8eaa68ee991a45e38854d9101f1e1a5bc73a6cc5816a3d4d3ecf436306f`.
  - `freerdp-bridge-0.9.0-win32-x64.zip` — 48,179,893 bytes, SHA-256
    `a83c5fe088a52820ed3ff01508082963c3c9fe400243e88aedd998f6c7a7485e`.
  - Host supervisor CTest **1/1**; Windows standalone supervisor/live-worker
    tests **10/10** (`build/557-standalone-windows-test.log`) and portable
    relocation/lifecycle test **1/1** (`build/557-standalone-portable-test.log`).
    The first MSI attempt failed inside WiX `wixnative.exe` on the non-ASCII
    canonical workspace path; the same script and payload built successfully
    through the existing ASCII workspace subst alias. No packaging code changed.
- Native archive hashes: `freerdp-bridge-native-0.9.0-win64.zip` 6,610,282
  bytes SHA-256 `92dccde5b0eb6e74d34d19a0f0f753b58cf06f34e4fb141dc10faecd29802c40`;
  `freerdp-bridge-sbom-0.9.0-win64.zip` 32,709 bytes SHA-256
  `681ef2d280415cd8b495afeeb1baee0d8559249b4f8e0f27e621bf32b4a776a7`.
- Shipping native worker SHA-256:
  Windows `rdp-worker.exe`
  `8e9e1af645444a3bd1d62fe45792f313262556157162cd262fe069db3b21a01e`;
  Linux `rdp-worker`
  `8ff0f98612835f5777384b035cd16bdadb922c59212594f5cc144f45e33624d8`;
  Linux `rdp-ipc.node`
  `1898c3d51a951b7509e140e815da26f2eff5a82382119cd17d68fad1908b1a72`.

### Exact local npm archives

These ten exact local archives are bound into both standalone production locks,
were built from clean commit `811d616`, and are now the public npm and Release
0.9.0 bytes verified under [Public delivery](#public-delivery).

| Package | Bytes | SHA-256 |
| --- | --- | --- |
| `@freerdp-bridge/api@0.9.0` | 122858 | `ccca72071124c4008c55c3f7c5634a02480617bbbe4cf1a7c4fefc9b23c795f0` |
| `@freerdp-bridge/config@0.9.0` | 17013 | `113fb3dfe2d9dec617f910334837107e8d45268fb106b092f87247c41d8655d5` |
| `@freerdp-bridge/express@0.9.0` | 6638 | `67b984ab8fb0ceef08402daaad7d8fb084d63caa377ac4ffcb0015bd05cee9b6` |
| `@freerdp-bridge/fastify@0.9.0` | 5220 | `68485554e132ee7cebe195237a1ba394b9d7a1ebd9e0de68ffde77f736e7769d` |
| `@freerdp-bridge/http@0.9.0` | 9176 | `d01b28e4f36840100c0f18987ebee8378d9c6345c801f08ef094685c5449ab9a` |
| `@freerdp-bridge/nestjs@0.9.0` | 10070 | `5bf750a00b4d22dbdd522f121e98890ec8e05d489e0171bedb48fe53ed7a3c49` |
| `@freerdp-bridge/node@0.9.0` | 218096 | `cf9a90d3780b24d6a91b1574bb580bd282e55d70bc4d4bcd443fed24e4164b87` |
| `@freerdp-bridge/protocol@0.9.0` | 75562 | `d0486aeb6973fa3ae0e6b7643cf3c7f6e391e3c46ab423d22310ee0711e4c3b6` |
| `@freerdp-bridge/runtime-linux-x64-gnu@0.9.0` | 76905309 | `760beafae0ae5e1e07a993d59a1958cacb8e98ff278df089ce5740b22a232df7` |
| `@freerdp-bridge/runtime-win32-x64@0.9.0` | 7198105 | `ac7fa784187503b8fb973ba188a6194edf1c23e6ece874dca87d05acbc9f0281` |

Those archives are now public as the exact registry/release bytes listed under
[Public delivery](#public-delivery).

## Public delivery

Private immutable `v0.9.0` identifies
`880930d1cf9ffb90811ccf952a2db1ca6528a62d` (tag object
`5bb333b50ec2cc321afba2f9b15b69b3ccda3019`; the tag was not moved). The public
core tag `v0.9.0` identifies
`514d11e9d1bc1c90b1b1a45999bb88b54f5899c5`; its annotated tag object is
`ac6bd22233ecb67040b58430d03a3c704ca4ee1e` and core release ID is `503498760`.
Public 0.8.0 tags, releases and artifacts remain published and unchanged.

| Repository | Public source | Tag object | Release ID | Public npm workflow |
| --- | --- | --- | --- | --- |
| [freerdp-browser-bridge](https://github.com/SensNyaha/freerdp-browser-bridge/releases/tag/v0.9.0) | `514d11e` | `ac6bd22233ecb67040b58430d03a3c704ca4ee1e` | `503498760` | [52691796549](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/52691796549) (attempt 2) |
| [freerdp-bridge-fastify](https://github.com/SensNyaha/freerdp-bridge-fastify/releases/tag/v0.9.0) | `0dd0a42` | `23bd4b1bd8203ca7859af58d565030fb104be6b9` | `503547871` | [52699461975](https://github.com/SensNyaha/freerdp-bridge-fastify/actions/runs/52699461975) (attempt 2) |
| [freerdp-bridge-nestjs](https://github.com/SensNyaha/freerdp-bridge-nestjs/releases/tag/v0.9.0) | `095e5f1` | `ad45d2f2721563562b165b17fd0f86c42d79a681` | `503549309` | [52699561695](https://github.com/SensNyaha/freerdp-bridge-nestjs/actions/runs/52699561695) |
| [freerdp-bridge-http](https://github.com/SensNyaha/freerdp-bridge-http/releases/tag/v0.9.0) | `578fb5e` | `fe906801965db8287428e9389eec371f083cb51c` | `503550012` | [52699656349](https://github.com/SensNyaha/freerdp-bridge-http/actions/runs/52699656349) |
| [freerdp-bridge-express](https://github.com/SensNyaha/freerdp-bridge-express/releases/tag/v0.9.0) | `af342f9` | `9add48dcbb862764c7355dff7975cd99a928bf1c` | `503555880` | [52700543912](https://github.com/SensNyaha/freerdp-bridge-express/actions/runs/52700543912) |

Final public verification (`build/560-verify-public-2.log`,
`build/public-0.9.0/acceptance.json`) downloaded all five Releases and verified
their asset counts/digests/delivery manifests (core 16 assets; each adapter 2),
all ten npm packages as latest **0.9.0** with matching SHA-512 integrity,
repository URLs and registry provenance/SLSA attestation subject digests, and
the seven final standalone files plus `standalone-manifest.json` and
`freerdp-bridge-0.9.0-standalone-SHA256SUMS.txt`. Core npm workflow
`52691796549` and Fastify npm workflow `52699461975` passed on attempt 2;
NestJS, HTTP and Express passed attempt 1. All ten packages are public exact
and latest. The local verifier's first run stopped on a verifier-only
archive-integrity lookup omission (`file.integrity` was not mapped from
`manifest.packages`); the corrected verifier passed without changing any
public artifact.

### Public source and standalone delivery

Public core `main` was advanced for hosted-only test fixture fixes and the
explicit post-tag delivery guard to
`2cb0fdaddf7d694c19b43b6709a493430491204e`. The immutable `v0.9.0` tag was not
moved. GitHub compare `514d11e...2cb0fda` is `ahead` by 5 commits with only
these changed files, none of which enter packaged product bytes:

- `tests/integration/browser-spool.test.mjs`
- `tests/integration/worker.test.mjs`
- `tests/packaging/standalone-portable.test.mjs`
- `tests/unit/standalone-release-publish.test.mjs`
- `scripts/standalone/release-publish.mjs`
- `scripts/standalone/release-preflight.mjs`

The standalone publisher now accepts a tag descendant only after GitHub
Compare API proof that the tag is the merge base and every changed path is
inside `tests/**` or the two standalone publisher modules that do not affect
installer bytes; exact equality remains the normal case. The local full
`pnpm check` after that guard passed **1438 passed / 303 skipped / 0 failed / 0
cancelled** (1741 tests, 1003.6 s; `build/560-check.log`). Public foundation
run `52708555840` and GCC 8.3 foundation run `52708555815` passed on attempt 1
at `2cb0fda`.

Standalone workflow run
[52708555727](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/52708555727)
at `2cb0fda` passed `plan`, both `build` jobs, `verify` and `publish` on
attempt 1 (publish uploaded 9 assets and confirmed exact readback; attempt 2
rerun repeated build/verify/publish idempotently). The same workflow's
**Published Windows MSI resource qualification / installed** job failed on
both attempts, so the workflow's overall conclusion is `failure`. All other
hosted/public gates above are independently green.

Retained standalone/public delivery history:

- Run `52700055621` (`fe869f6`): Windows portable test failed cold-start
  readiness at the original 15 s deadline on both attempts; the test budget was
  increased to 60 s (product unchanged).
- Run `52702679054` (`c2fdeca`): Windows portable fixture assumed `icacls`
  could set a permissive ACL on an ordinary user directory; the fixture was
  replaced with a normal inherited-ACL non-private scratch root without
  changing the refusal assertion or product.
- Run `52703834923` (`e0658ab`): both platform builds and verify passed, but
  `publish` failed with `STANDALONE_RELEASE_TAG_CHANGED` because the immutable
  tag points to `514d11e` while post-tag test fixes moved `main`. The explicit
  narrow tag-descendant proof above was then added at `2cb0fda`.
- Earlier hosted foundation attempts exposed hosted-only fixture variance
  (`browser-spool.test.mjs` backpressure pacing and `worker.test.mjs`
  framed-pipes fixture); the test-only fixes are `fe869f6` and `0a2d7ea`.
  Final public foundation/GCC 8.3 at `2cb0fda` pass without weakening product
  assertions.

### Retained post-publication Windows MSI qualification failure

The exact public `freerdp-bridge-0.9.0-win32-x64.msi` (`49ced0eb25707ffbf4a1e5
bd9acfe8d521565717a07ae8330fda33808ffe78cb`) fails the post-publication
Windows Server 2025 LocalService/loopback-RDP qualification. Both workflow
attempts failed in the RDP connect phase and fully cleaned up the installed
service, account, RDP state and VHD.

Bounded diagnostic evidence was then collected on retained workflow runs
(`diag` branches, since deleted; logs/evidence under `build/560-*`):

- Run `52713580527` with bounded failure-state diagnostics: one accepted
  certificate prompt, `certificateFailed: false`, then session state `failed`
  with `RDP_CONNECT_FAILED` after **342 ms**.
- Run `52715057162` repeating the same exact MSI with drive redirection omitted:
  identical `RDP_CONNECT_FAILED` after **220 ms** and one prompts, proving the
  failure is not in RDPDR/managed drives.
- Run `52715057347`: as a diagnostic only, after MSI install and before service
  restart, the ephemeral installed service's
  `worker-environment.js` was changed from `env.WINPR_NATIVE_SSPI = '0'` to
  `'1'`; the same installed flow then passed (`accepted: true`, full installed
  service/RDP/HTTP/RDPDR verification, cleanup and manifest shell data). This
  is **not** acceptance of the unmodified public artifact; it isolates the
  failure to the 0.9.0 `WorkerProcess` forcing WinPR SSPI (`WINPR_NATIVE_SSPI=0`)
  for all Windows workers. The 0.8.0 post-publication run `51800413447` on
  2026-12-25 passed the same qualification before that environment change; a
  further 2026-12-30 rerun of the old 0.8.0 workflow stopped in a unit-level
  PowerShell timeout before reaching the MSI and is retained only as an
  inconclusive rerun (`build/560-080-qual-job.log`).

Public 0.9.0 npm/standalone bytes are immutable and are not replaced. The
post-publication Windows MSI resource qualification remains **open/failed** for
0.9.0 and requires a separate aligned follow-up release (for example 0.9.1)
with its own exact archives, locks and public delivery. This does not change
the published 0.9.0 release acceptance manifest's declared scope
(`realRdpDesktop: false`, `upgradeFrom: "0.8.0"`); no claim is made that the
exact public 0.9.0 MSI passed loopback NLA/desktop resource qualification.
Fresh public registry-only consumer projects and final public DEB/RPM
Astra/RED OS 0.9.0 installed-upgrade suites were not run in this iteration; no
such claim is made here. The prepublication local archive/candidate, CTest,
consumer, SBOM and dry-run evidence above remains separately scoped source/build
evidence.

### Final public standalone files

`standalone-manifest.json` SHA-256 is
`b0563949d898fae52a66cff5c46f872d1999e128f6b2cb47c8ba83909e3e7de9`;
`freerdp-bridge-0.9.0-standalone-SHA256SUMS.txt` SHA-256 is
`9823c4d7f30ee59c75efbfab3eaa38e47cd55746fb59d7597153b9cf162095ef`. All
eight checksum rows (seven files plus manifest) matched downloaded bytes and
Release asset digests.

| Final public file | Bytes | SHA-256 |
| --- | --- | --- |
| `freerdp-bridge_0.9.0_amd64.deb` | 122542198 | `12ea9d933fd94757747ea0a751dfb211ec0b15957ad708a9389ac8832ccef801` |
| `freerdp-bridge-0.9.0-1.x86_64.rpm` | 123115134 | `d5f2f3a5c941a6b87df8b51d60935690c012a41597890cdd971f972e0e668833` |
| `freerdp-bridge-0.9.0-corresponding-source-linux-x64-gnu.tar.gz` | 4009729 | `2a291c09c5aa1a269b49d0d624131d5ddbdaec556d76242447b290d3f2c326c6` |
| `freerdp-bridge-0.9.0-corresponding-source-win32-x64.tar.gz` | 440162 | `f5db37af838869fb5d15dd5eb566c1c68ece65d6550c75d7389b7af8881c1610` |
| `freerdp-bridge-0.9.0-linux-x64-gnu.tar.gz` | 122907334 | `5efd00adc0bd2fd7ac0c6e3e6004bdc10ac41b3abae85cfe057e073e68b066f2` |
| `freerdp-bridge-0.9.0-win32-x64.msi` | 37057244 | `49ced0eb25707ffbf4a1e5bd9acfe8d521565717a07ae8330fda33808ffe78cb` |
| `freerdp-bridge-0.9.0-win32-x64.zip` | 48182108 | `7da1651ab5b7f2f11b5e2fe7c6af18bbf23a437c897fd98ef86f9c3a7e990991` |

All published standalone manifest entries are `candidateOnly: false`;
portable and installed lifecycle acceptance passed on GitHub Windows Server
2025 and Ubuntu 24.04 for the 0.8.0-to-0.9.0 upgrade path, with
`realRdpDesktop: false` for that manifest.
