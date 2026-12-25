# Changelog

Product release versions follow [the version policy](docs/VERSIONING.md).

## Unreleased

## 0.8.0 — in preparation

Scoped connection-core capability release; prepublication acceptance passes
exact npm/runtime archives, versioned checks, consumers, standalone candidates,
hosted Windows Server 2025/Ubuntu 24.04 acceptance and owned Astra/RED OS
0.7.0-to-0.8.0 upgrades. Stable public delivery remains pending; public stable
is still 0.7.0. [Accepted scope, exact archives and limits](docs/RELEASE_0_8_0.md).

- Add explicit authenticated HTTP CONNECT and SOCKS5 RDP proxy routes with IPv4
  and IPv6 endpoint/target validation and ambient-proxy suppression. Local
  fixture proxies and live lab XRDP checks pass; independently deployed proxy
  products and live proxy refusal/timeout profiles remain explicit CON-03
  limitations.
- Add explicit OpenSSL TLS security level and certificate server-name
  configuration with pre-start validation and capability gating.
- Add persistent certificate trust with explicit remember/forget decisions,
  strict changed/expired/wrong-name refusal and bounded private directory
  storage.
- Add bounded worker-replacement reconnect with joined old-worker retirement,
  token/lease invalidation, certificate-store recheck and sibling survival.
  Live authentication-refusal evidence and FreeRDP auto-reconnect cookies stay
  excluded under the explicit CON-05 limitation.
- Add optional manager idle-session timeout for inactive attachments and safe
  input release across reset, detach, close and reconnect; live owned-XRDP X11
  release checks pass on exact Astra 1.7.5 and RED OS 7.3.
- Add per-session FreeRDP diagnostic logging with native bounded redaction,
  default-off behavior and host-only callbacks.
- Keep inherited host printer/serial/parallel/Stage 8 paths experimental/private,
  opt-in and outside accepted 0.8.0 claims; physical redirection, OS file
  clipboard, RemoteApp/RAIL and remaining V1 matrices stay open.

## 0.7.0 - 2026-10-30

Bridge-host metadata inventory is published in ten exact npm packages,
five GitHub Releases and final standalone distributions. Eight fresh registry
consumers and final public installer/0.6.0 upgrade checks pass on Windows,
Ubuntu, Astra and RED OS. See [accepted scope and exact archives](docs/RELEASE_0_7_0.md#public-delivery).

- Add bounded bridge-host device inventory to the private worker and Node SDK,
  with CUPS/PCSC/libusb/device-node providers, explicit incomplete/refusal states,
  single-use discovery lifecycle and matching exports in all four adapters.
  Physical device redirection remains separately gated.
- Add an operator-only standalone inventory command, verified in exact portable
  and installed 0.7.0 distributions, including Linux service-account inventory.
- Join native download closure before completing HTTP responses, including
  empty files, so a following operation can reuse the session's file service.
- Prepare SHA-512-pinned source companions when dependency binaries are restored
  from cache; preserve strict source/SBOM verification in native npm packaging.

## 0.6.0 — 2026-10-29

Managed files and redirected drives are published in ten exact npm packages,
five GitHub Releases and final standalone distributions. Fresh Windows/Linux
registry consumers, four-platform installer acceptance and actual final
Astra/RED OS installed-service file/RDP checks pass.
[Accepted scope and exact archives](docs/RELEASE_0_6_0.md).

- Add opt-in session-managed storage and streaming HTTP file routes with
  authenticated ownership, opaque locators, bounded quotas, cancellation and
  worker-owned cleanup. Configure the policy in each Node adapter or the
  standalone server.
- Redirect selected sandbox scopes through guarded RDPDR drives, including
  the `thinclientDrives` alias and independently enforced read-only shares.
  Preserve Unicode file paths/content and bounded full share names.
- Support the tested Windows and XRDP file workflows: create/read/write,
  resize, rename, directory operations and deletion. Windows compatibility
  handles empty-root CREATE, standard NO_RECALL/no-follow opens and terminated
  preferred aliases. With audio off, Windows receives a guarded zero-format
  RDPSND companion without host sound, sample queues or audio publication.
- Keep OS file-manager Ctrl+C/Ctrl+V explicitly deferred:
  `clipboardFiles: false`. Managed drives and HTTP transfer do not implement
  file clipboard. Whole Stage 7, arbitrary-server compatibility and exact
  public 0.6.0 delivery acceptance remain open.

[Configuration, API and limits](docs/FILES.md),
[source and application evidence](docs/DEVELOPMENT.md#prepared-windows-managed-file-application-check).

## 0.5.0 — 2026-10-27

All ten exact npm packages are public as latest 0.5.0; five GitHub Releases and
OIDC workflows pass. Four fresh registry-only consumers pass per OS. All seven
final standalone files are public/downloaded/hash-verified; final public DEB/RPM
0.4.0 upgrades pass Astra/RED OS, separately from Windows/Ubuntu hosted acceptance.
Versioned checks retain eight desktop profiles and three actual PNG application
profiles with exact published native bytes. [Accepted scope and delivery](docs/RELEASE_0_5_0.md#public-delivery).

- Preserve Windows extended-length executable paths when launching the verified
  runtime recovery helper. A deeply installed npm runtime can be readable after
  canonicalization but fail CreateProcess with ENOENT without its path prefix.
  Recovery ownership, cohort hashes, deadlines and joined cleanup are unchanged.

- Add opt-in negotiated image clipboard alongside text/HTML. Allocation-free
  packed DIB/DIBV5 inspection and RGBA8 conversion, canonical DIBV5 writes,
  bounded C++/TypeScript inner records and versioned worker negotiation feed
  typed public image read/write operations over RWC1. Formats share controller
  authority, one transfer flight, item quotas, revision and joined revoke.
  Native DIBV5 write admission includes its header under the 16 MiB item cap.
  [Native contract](docs/CLIPBOARD_TEXT.md#shared-native-image-owner-in-development),
  [private IPC](docs/CLIPBOARD_IPC.md#private-image-handoff-in-development),
  [public control](docs/CLIPBOARD_CONTROL.md#image-control-extension-in-development).
- Add explicit image ClipboardItem Paste/Send/Get/Copy/Clear actions, bounded
  previews and independent image selection in the reference connection form.
  The browser byte client shares text/HTML credit, deadlines and cleanup. PNG
  conversion uses one disposable worker with cancellation and a finite deadline.
  Automatic conversion profiles cover non-square opaque pixels, representable
  alpha and near-16-MiB input; this does not promise arbitrary alpha/color-space
  fidelity or universal browser Clipboard API availability.
  [Actions and limits](docs/CLIPBOARD_BROWSER.md#explicit-image-actions-in-development).
- Verify named real Edge opaque PNG OS and RDP application roundtrips through
  Windows and Linux workers, including Linux RWS1/framed IPC, exact pixels in
  both directions, a newer remote revision, strict approved certificate and
  joined cleanup. Hosted and versioned npm/standalone acceptance remain separate;
  published 0.4.0 does not contain this image capability.
  [Actual application scope](docs/CLIPBOARD_BROWSER.md#actual-image-rdp-application-checkpoint).

## 0.4.0 — 2026-10-26

HTML implementation and versioned distribution acceptance pass. All ten exact
npm packages, five GitHub Releases and stable standalone installers are public.
Four fresh registry-only consumers pass on each OS; final public DEB/RPM upgrades
from 0.3.0 pass Astra 1.7.5 and RED OS 7.3.
[Public delivery and retained CI failures](docs/CLIPBOARD_BROWSER.md#040-public-delivery).

The source feature is merged at `6f21ce7`. Ten exact archives pass independent
Windows/Linux consumers and npm dry runs. Installed upgrades from 0.3.0 pass
Windows/Linux CI, Astra 1.7.5 and RED OS 7.3. Eight actual desktop profiles and
the actual Windows 0.4.0 HTML application roundtrip pass separately.
[Acceptance, exact archives and remaining delivery gates](docs/CLIPBOARD_BROWSER.md#040-versioned-distribution-acceptance).

- Add opt-in HTML clipboard alongside Unicode through native CLIPRDR, private
  IPC, public session/control API and explicit browser Paste/Send/Get/Copy
  actions. Preserve selected byte ranges and bounded static formatting without
  importing unselected context or executing markup. Both formats share one
  flight, quota, revision and revocation owner.
- Verify named Windows/Edge OS and remote-application roundtrips through Windows
  and Linux workers, including Linux RWS1/framed carriers, a new remote revision
  and cleanup. Verify explicit HTML refusal against the owned Unicode-only XRDP
  peer. These source profiles do not establish published 0.4.0 artifact support.
  [Contract, profiles and limits](docs/CLIPBOARD_BROWSER.md#html-selection-conversion-and-clipboarditem-actions-in-development).

- Add actual cross-principal runtime privacy gates to CI: Windows LocalService
  and distinct Linux UIDs cannot access or recover another owner's private
  live/sibling/orphan directories. Owner liveness and joined cleanup survive.
  This is test/CI acceptance; 0.3.0 archive bytes remain unchanged.
  [Evidence and limits](docs/RUNTIME_RECOVERY.md#cross-principal-acceptance).

## 0.3.0 — 2026-10-25

- Add bounded orphan runtime recovery to Node and all four adapters, with
  independent Node ownership endpoints, native exclusive marker locks and a
  verified worker/helper cohort. Live, uncertain, legacy and unknown content
  is preserved; no recursive deletion or process termination is used.
- Run standalone recovery before readiness. Support Windows elevated marker
  ownership without broadening directory or ACL grants. Preserve Linux helper
  executable permissions after npm installation and regenerate installed ELF
  cohort hashes after RPATH transformation.
- Keep physical helper capacity until confirmed close, with finite scanning,
  admission and cancellation budgets. Add exact installed-consumer recovery
  checks and explicit 0.2.5-to-0.3.0 installer upgrade acceptance.

Full linked checks pass Windows 1044/70 skips and Linux 1024/92; native CTest
38/39, eight exact adapter consumers, both portable formats, four installed OS
upgrade profiles and eight actual desktop profiles pass. Source, sanitizer/fuzz,
GCC8.3 and combined installer CI pass. All ten archive bytes are frozen.
[Exact acceptance, limitations and retained failures](docs/RUNTIME_RECOVERY.md#030-local-release-acceptance).
All ten exact npm archives and five GitHub Releases are public. Five OIDC
workflows, fresh registry-only consumers on both OSes, final standalone downloads
and public DEB/RPM upgrades on Astra/RED OS pass.
[Public delivery](docs/RUNTIME_RECOVERY.md#030-public-delivery).
The full original Stage 1/V1 and expanded Node/addon sanitizer matrix remain open.

### Preparation history (superseded by the acceptance above)

- Keep recovery-helper child capacity reserved through confirmed process/stdio
  close, including after a close deadline. At most four helper children can
  remain outstanding; logical failure or `exit` alone cannot admit another.
- Regenerate the worker/recovery-helper cohort from installed executable bytes
  after ELF RPATH replacement. Verify both staged and flattened cohorts before
  creating a native npm archive; mismatched installed artifacts are refused.
- Admit the bounded standalone recovery report before service readiness and
  leave managed directories to SDK recovery during Windows host restart.
  Windows supervisor and portable checks pass; Linux/installer release
  acceptance remains pending.
- Verify the native worker/helper cohort before enabling managed session
  directories. Add bounded `recoverRuntimeSessions` to Node and all four server
  adapters; preserve live/uncertain/legacy objects and join helper cancellation.
  Standalone invokes it before listening; installed startup/release acceptance
  remains pending.
- Add an internal native runtime recovery helper: independently check Node
  ownership, native marker locks, safe directory metadata and bounded contents;
  remove only known orphan metadata and an empty directory. Build/install a
  SHA-256 cohort manifest for the worker/helper. SDK activation remains pending.
- Add native schema-1 runtime ownership locks before worker HELLO. A concurrent
  worker cannot claim the same marker; malformed, linked and unsafe metadata
  is refused. SDK activation and automatic crash recovery remain in development.
- Refuse unsafe Linux runtime roots before starting a worker: foreign UID,
  group/other write permission and symlink roots now return the fixed
  `RUNTIME_DIRECTORY_REFUSED`. Existing directories are never repaired. Broader
  multi-user isolation and simultaneous crash recovery remain in progress.
- Use browser-compatible loopback ports consistently in adapter, external npm
  consumer and standalone tests. This removes intermittent Fetch `bad port`
  failures on hosts with low ephemeral port ranges; generated GitHub adapter
  tests include the shared helper and retain independent package imports.

## 0.2.5 — 2026-10-24

Accepted local standalone web service release: bounded public config/JWT owner
identity and approved RDP targets, private Node runtime, Windows supervisor,
portable ZIP/TGZ and MSI/DEB/RPM service installers. Windows/Ubuntu/Astra/RED OS
0.2.4→0.2.5 upgrade/lifecycle checks, eight actual desktop profiles and all four
exact npm adapter consumers on both platforms pass. Full linked checks:
Windows 1002/63 skips, Linux 977/90, zero failures; fresh native CTest36/37.
Hosted source/sanitizer/fuzz and combined installer verification pass.

Stable npm/GitHub/main installer publication and fresh registry-only consumers
remain separate gates; the unstable candidate is not the stable release.
[Local acceptance](docs/ITERATION_455.md), [service contract](docs/STANDALONE.md).
The original full V1 TODO remains open. Following delivery, cleanup and docs
consolidation, feature development continues in new tested/released branches
under the user’s updated instruction.

## 0.2.4 — 2026-10-23

Accepted local Express release with root middleware and same-port HTTP/HTTPS/WS.
Full checks: Windows 951 pass / 61 skips, Linux 928 / 87, zero failures. Fresh
CTest passes MSVC 36/36 and exact GCC 8.3 37/37. Ten exact README-complete
archives pass bounded audit, SensNyaha repository binding and npm dry-run;
all four external consumers/reinstall matrices and all eight versioned
Astra/RED OS Express desktop profiles pass. All ten exact npm archives and five
GitHub Releases are now public; hosted workflows and four fresh registry-only
consumers pass Windows/Linux. Nine existing names publish via OIDC; Express
uses its separately authorized initial approval and verified trust setup.
The old 0.2.3 approval queue remains stopped.
[Local release acceptance](docs/ITERATION_438.md),
[publication acceptance](docs/history/iterations/401-450.md#iteration-441).

- Implement Express 5 root middleware on the accepted HTTP core, retaining
  strict raw-body limits, selective upgrades and joined lifecycle. Add public
  type/browser exports, independent consumer checks and real-project guides.
  Feature checks pass Windows 951/61 and Linux 928/87, external/reinstall 11/11
  on both and all eight actual Astra/RED OS desktop profiles. Separate aligned
  release checks also pass; public publication remains separate.
  [Feature evidence](docs/history/iterations/401-450.md#iteration-435).

## 0.2.3 — 2026-10-23

Accepted node:http/node:https distribution with explicit same-port HTTP/WS
dispatch. Fresh aligned CTest: MSVC 36/36, exact GCC 8.3 37/37. Full checks:
Windows 941 passed / 61 skipped, Linux 918 / 87. Nine exact README-complete
archives pass audits/dry-run, external HTTP/NestJS/Fastify consumers and reinstall;
all eight versioned Astra/RED OS HTTP desktop profiles pass. Registry publication
remains separate. [Release acceptance](docs/ITERATION_433.md).

- Add the node:http/node:https adapter on its own branch:
  explicit same-port request delegation, selective WS ownership, bounded mounts
  and joined host-owned lifecycle. Windows/Linux external consumers and full
  checks, HTTPS/WSS and eight installed-package Astra/RED OS desktop profiles
  pass. Aligned release checks pass; registry publication remains separate;
  [feature evidence](docs/history/iterations/401-450.md#iteration-431).

## 0.2.2 — 2026-10-22

Accepted NestJS distribution with Express and FastifyAdapter. Fresh aligned
native CTest: MSVC 36/36, exact GCC 8.3 37/37. Full checks: Windows 932 passed /
61 skipped, Linux 909 / 87. Exact Windows/Linux NestJS and Fastify consumers,
uninstall/reinstall and eight versioned Astra/RED OS H.264/JPEG profiles pass.
Eight README-complete archives pass integrity audits and npm dry-run; registry
publication is pending. [Release acceptance](docs/ITERATION_429.md).

Subsequent publication is complete: all eight exact archives are public and
fresh registry-only Windows/Linux NestJS consumers pass strict TypeScript and
15/15 each. [Publication acceptance](docs/history/iterations/401-450.md#iteration-437).

- Add NestJS module on its separate feature branch: DI
  configuration, shared-port Express/FastifyAdapter routing and existing native
  session/media core. Windows/Linux external npm consumers, strict declarations,
  HTTPS/WSS, lifecycle/admission and real installed-package Astra/RED OS desktop
  profiles pass for both adapters. Aligned release checks pass; publication remains separate;
  [feature acceptance](docs/history/iterations/401-450.md#iteration-427).

- Add explanatory root README files to every publishable JS package and both
  native runtime templates. Check discovered packages during `pnpm check` and
  actual tarballs during native packaging/external Fastify consumer acceptance.
  The immutable 0.2.1 artifacts predate this requirement; README changes ship
  in 0.2.2 without changing earlier accepted bytes or the reserved adapter versions.

## 0.2.1 — 2026-10-22

Accepted Fastify distribution, immutable `v0.2.1`. Final full checks: Windows
915 passed / 61 skipped, Linux 892 / 87 skipped; clean linked native CTest
MSVC 36/36, GCC 8.3 37/37. Exact Windows npm/Linux pnpm consumers and current
Astra/RED OS installed-package desktop profiles pass.
[Final acceptance and registry publication status](docs/ITERATION_424.md).

All seven exact accepted archives are now published to npm as 0.2.1. Public
integrity checks and fresh registry-only Windows/Linux consumers pass, including
strict declarations, host HTTP/WS coexistence and actual native TLS rejection.
[Publication evidence and package links](docs/history/iterations/401-450.md#iteration-426).

- Fastify 0.2.1 embedding with encapsulated prefixed HTTP/WS,
  host-owned upgrade dispatch, bounded optional session diagnostics and packaged
  reference browser assets. External npm/pnpm consumers and actual Astra/RED OS H.264/JPEG,
  resize/restoration and reattachment pass with installed native npm packages.
  [Implementation/evidence](docs/history/iterations/401-450.md#iteration-419), [usage](docs/FASTIFY_USAGE.md).
- Matching native runtime packages include ready worker/IPC components,
  private FreeRDP dependencies, notices and pinned LGPL corresponding sources
  with their exact build recipes/patches. Installation requires no compiler
  or system FreeRDP. Windows x64 and Linux x64/glibc are the supported package
  profiles; this does not imply arbitrary OS/CPU support or new device support.
  [Runtime installation](docs/NATIVE_NPM_RUNTIME.md).
- MIT license for project-owned code, as selected by the user. Third-party
  dependency notices retain their own terms.

## 0.2.0 — 2026-10-22

Stable `v0.2.0`. Final checks: Windows 905 passed / 61 skipped; Linux 882 /
87 skipped; native CTest MSVC 36/36 and GCC 8.3 37/37. Full V1 and installer
acceptance remain open. Fastify same-port npm integration targets **0.2.1**
on its own feature branch under the explicit [0.2.x delivery policy](docs/VERSIONING.md).

- Product/native versions and package/runtime/SBOM archive selectors agree on
  the release version; current archive selection preserves older releases.
  [Release preparation and artifact evidence](docs/ITERATION_418.md).
- GCC 8.3.0 source support for the required Astra Linux 1.7.5 target, retaining
  C++20 mode and bounded compatibility facilities in `bridge::compat`.
  Mandatory RED OS 7.3/GCC 11 and MSVC linked checks pass. Private CUPS,
  numactl and libfuse build corrections preserve the pinned dependency versions.
- Actual Astra and RED OS public Edge H.264/JPEG desktop, resize/restoration,
  viewer reattachment and cleanup. A bounded legacy XRDP format proposal is
  validated before pinned RDPSND ignores it; microphone policy remains gated.
  [Current evidence and retained failures](docs/history/iterations/401-450.md#iteration-417).
- Exact GCC 8.3 container foundation CI recipe, locally verified with CTest
  20/20; hosted execution remains separate. Strict installed Linux runtime
  closure and relocation pass. [Build/package evidence](docs/history/iterations/401-450.md#iteration-411),
  [CI scope](docs/history/iterations/401-450.md#iteration-413).

- Named owned XRDP 0.10.1 / prepared Tk / headed Edge Unicode Clipboard API
  roundtrip acceptance, including emoji/multiline text, repeated Copy and new
  RDP connections, permission refusal, revoke and joined cleanup. Adds an
  independent fixed Unicode-capable lab profile and a fixture Copy ownership
  notification; production code, native artifacts and dependency pins are
  unchanged. Full check: 900 passed / 61 skipped. [Evidence](docs/history/iterations/401-450.md#iteration-404).
  Old XRDP 0.9.x surrogate conversion and wider Stage 7 gates remain open.

## 0.1.0 — 2026-10-21

Stable practical MVP for the [named accepted profiles](docs/MVP_ACCEPTANCE.md).
All product manifests already declare 0.1.0; this release formalizes the stable
MVP boundary and adds a version consistency gate.

- Public Node API with one native FreeRDP worker per session; Windows and XRDP
  desktop, H.264/JPEG, cursor, resize and viewer reattachment.
- Actual Windows Unicode Clipboard API ↔ CLIPRDR ↔ Notepad in both directions,
  explicit permission/refusal/revoke and cleanup; keyboard/mouse acceptance.
- User-accepted Windows Opus/200 ms listening, including the joint 30-minute
  H.264/input/Clipboard observation. Measured discontinuities remain visible.
- Fresh-controller inherited-button recovery and bounded XRDP zero-trailer
  CLIPRDR normalization, with strict certificate verification and pinned inputs.
- Active owned-XRDP 30-minute observation, named CPU/RSS failure/cleanup cases
  and short two-account coexistence. Windows/Linux linked regression passes.

Evidence: [joint Windows](docs/history/iterations/401-450.md#iteration-403),
[active XRDP/current Release](docs/history/iterations/401-450.md#iteration-401),
[Windows/Linux regression](docs/history/iterations/401-450.md#iteration-402).
Run: [MVP runbook](docs/MVP_RUNBOOK.md).

Known limits include nonzero audio epoch/underflow counters, an earlier
unclassified Get failure, unaccepted repeatable XRDP Clipboard ownership and
the deferred full V1 device/drive/advanced-connection/platform matrix. These
remain recorded; stable MVP does not mean all V1 requirements are complete.
