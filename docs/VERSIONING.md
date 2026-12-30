# Product versions and release branches

Current public capability release: **0.9.0**, scoped policy-gated driver-free
RDPDR host-drive redirection plus the accepted post-0.8.0 transport/redirection
and named local/live capabilities across the SDK, four adapters and standalone
distributions. Private immutable `v0.9.0` is `880930d`; the public core `v0.9.0`
tag remains `514d11e`, while the hosted standalone manifest records
`sourceCommit` `2cb0fda` after explicit hosted-only test fixture and publisher
repairs (compare-verified as tests and two standalone publisher modules only).
All ten exact npm packages are latest 0.9.0 with matching SRI and registry
provenance subject digests; all five GitHub Releases/groups and OIDC workflows
are public. Public core foundation run `52708555840` and GCC 8.3 run
`52708555815` pass; standalone run `52708555727` builds, verifies and publishes
the seven final standalone files, manifest and checksum list (downloaded and
hash-verified). **Retained open public gate:** the separate post-publication
exact Windows MSI resource qualification fails Windows Server 2025 loopback NLA
with `RDP_CONNECT_FAILED` after an accepted certificate prompt; diagnostics
isolate forced `WINPR_NATIVE_SSPI=0` in 0.9.0 (a temporary native-SSPI override
passes). Public 0.9.0 bytes are immutable; the fix requires a separate aligned
follow-up release. [Public delivery, exact hashes and limits](RELEASE_0_9_0.md#public-delivery).
Published 0.8.0 artifacts/tags remain immutable. Explicit CON-03/CON-05 and
wider V1 gates remain open.

The accepted 0.9.0 upgrade predecessor is exactly **v0.8.0** (`0.9.1 -> 0.9.0`
for a patch line); unknown future minor seeds such as **0.10.0** still refuse.
Iteration 556 adds the seed/tests and records frozen scope; the ten manifests
and CMake/native project were aligned at **0.9.0** (Iteration 557, `811d616`),
and both standalone production locks bind exact local 0.9.0 archives from that
clean commit. Iteration 558 closes local prepublication gates: full versioned
`pnpm check` **1437 passed / 303 skipped / 0 failed / 0 cancelled** (1740
total), Windows bundled CTest **56/56**, GCC 8.3 container CTest **57/57**,
foundation CTest **36/36**, four exact-archive Windows consumers,
SBOM/known-secret audits, ten npm dry-runs and Windows standalone
candidates/lifecycle checks. Iteration 559 records public delivery, the post-tag
hosted-only fixes, the final public hashes/provenance and the retained Windows
MSI NLA failure. [Iteration 557](ITERATION_557.md),
[Iteration 558](ITERATION_558.md), [Iteration 559](ITERATION_559.md).

## Historical 0.8.0 delivery and 0.9.0 prepublication checkpoints

The following preserves earlier checkpoints; the then-current public release was
**0.8.0**.

Historical public capability release: **0.8.0**, scoped connection-core, proxy,
TLS/trust, bounded reconnect, idle-timeout, input-release and diagnostic
logging capabilities across the SDK, four adapters and standalone
distributions. Private immutable `v0.8.0` is `f58edde`; the public core tag is
`492ac33`. All ten exact npm packages are latest 0.8.0 with matching SRI and
registry provenance; final hosted standalone run `51800413447` passed Windows
Server 2025/Ubuntu 24.04 builds, installed 0.7.0-to-0.8.0 upgrades, publication
and post-publication Windows MSI LocalService/loopback-RDP/bounded-NTFS
qualification; public 0.8.0 files and limits are in
[RELEASE_0_8_0.md](RELEASE_0_8_0.md#public-delivery).

Historical public capability release: **0.7.0**, bounded bridge-host device
metadata inventory through the SDK, four adapters and standalone operator CLI.
Private immutable `v0.7.0` is `afc7f40`, merged into `master` at `52db030`;
the public core tag is `dbf6ca5`. All ten exact npm packages are latest 0.7.0,
all five OIDC workflows/Releases pass, and eight fresh registry consumers pass
on Windows/Linux (12 inventory and 15 synthetic-RDP managed-file profiles).
Seven final standalone files and the public checksum/manifest identities are
verified. Final 0.6.0-to-0.7.0 upgrades pass Windows Server 2025, Ubuntu 24.04,
Astra 1.7.5 and RED OS 7.3, including Linux service-account inventory.
Published native NTFS exhaustion and installed Windows MSI/LocalService/
loopback-RDP qualification also pass. Owned GNU test contexts are removed.
[Public delivery, exact hashes and limits](RELEASE_0_7_0.md#public-delivery).

The accepted 0.7.0 upgrade predecessor is exactly **v0.6.0**. Unknown future
minor seeds refuse.

The candidate `release/0.8.0` branch was created from shared baseline
`9d6a003`; candidate scope, residual experimental Stage 8 paths, excluded
features and required gates are tracked in [RELEASE_0_8_0.md](RELEASE_0_8_0.md).
Iteration 505 freezes those claims and records CON-03 independent proxy profiles
and CON-05 live authentication refusal as explicit 0.8.0 release limitations
while leaving both V1 gates open; the inherited Stage 8 paths stay outside
accepted claims under the documented experimental/private boundary. Iteration
506 aligns the ten manifests, CMake and both standalone production locks at
**0.8.0**, with the locks bound to exact locally built 0.8.0 npm/runtime
archives from clean source commit `e3dc8df`. A 0.8.0 release explicitly uses the
public **v0.7.0** as its standalone upgrade predecessor; Iteration 503 adds the
seed and manifest controls while unassigned future minors (for example 0.9.0)
still refuse. Iterations 507-509 close full Windows/Linux checks,
native/compiler CTest, exact-archive consumers, SBOM/secret/MSI-policy audits,
local standalone candidates and owned Astra/RED OS 0.7.0-to-0.8.0 upgrades.
Iteration 510 closes hosted Windows Server 2025/Ubuntu 24.04 standalone
candidate acceptance and hosted source CI after three retained candidate
attempts and narrow CI harness fixes. Final public publication and exact
public identities are recorded in [RELEASE_0_8_0.md](RELEASE_0_8_0.md#public-delivery).
[Iteration 504](ITERATION_504.md), [Iteration 505](ITERATION_505.md),
[Iteration 506](ITERATION_506.md), [Iteration 507](ITERATION_507.md),
[Iteration 508](ITERATION_508.md), [Iteration 509](ITERATION_509.md),
[Iteration 510](ITERATION_510.md).

The inherited printer-cache worker binding remains experimental/private,
opt-in only and outside accepted 0.8.0 claims. Public printer selection, RDPDR
print jobs and actual OS spooling remain unaccepted; the release does not
advertise them as delivered capabilities. Public 0.7.0 artifacts remain
immutable.

## Earlier 0.6.0/0.5.0 history

The following preserves earlier checkpoints; current release status is above.

Current public capability release: **0.6.0**, managed HTTP files and redirected
sandbox drives. Private immutable `v0.6.0` is `98b8f46`; the public core tag is
`21b4091`. All ten exact npm packages are latest 0.6.0, all five OIDC workflows
and GitHub Releases pass, and eight fresh registry-only projects pass on
Windows/Linux (15 native file profiles, synthetic RDP state explicitly named).
Seven final standalone files are downloaded and verified. Public DEB/RPM
0.5.0 upgrades and actual installed-service file/RDP checks pass Astra 1.7.5 /
RED OS 7.3, separately from hosted Windows/Ubuntu installer acceptance.
Named Windows application and portable/XRDP evidence retains exact native
byte identities. [Public delivery, hashes and limits](RELEASE_0_6_0.md#public-delivery).
Full Stage 7/V1, OS file clipboard and unaccepted resource/device gates remain open.

The accepted 0.6.0 standalone upgrade predecessor is exactly **v0.5.0**.
Unknown future minor seeds remain refused.

The accepted bridge-host device-inventory feature is merged into private
`master` at `8b2ef15` and public `main` at `188ca5a`. Separate `release/0.7.0`
aligns the ten workspace manifests and CMake project at **0.7.0** under the
new-capability minor rule. This version is not yet published. Both production
locks now bind the ten exact 0.7.0 npm archives with the external dependency
graph unchanged. Eight independent Windows/Linux adapter consumers pass twelve
native inventory profiles and fifteen managed-file regression profiles
(synthetic RDP state). Native CTest passes Windows 25/25 and 42/42, Linux 43/43.
Full versioned `pnpm check` passes at `cc13ac9`: Windows 1353 passed / 84 skipped,
Linux 1320 passed / 141 skipped, with zero failures or cancellations. Original
failures from the not-yet-advanced locks, missing Linux container init/reaper
and a Windows MSI download cleanup assertion remain retained. The unchanged
download suite passes both separately and in the full repeat; no product,
assertion or timeout was changed for those runner failures.
The separate [0.7.0 installer acceptance prerelease](https://github.com/SensNyaha/freerdp-browser-bridge/releases/tag/standalone-candidate-0.7.0-15af3cec1cc3)
contains six exact core archives. Public `release/0.7.0` at `ff744d6` selects
this candidate for hosted installer and 0.6.0 upgrade acceptance. A candidate
pointer refuses stable publication while it remains present.
Prepublication acceptance now passes all ten exact npm archives and seven
standalone files, including actual 0.6.0-to-0.7.0 DEB/RPM upgrades on Astra 1.7.5
and RED OS 7.3, service-account inventory, TLS, crash recovery and uninstall.
Actual RED OS/GCC 11.4.1 also passes linked CTest 43/43 with all 450 source files
verified, separately from the GCC 8.3 SDK and shipping runtime qualification.
All created remote test contexts are removed. The acceptance-candidate pointer
is removed before preparing stable publication; its immutable prerelease is
retained. [Exact prepublication evidence and limits](RELEASE_0_7_0.md).
Immutable public 0.6.0 artifacts remain unchanged. Public delivery is pending.
Inventory source,
backend/emulator, named Astra/RED OS metadata and installed npm-consumer checks
are accepted for feature merge at private executable-source `613ecfa` / public
`41cf7a90`, with subsequent documentation-only checkpoints.
[Source acceptance and limits](../DEVICE_REDIRECTION.md#inventory-source-feature-acceptance).
Physical printer/card/USB/port redirection remains separately gated.
`release/0.7.0` explicitly selects immutable `v0.6.0` as the standalone upgrade
predecessor. Seed and manifest controls require that exact predecessor on both
platforms and reject missing, mixed, older or same-version evidence. The new
controls fail before the implementation and pass after it; unknown 0.8.0 still
refuses. Actual versioned 0.6.0-to-0.7.0 installer upgrades now pass all four
named installer platforms; final public distribution acceptance remains required.

## Earlier release checkpoints

The following retains the prepublication scope; it is not the current status.

Current public capability release: **0.5.0**, negotiated image clipboard.
Feature/release branches are merged into shared `master`; immutable private
`v0.5.0` is `cec3b8e`, public core tag is `31dcee4`. All ten exact npm packages
are latest 0.5.0, all five OIDC workflows/GitHub Releases pass, and all four fresh
registry-only consumers pass on each OS. Seven final standalone files are
downloaded and verified; actual public DEB/RPM 0.4.0 upgrades pass Astra 1.7.5 /
RED OS 7.3, separately from hosted Windows/Ubuntu installer acceptance.
Three named PNG application profiles use the exact published native bytes.
[Public delivery, hashes and limits](RELEASE_0_5_0.md#public-delivery).
Full Stage 7/V1, file clipboard and unaccepted resource/device gates remain open.

The next managed-file capability targets **0.6.0** under the new-capability
minor rule and the user's delegated release numbering. Its explicit standalone
upgrade predecessor is **v0.5.0**, the current public release. Both platform
receipts must prove that exact upgrade; mixed, older, absent or same-version
predecessors remain refused. Unknown future minor seeds remain refused.
The failing-before manifest control and related standalone/version controls
pass on Windows (47) and Linux UID1000 (46) in `b52396e`.
The local `release/0.6.0` branch now aligns all ten product manifests and
the native project at 0.6.0. Versioned full checks, exact archives/production
locks, installed npm consumers and four actual Windows file application
profiles pass. MSI/DEB/RPM/ZIP/TGZ candidates and installed 0.5.0-to-0.6.0
upgrades pass hosted Windows/Ubuntu and named Astra/RED OS acceptance. Six
actual standalone file profiles and native RED OS/GCC 11.4.1 CTest 43/43 pass.
[Prepublication acceptance](RELEASE_0_6_0.md) is recorded; public npm/standalone
delivery and verification remain pending. Public stable remains 0.5.0.
Managed drives and HTTP transfer do not supply OS file clipboard; the explicit
`clipboardFiles: false` deferral and wider Stage 7 gates remain visible.


## Earlier delivery checkpoints

The following preparation checkpoints retain their historical scope.

Versioned 0.5.0 now passes the three named actual PNG RDP application profiles
with exact npm native bytes. Candidate installed-service run `40497112168`
passes Windows/Ubuntu 0.4.0-to-0.5.0 upgrades and seven distribution files;
publication is skipped. Named Astra/RED OS upgrades and final immutable stable
npm/standalone public acceptance remain open.
[Versioned acceptance](CLIPBOARD_BROWSER.md#versioned-050-image-application-acceptance).
The earlier preparation checkpoints below retain their historical scope.

Current release preparation is **`release/0.5.0`**, based on accepted image merge
`a1909bd`. Product/native manifests are now aligned at 0.5.0. Ten exact npm
archives and both standalone production locks agree, retaining the external
dependency graph and explicit immutable 0.4.0 upgrade predecessor. Four
independent exact-archive consumers pass on each OS, including image capability,
installed PNG assets, quota/codec checks, strict TypeScript and runtime recovery.
Full source-identical checks pass Windows 1230/71 skips and Linux
UID1000/CapEff=0 1186/120 skips, zero failures/cancellations; fresh linked CTest
passes Windows 40/40 and GCC 8.3 Linux 41/41. A proven Windows recovery long-path
failure is fixed in `adcde20`; its nine focused checks pass before the full runs.
Local `build/current-validation/image05-cohort-checks-acceptance.json` binds the
1380-file snapshot, source hashes, logs and consumer receipts. Windows candidate
MSI/ZIP are built; payload 10/10 and ZIP relocation/joined shutdown pass.
Hosted release checks, versioned RDP and installed upgrades/public delivery
remain open. **0.5.0 is not yet published or tagged**; public stable remains
0.4.0. The following checkpoints retain their historical preparation scope.

Image source acceptance passes at private `f922a9a` / public `794f9b7`, including
all required hosted jobs and the final full Linux runtime image scan.
[Source acceptance](CLIPBOARD_BROWSER.md#image-source-feature-acceptance)
permits merging the feature before preparing `release/0.5.0`; it does not
claim a versioned installer, npm publication or a new stable tag.

The developing image clipboard capability targets the next minor **0.5.0**
under the capability rule below. Its standalone upgrade predecessor is explicitly
**`v0.4.0`**. Seed/candidate/manifest tests require that exact predecessor in
both platform receipts and reject older, mixed or absent evidence; unknown
0.6.0 still requires a separate decision. The new seed tests fail before the
implementation, then all 13 focused checks pass. Full linked `pnpm check` passes
Windows 1227/71 skips and Linux UID1000/CapEff=0 1184/119 skips, zero failures.
Local `build/current-validation/image05-seed-acceptance.json` binds the source
snapshot and logs. This prepares release tooling only: product manifests remain
0.4.0, the image feature remains on its branch, and actual versioned installers,
registry publication and immutable 0.5.0 tagging require their own acceptance.

HTML source acceptance is merged into shared `master` at `6f21ce7`.
`release/0.4.0` is accepted and merged into shared `master` at `53b5edb`;
annotated `v0.4.0` is immutable. Public **0.4.0** includes ten exact npm packages,
five GitHub Releases and stable standalone installers. Four fresh registry-only
consumers per OS and final public Astra/RED OS upgrades pass.
[Delivery evidence](CLIPBOARD_BROWSER.md#040-public-delivery).
The new standalone minor boundary
explicitly uses **`v0.3.0`** as its upgrade seed. Wrong/mixed predecessors in
either platform receipt are refused; unknown future minor seeds still require
an explicit decision. The original seed-tooling checkpoint passes eleven
focused version/manifest/publisher checks,
including failing-before/passing-after 0.4.0 seed and receipt cases. These
tooling checks preceded the installed/public acceptance linked above.

Previous public release is **0.3.0** for verified runtime ownership and
bounded orphan recovery in Node, all adapters and standalone. The implementation
starts at `51283d1`; `release/0.3.0` includes the installed npm executable fix
`df95d74` and elevated Windows marker-owner correction `ee78be3`, followed by
the exact cohort pins in `915ac0c`. Candidate installer CI `40185826696`
passes Windows/Ubuntu 0.2.5-to-0.3.0 upgrades and combined artifact verification.
Named Astra/RED OS installed upgrades and all eight real desktop profiles now
also pass. [Local acceptance and frozen archives](RUNTIME_RECOVERY.md#030-local-release-acceptance).
This is a new capability outside the completed adapter/distribution 0.2.x
exception, so it uses a minor increment. Feature/release and delivery repair
branches are merged. All ten npm packages, five OIDC workflows, fresh consumers
on both OSes and final public standalone upgrades pass.
[Public delivery](RUNTIME_RECOVERY.md#030-public-delivery).
The original full Stage 1 and V1 gates are not closed by this feature.

Release tooling admits canonical bounded pre-1.0 minor versions. Standalone's
0.3.0 upgrade predecessor is explicitly `v0.2.5`; it is not inferred by
decrementing the patch component across a minor boundary. Existing 0.2.5's
historical seed is preserved. A future minor boundary requires an explicit
accepted predecessor. Local source/lock/candidate/publisher tests pass **38/38**,
workflow lint and Python lab-driver syntax checks pass; these do not accept a
real installer, registry publication or real RDP profile.

The prior accepted public release is **0.2.5**, standalone web service and
portable/MSI/DEB/RPM distribution with aligned JS/native packages. Local/native,
exact consumers, eight actual RDP profiles and all named installer-upgrade
checks pass. All ten npm packages, five OIDC workflows and four fresh registry-only
consumers on Windows/Linux pass; [public npm delivery](ITERATION_456.md).
Final main-push installer delivery, downloaded file integrity and actual final
DEB/RPM version upgrades on Astra/RED OS pass;
[public distribution acceptance](ITERATION_457.md);
[local release acceptance](ITERATION_455.md).

Prior stable release is **0.2.4**, identified by annotated
immutable `v0.2.4`: Express 5 root middleware with same-port HTTP/HTTPS/WS and
aligned JS/native packages. Full checks, ten exact archives, external consumers
and eight versioned Astra/RED OS Express profiles pass. All ten npm archives and
five GitHub Releases are public, with successful hosted workflows and four fresh
registry-only consumers on Windows/Linux. [Release acceptance](ITERATION_438.md),
[publication](history/iterations/401-450.md#iteration-441).

Prior stable **0.2.3** is identified by annotated immutable
`v0.2.3`: node:http/node:https embedding with explicit HTTP/WS dispatch and
matching JS/native packages. Final checks, exact consumers/reinstall and
versioned Astra/RED OS desktop profiles pass. Registry publication is separate.
[Release acceptance](ITERATION_433.md). User decision, 2026-10-24: keep this
version archived, with its seven missing JS npm packages intentionally
unpublished; complete public 0.2.4/0.2.5 suffice. Preserve its immutable tag and
accepted archive bytes; do not resume manual approvals. [Decision](ITERATION_458.md).

Prior stable **0.2.2** is identified by annotated immutable
`v0.2.2`: NestJS module with Express/FastifyAdapter and matching README-complete
native/JS archives. Final checks and exact consumers pass; all eight archives
are public at accepted integrity and fresh Windows/Linux registry-only
consumers pass. [Release acceptance](ITERATION_429.md),
[publication evidence](history/iterations/401-450.md#iteration-437).

Prior stable **0.2.1** is identified by annotated immutable
`v0.2.1`. It adds accepted same-port Fastify embedding and matching native npm
packages; [release checks and limits](ITERATION_424.md). All seven exact npm
archives are published at 0.2.1 and pass fresh Windows/Linux registry consumers;
[publication evidence](history/iterations/401-450.md#iteration-426).
The prior immutable `v0.2.0` adds the accepted GCC 8.3 port and named real
Astra/RED OS desktop profiles; [its checks](ITERATION_418.md). The original practical
MVP remains **0.1.0**, by the user's 2026-10-21 decision, with immutable
`v0.1.0` and its [MVP acceptance](MVP_ACCEPTANCE.md). Neither release completes
the full original V1 plan. Major version zero still permits API evolution
under [Semantic Versioning](https://semver.org/), with the explicit project
delivery-series exception below.

The 2026-10-22 **0.2.0** compiler-port decision is completed through the separate
compiler feature and `release/0.2.0`: manifests, native checks, full Node checks
and named actual RDP acceptance have recorded evidence. A later feature branch
carrying the same manifest number is not the stable tagged snapshot. Existing
0.1.0 and 0.2.0 archive bytes and tags remain immutable.

Root/workspace `package.json` versions and CMake `project(VERSION)` use one
product version. `pnpm version:check` verifies their consistency; an explicit
release check is `node scripts/check-version.mjs 0.2.1`. It validates the
currently supported stable `MAJOR.MINOR.PATCH` form, not prerelease syntax.
FreeRDP/other dependency pins and public/private wire schema versions are
separate values. A product release never silently changes those contracts.

## Development and releases

Superseding user direction, 2026-10-24: after the current standalone delivery,
project cleanup and documentation consolidation, continue implementing TODO
features. Each feature uses a new branch and merges only after stable required
checks. Assign the next version according to scope/compatibility below and
publish the accepted aligned npm packages and standalone distributions promptly.
The earlier instruction to stop after cleanup is superseded. This does not
relax native/real-profile/installer acceptance or immutable release protection.

1. Develop each feature on its own branch. Record its tests and acceptance;
   merge only the completed, verified feature into shared `master`.
2. Keep release changes separate in `release/<version>`. Include only completed
   work, update the changelog and align all product version manifests. Do not
   collect uncommitted or unfinished work from another feature branch.
   Every npm package, including common libraries and platform runtimes, must
   ship its own explanatory root README. Run the source and exact-archive checks
   in [the publication contract](NPM_PUBLISHING.md); update examples/dependency
   versions for that release. README changes do not replace accepted archives.
3. Run the version guard, relevant regression and required real RDP/device
   gates. Merge the release branch after checks pass, then create an annotated
   immutable `v<version>` tag on the release commit. Never move an existing tag
   or replace its artifacts with different contents.
4. Development branches may retain the latest product version until release
   preparation; their commit/branch identifies unreleased work. Only the clean
   tagged commit with its recorded evidence is the stable release. Put changes
   since that tag in the changelog's Unreleased section.

Explicit delivery-series decision, 2026-10-22: **Fastify/npm embedding on the
existing application's port targets 0.2.1**, developed separately in
`feature/fastify-0.2.1`. Each next newly supported distribution variant advances
the final component in **0.2.x** (0.2.2, 0.2.3, ...), after that variant's
acceptance passes. This is the user's project-specific exception to the generic
capability rule below. Future format numbers follow acceptance order; a CPack
setting, draft API or local npm tarball is not accepted distribution support.

The user's subsequent adapter sequence fixes the next targets explicitly:
**0.2.1 Fastify → 0.2.2 NestJS → 0.2.3 built-in `node:http` → 0.2.4 Express**. Develop in
`feature/fastify-0.2.1`, `feature/nestjs-0.2.2` and
`feature/node-http-0.2.3` and `feature/express-0.2.4`, respectively. Complete each adapter's required
acceptance before merging and starting the next one. These are planned release
numbers until their gates pass. Fastify 0.2.1, NestJS 0.2.2 and node:http 0.2.3
now have accepted immutable tags, as does Express 0.2.4. The earlier request to stop after node:http is superseded by the explicit
Express addition. Other popular integrations require a concrete need and
separate acceptance; other distribution formats remain future options. Unassigned formats after this reserved sequence follow the
acceptance-order rule above.
All manifests/native artifacts remain aligned, published/tagged releases remain
immutable, and incompatible wire/API contracts still require explicit
negotiation/versioning and migration notes. [Delivery proposal](DISTRIBUTION_OPTIONS.md).

Outside that explicit delivery-series exception, compatible fixes use a patch
increment (for example 0.1.1); new capabilities
use the next minor version (for example 0.2.0). Before 1.0, incompatible API
changes also require a new minor version and explicit migration notes. After
1.0, incompatible API changes require a major increment. Documentation/test-only
changes need not trigger a product release by themselves. Prerelease manifests
require explicit tooling support before introduction.

Version 1.0.0 remains tied to the original Stage 0–10 V1 acceptance. The 0.1.0
MVP name does not accept managed drives, devices, Gateway/RemoteApp/reconnect
or other still-open gates. Existing Release flags/artifacts stay protected.
