# 0.8.0 release acceptance

## Status

**Prepublication acceptance has passed. Stable npm and standalone publication remain pending.** Public stable is 0.7.0 until public delivery is verified.

This is a scoped capability release over public 0.7.0, not a v1.0.0 release. It
does not close CON-03, CON-05, wider V1 matrices, physical device redirection,
host printer/serial/parallel redirection, RemoteApp/RAIL, or OS file clipboard.

## Frozen baseline and residual shared-branch scope

The accepted connection-core/proxy/TLS/trust/reconnect/diagnostics features
build on shared parser, transport and verified-peer foundations committed
alongside the ongoing Stage 8 printer and host-port work. A simple branch cut
cannot remove those earlier shared commits without reimplementing the accepted
features. Therefore `release/0.8.0` retains the shared history, while the
following Stage 8 work stays **experimental/private, opt-in only and outside
0.8.0 accepted capability claims**:

- host printer selection/cache binding, CUPS/Winspool adapters and browser-spool
  printer downloads;
- host serial/parallel policy, admission, adapters and port-activity audit;
- associated private verified-peer/printer-cache transport plumbing.

These paths require explicit trusted-host policy and are not default browser
capabilities. In Iteration 505 release policy accepts this documented
experimental/private boundary rather than removing or runtime-disabling the
inherited source: they are not part of the accepted 0.8.0 capability claims,
must stay opt-in, must not be advertised as delivered 0.8.0 features, and must
not be used to claim physical device, remote-printing or V1 acceptance. Making
any of them default or accepted later requires its own separate gates.

The explicit standalone upgrade predecessor for a 0.8.0 release is **v0.7.0**.
Iteration 503 adds that explicit seed and manifest controls while keeping the
product version unchanged; an unassigned future minor (for example 0.9.0)
still refuses.

## Frozen candidate scope

The candidate 0.8.0 release is a scoped capability release over the public
0.7.0 baseline, not a v1.0.0 release. Only capabilities with their named
local/linked/lab gates recorded may enter the release branch. The following
items form the frozen candidate slice; open limitations are recorded so they
are not presented as completed V1 matrix gates.

| Candidate capability | Recorded checks | Release limitation / gate |
| --- | --- | --- |
| Explicit HTTP CONNECT and SOCKS5 proxy routes, optional auth and IPv6 endpoints/targets | Linked Windows/local proxy tests, GCC 8.3 build, live Astra Linux 1.7.4/1.7.5 and RED OS 7.3 XRDP frames, headless Edge JPEG/H.264 frames | Recorded 0.8.0 limitation: verified with local authenticated proxy fixtures and SSH-forwarded lab XRDP, not independently deployed third-party proxy products; CON-03 full matrix stays open |
| Explicit OpenSSL TLS security level (`security.tlsSecurityLevel`) and certificate server name (`target.serverName`) | Config/protocol/native tests, linked Windows, GCC 8.3, live Astra Linux 1.7.4/1.7.5 and RED OS 7.3 XRDP | Wider server profiles remain under CON-06 |
| Persistent certificate trust (`CertificateTrustStore` / `DirectoryCertificateTrustStore`, remember/forget) | Local/native/linked tests, GCC 8.3, live three XRDP guests; changed/expired/wrong-name refusals | Wider Windows server profiles remain under CON-04/CON-06 notes |
| Bounded Node worker-replacement reconnect policy | Unit tests, linked tests, live transport loss/recovery, timeout exhaustion, token/lease refusal, sibling survival on Astra 1.7.4/1.7.5 and RED OS 7.3 | Recorded 0.8.0 limitation: live transport-loss/recovery and timeout evidence, while non-retryable authentication refusal is covered only by manager/linked tests; live authentication-refusal evidence remains open under CON-05; FreeRDP auto-reconnect cookies are excluded |
| Manager idle-session timeout (`timeouts.idleSessionMs`) | Config/unit tests and live Astra 1.7.4/1.7.5 and RED OS 7.3 XRDP attach/detach/retirement | Host attachment inactivity only; no remote keyboard idle policy |
| Safe input release across explicit reset, detach, close and reconnect | Unit/linked tests and live owned-XRDP X11 readback on exact Astra 1.7.5 and RED OS 7.3 | Legacy Astra 1.7.4 XRDP server abort excluded; Windows hard-loss and physical input gates stay separate |
| Per-session FreeRDP diagnostic logging with native redaction | Config/protocol/native/fake/linked tests, GCC 8.3 build/tests, live Astra 1.7.5 and RED OS 7.3 default-off/DEBUG/TRACE/filter checks | Bounded best-effort redaction, not a general free-text secret classifier; wider CON-06 settings remain open |

Existing 0.7.0 capabilities (API/browser desktop, managed files, adapter
packaging, runtime recovery, host-device inventory metadata) remain the
baseline regression scope for the versioned release checks.

## Frozen release limitations

These limitations must remain visible in the 0.8.0 release notes and capability
documentation. They are explicit scope boundaries, not V1 gate closures:

- **CON-03 (proxy profiles):** Explicit proxy routes, optional authentication
  and IPv6 handling are validated against the repository's loopback fixture
  proxies and live lab XRDP over SSH forwards. Independently deployed
  third-party proxy products, additional proxy authentication schemes, and
  live-route proxy auth-refusal/timeout profiles remain unverified and are not
  claimed by 0.8.0. The CON-03 V1 gate stays open.
- **CON-05 (reconnect authentication refusal):** Bounded worker replacement is
  validated live for transport loss/recovery, retry-deadline exhaustion,
  old-token/lease refusal, certificate-store recheck and sibling survival on
  the named XRDP guests. Non-retryable authentication/certificate refusal is
  validated by manager/linked tests only; live RDP authentication-refusal
  evidence (and wider Windows server profiles) remains open. FreeRDP
  auto-reconnect cookie handling is not included. The CON-05 V1 gate stays open.

## Not in the 0.8.0 scope

These remain open/unaccepted on the shared development branch and must not be
claimed or advertised by a stable 0.8.0 release unless their separate gates
close first:

- Host serial/parallel redirection and physical/remote device acceptance
  (DEVICE-02/DEVICE-04 physical/platform/application gates remain open).
- Host printer redirection, cache-worker binding and browser-spool printer
  (PRINT-07 through PRINT-09, live OS spooling/driver/recovery gates remain
  open).
- RDP Gateway configuration/live connection (CON-01/CON-02).
- RemoteApp/RAIL and custom VC/DVC allowlists (CON-07), restricted-admin /
  pass-the-hash policy, and FreeRDP auto-reconnect cookies.
- Full V1 graphics/input/audio/device/platform/performance/load/security
  matrices and wider exact native RED OS GCC 11 platform/application acceptance
  (SYS-01 through SYS-07); the native RED OS GCC 11 linked CTest 57/57 passes
  (Iteration 509), while wider platform/application profiles remain open.

## Acceptance

- Full versioned Windows `pnpm check`: 1397 passed / 293 skipped (`507-check.log`);
  full Linux (GCC 8.3/glibc 2.28 container) `pnpm check`: 1402 passed / 312
  skipped; zero failures or cancellations (`509-linux-check-final2.log`). A
  later canonical Windows rerun passed 1395 and retained two Edge PCM browser
  3-second timeouts (`510-check.log`); the unchanged isolated rerun of those 5
  tests passed (`510-edge-pcm-isolated.log`). Hosted foundation CI at the final
  public candidate passes the Windows MSVC full `pnpm check`, all four Linux
  compiler jobs and sanitizers/fuzz. Test-only `c06a589` compatibility fixes
  remain in place.
- Native CTest: Windows foundation 36/36 and linked 56/56; GCC 8.3 container
  CTest plus bounded allocation-tail checks pass; actual RED OS 7.3 / GCC
  11.4.1 linked CTest passes 57/57 with source hash `e1d5f5b1...` and worker
  SHA-256 `916d3659...`, reusing the GCC 8.3-built SDK and not claiming a
  dependency rebuild, Node addon or RDP test.
- Eight independent Windows/Linux exact-archive consumers pass strict
  TypeScript, framework/TLS/assets behavior, twelve native inventory profiles
  and fifteen managed-file regression profiles with synthetic RDP state. All
  ten exact archives pass isolated-config npm publish dry-run.
- Local Windows standalone candidates (MSI/ZIP) and Linux candidates
  (DEB/RPM/portable/source) pass package, relocation, payload inventory,
  startup/refusal and joined cleanup checks; MSI database/policy extraction
  passes 2/2. Linux application SBOM, runtime-image SBOM and known-secret
  audits pass.
- Actual installed 0.7.0-to-0.8.0 upgrades pass exact Astra Linux 1.7.5 and RED
  OS 7.3: immutable public 0.7.0 seed, service-account inventory, native TLS,
  non-root service, crash recovery, reinstall preserving configuration,
  uninstall, default retained configuration and owned context removal. These
  installer fixtures make no actual desktop RDP claim.
- Hosted standalone acceptance run 51770194202 passes Windows Server
  2025 and Ubuntu 24.04 builds from the exact core candidate archives, portable
  inventory, installed 0.7.0-to-0.8.0 upgrades, lifecycle checks and combined
  artifact verification (`candidateOnly: true`). Candidate artifacts were
  downloaded and hash-verified; final stable standalone files remain pending.
- Hosted source CI at public candidate `3d2c3872e3d00ad202b8d35511f51a9788a0a55d` passes foundation
  (Windows MSVC, four Linux compiler jobs and sanitizers/fuzz), GCC 8.3
  foundation and Windows file disk-full workflows: runs [foundation 51770194145](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194145), [GCC 8.3 51770194328](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194328), [Windows NTFS 51770194250](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194250), [standalone 51770194202](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194202).
- Retained failed attempts are recorded without weakening assertions or
  timeouts: the first public candidate attempt failed on GCC 8.3 UID-switch
  capability refusal and hosted Windows `Expand-Archive`; the second passed
  standalone acceptance but failed the sanitizer `ipc-fuzz` link. Fixes grant
  only `SETUID`/`SETGID` to the GCC 8.3 test container, use direct .NET ZipFile
  extraction, and link the existing printer-cache sources into `ipc-fuzz`.
  Exact npm archive bytes were unchanged across candidate attempts.

The shipping native archives were compiled at clean source commit
`e3dc8df`; later commits change release metadata, documentation, CI/test
harness and lock bindings only. Local
`inventory08-prepublication-acceptance.json` binds exact evidence and limits.

## Exact npm archives

| Package | Bytes | SHA256 |
| --- | --- | --- |
| `@freerdp-bridge/api@0.8.0` | 122063 | `bbb44ee0f77753141a02e0d337caf24e28c06ff93792fa02917c3e46460c6f9f` |
| `@freerdp-bridge/config@0.8.0` | 11549 | `21ec4dd69fc0634c2ec462d8e4380b3b121354fdbccd05632f1d3c3933b17c51` |
| `@freerdp-bridge/express@0.8.0` | 6638 | `8d509f456f8f55bd681601a5c03369282e3b96edc2fded631b624d58716733ac` |
| `@freerdp-bridge/fastify@0.8.0` | 5220 | `802212d4d9c6b922234e5becfbad97305dfcc6a15ca76eb35c6be47252b8e40f` |
| `@freerdp-bridge/http@0.8.0` | 9176 | `6ef6687dd88ef64c0491dba0c198070783bf1db1b9e3be7deb94f3427104a4b2` |
| `@freerdp-bridge/nestjs@0.8.0` | 10070 | `0588496526a381ed887152304fdf3f5b01f9aa1d86e16583cb14732e26469ff6` |
| `@freerdp-bridge/node@0.8.0` | 202763 | `6641f61f51c76c0091a2f79d5434b4a550fe60ee7440f63e313a36f4075448d3` |
| `@freerdp-bridge/protocol@0.8.0` | 70631 | `8800da30c7101b0f4ecf0e05173723f44a13b9f8113d42c3c760439edede7322` |
| `@freerdp-bridge/runtime-linux-x64-gnu@0.8.0` | 76859753 | `9ea787b75d82b5de5508c24694a3763b8d5c359ce9e421ef4eeb9ab1cc685370` |
| `@freerdp-bridge/runtime-win32-x64@0.8.0` | 7155982 | `ce916ad1c63e2f969fb64ad57575f6e0454c9b53b5a8d80cdf5838c5b38a25fd` |

Shipping npm worker SHA256:

- `@freerdp-bridge/runtime-linux-x64-gnu`: `143f7903b57d7fe02295560f1d309fc38511f0d098358856a0ff6f29702d2dc2`.
- `@freerdp-bridge/runtime-win32-x64`: `d680bf2114d0a10cd6f8cd6c65936ac9baca3ebdde4cb42684c0f99ca1e021dd`.

## Exact prepublication standalone files

These are hosted candidate artifacts (`candidateOnly: true`), not final stable
public installer identities.

| File | Bytes | SHA256 |
| --- | --- | --- |
| `freerdp-bridge-0.8.0-1.x86_64.rpm` | 123041484 | `60047392ed54555c9d8d70549bfc8f5c8c75b0208ae24e5be4b07a0b5337878e` |
| `freerdp-bridge-0.8.0-corresponding-source-linux-x64-gnu.tar.gz` | 4007424 | `5fb4e4b69bd58bc306ab4ab978b2f7ba1b77617c7752d7d030b1f57f7b00ad59` |
| `freerdp-bridge-0.8.0-corresponding-source-win32-x64.tar.gz` | 440158 | `e22154f583ff956070c90ef6225c6c8596a9f8bc9db32f065fee8654755af6b3` |
| `freerdp-bridge-0.8.0-linux-x64-gnu.tar.gz` | 122809152 | `d7f08318f093264ea996fff0a5fc9d841bb25f0a842f75d5ae5226322027a0b3` |
| `freerdp-bridge-0.8.0-win32-x64.msi` | 37003712 | `293828cd4aab014f6f04d126d1888f7bfefe23fa798110bd930c6e9c0666827d` |
| `freerdp-bridge-0.8.0-win32-x64.zip` | 48102347 | `e329a9ba069cdcfe5bfe94c9a7bce07eacb21f97c83d9174a25cff2f7f57d315` |
| `freerdp-bridge_0.8.0_amd64.deb` | 122453004 | `c0f38b3e6f444fc72c0f91260e7b1f91e908a32be7b4bfb4dfc7e03727a7bbfb` |

Final public delivery must retain the exact npm archives and separately verify
the public standalone files and installation scope. Physical
printer/card/USB/port redirection, browser device access and remaining TODO
gates stay open.

## Gate status

| Gate | Status |
| --- | --- |
| Candidate branch/baseline and accepted-claim scope boundary | Done in Iterations 504-505: `release/0.8.0` from `9d6a003`; residual Stage 8 work stays experimental/private under explicit release-policy decision and outside accepted claims |
| Explicit v0.7.0 standalone seed and manifest controls | Done in Iteration 503 (`f77e340`); 0.9.0 still refuses |
| CON-03 independent proxy-profile and CON-05 live authentication-refusal limitation decisions | Recorded in Iteration 505 as explicit 0.8.0 release limitations; both V1 gates stay open |
| Version bump, manifest/CMake/lock alignment to 0.8.0 | Done in Iteration 506 (`e3dc8df`, `d77dfd8`): ten manifests, CMake and both locks aligned at 0.8.0; exact archives match lock metadata/SHA-512 |
| Versioned build/CTest/consumer/standalone/upgrade/publication matrix | Prepublication acceptance done: full Windows/Linux `pnpm check`, native/compiler CTest, eight exact consumers, SBOM/secret/MSI-policy audits, local standalone candidates and owned Astra/RED OS upgrades pass; hosted Windows Server 2025/Ubuntu 24.04 standalone candidate run 51770194202 and source CI runs pass. Wider V1 profiles remain explicitly open |
| Public tags/archives/delivery | Not started; public 0.7.0 remains immutable |

## Required gates before publication or tagging

1. Scope decisions (complete in Iteration 505): CON-03 and CON-05 are recorded
   as explicit 0.8.0 release limitations while both V1 gates remain open, and
   inherited Stage 8 paths stay outside accepted claims under the
   experimental/private boundary. Keep those limitations in the published
   release notes and capability documentation.
2. Keep the explicit standalone predecessor at v0.7.0 (complete in Iteration
   503).
3. Exact 0.8.0 local archives and both standalone locks are bound; full
   Windows/Linux checks, native CTest/GCC 8.3/GCC 11, exact consumers,
   SBOM/secret audits, MSI policy extraction, Linux standalone candidates and
   owned Astra/RED OS 0.7.0-to-0.8.0 upgrades pass (Iterations 506-509).
4. Fresh hosted Windows Server 2025 and Ubuntu 24.04 standalone
   install/upgrade/cleanup acceptance and hosted source CI pass (this
   checkpoint); wider V1 profiles remain explicitly documented limitations.
5. Publish immutable 0.8.0 artifacts only after all scoped gates pass (still
   pending at this prepublication checkpoint).

0.8.0 manifests, CMake and locks are aligned on `release/0.8.0`; this
prepublication checkpoint creates no stable tag, public archive or publication.
