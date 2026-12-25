# 0.8.0 release preparation (unreleased)

## Status

**Prepublication preparation — the ten workspace manifests, CMake/native
version and both standalone production locks are aligned at 0.8.0 on the
unpublished `release/0.8.0` branch, but no 0.8.0 tag, public archive or
publication has been made.** The current public stable release remains
**0.7.0**; public 0.7.0 artifacts stay immutable. Both locks bind exact locally
built 0.8.0 npm/runtime archive bytes from clean source commit `e3dc8df` through
the version-only lock-advance contract; these remain local prepublication
candidates, not published artifacts.

The candidate `release/0.8.0` branch was created from shared baseline
`9d6a003` in Iteration 504. In Iteration 505 its accepted capability claims,
exclusions and release limitations were frozen. Iteration 506 version
alignment and exact archive/lock binding completed; Iterations 507-509 add
local consumer/standalone/SBOM/secret/MSI-policy checks, Linux full checks and
installed upgrades on Astra 1.7.5 and RED OS 7.3, and exact RED OS GCC 11
linked CTest 57/57. Fresh hosted Windows Server 2025/Ubuntu 24.04 standalone
acceptance and publication remain open.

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
still refuses. [Iteration 503](ITERATION_503.md), [Iteration 504](ITERATION_504.md),
[Iteration 505](ITERATION_505.md).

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

## Gate status

| Gate | Status |
| --- | --- |
| Candidate branch/baseline and accepted-claim scope boundary | Done in Iterations 504-505: `release/0.8.0` from `9d6a003`; residual Stage 8 work stays experimental/private under explicit release-policy decision and outside accepted claims |
| Explicit v0.7.0 standalone seed and manifest controls | Done in Iteration 503 (`f77e340`); 0.9.0 still refuses |
| CON-03 independent proxy-profile and CON-05 live authentication-refusal limitation decisions | Recorded in Iteration 505 as explicit 0.8.0 release limitations; both V1 gates stay open |
| Version bump, manifest/CMake/lock alignment to 0.8.0 | Done in Iteration 506 (`e3dc8df`, `d77dfd8`): ten manifests, CMake and both locks aligned at 0.8.0; exact local archives match lock metadata/SHA-512; unpublished |
| Versioned build/CTest/consumer/standalone/upgrade/publication matrix | In progress: full Windows check 1397/293/0/0 (`507-check.log`) and full Linux check 1402/312/0/0 (`509-linux-check-final2.log`); Windows foundation 36/36 and linked 56/56 CTest; GCC 8.3 CTest 3/3; exact RED OS GCC 11 linked CTest 57/57 (Iteration 509); eight Windows/Linux exact-archive consumers; Windows/Linux SBOM and known-secret audits; MSI policy extraction 2/2; Linux DEB/RPM/portable/source candidates and package tests; actual installed 0.7.0-to-0.8.0 upgrades pass on exact Astra 1.7.5 and RED OS 7.3 (Iteration 508). Fresh hosted Windows Server 2025/Ubuntu 24.04 standalone acceptance and publication remain open |
| Public tags/archives/delivery | Not started; public 0.7.0 remains immutable |

## Required gates before publication or tagging

1. Scope decisions (complete in Iteration 505): CON-03 and CON-05 are recorded
   as explicit 0.8.0 release limitations while both V1 gates remain open, and
   inherited Stage 8 paths stay outside accepted claims under the
   experimental/private boundary. Keep those limitations in the published
   release notes and capability documentation.
2. Keep the explicit standalone predecessor at v0.7.0 (seed tooling and
   failing-before/passing-after manifest controls pass in Iteration 503).
3. Exact 0.8.0 local archives and both standalone locks are bound (Iteration
   506). Full Windows and Linux `pnpm check`, native CTest/GCC 8.3/GCC 11,
   exact consumers, SBOM/secret audits, MSI policy extraction, Linux standalone
   candidates and owned Astra/RED OS 0.7.0-to-0.8.0 upgrades pass
   (Iterations 507-509). Keep the final aligned state passing and do not publish
   or tag before the remaining hosted gates pass.
4. Run fresh hosted Windows Server 2025 and Ubuntu 24.04 standalone
   install/upgrade/cleanup acceptance, the remaining wider platform/application
   profiles, and final source/publication audits.
5. Obtain explicit release authorization; publish immutable 0.8.0 artifacts
   only after all scoped gates pass.

0.8.0 manifests, CMake and locks are aligned only on the unpublished release
branch; tags, public archives and public delivery claims are not created by
this preparation step.
