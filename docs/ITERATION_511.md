# Iteration 511 - Local RDP Gateway route, schema 21 and private credential IPC

Unreleased work on `feature/rdp-gateway` (base `master` `8870dc3`). The
workspace remains **0.8.0**; published npm packages, GitHub Releases, standalone
archives, public repository/tag identities and private `v0.8.0` (`f58edde`)
remain immutable. This iteration closes only the local **CON-01** configuration,
wire and secret-handling case. Live **CON-02** remains open because no real
supported RDP Gateway lab is configured.

## Contract

- Disabled `gateway.enabled: false` accepts only that key and preserves the
  direct route. Enabled Gateway requires a valid DNS name, dotted IPv4 or
  unbracketed IPv6 host (default port 443), and transport `auto`/`http`/`rpc`.
  Target authentication username and password must be nonempty for the RDP
  logon. Same target credentials, separate gateway username/password (optional
  domain) and a gateway access token are mutually exclusive modes; an enabled
  Gateway is refused with an explicit proxy, host printer cache/spool binding,
  verified-peer direct scope, and manager reconnect. Older workers without
  `rdpGateway` are refused before CONFIGURE/SECRET with
  `RDP_SETTING_NOT_IMPLEMENTED`.
- CONFIGURE **schema 21** inherits schema 20 (diagnostic logging is always
  present, absent fields encode OFF with zero filters) and appends the Gateway
  route: credential mode (0 same, 1 separate, 2 access token), transport (0
  auto, 1 HTTP, 2 RPC), u16 port 1..65535, and u16-length UTF-8 gateway host
  (1..253 bytes), gateway username (0..256) and gateway domain (0..256).
  Schema 21 requires the direct zeroed proxy route; the 16384-byte CONFIGURE
  limit and schemas 1..20 bytes are unchanged.
- Private HELLO extension bit **268435456** adds `rdpGateway`, requires
  `connectCore` and is advertised in HELLO and `--capabilities` by linked
  workers only. The known extension mask is now `536870911`.
- SECRET payload limit grows from 4610 to **8196** bytes. Mode 0 uses the legacy
  raw RDP password (1..4096 bytes). Modes 1 and 2 use big-endian u16 RDP
  password length (1..4096), u16 gateway password/access-token length
  (1..4096), then both UTF-8 byte strings. Exact length, nonempty fields, no NUL
  and valid UTF-8 are mandatory; CONFIGURE carries no secret fields.
- Native settings map the route and modes to pinned FreeRDP 3.32.1 public
  Gateway settings (`freerdp_set_gateway_usage_method(DIRECT)`,
  `GatewayHostname`/`Port`/`ResponseTimeout`, HTTP/RPC transport flags,
  `GatewayUseSameCredentials`, username/domain, password/access token and
  credential source). Exact RDP/gateway secrets and gateway usernames are added
  to native log redaction and the password/token settings are wiped after
  connect settles.
- Gateway TLS is verified strictly against the configured gateway host/port and
  the system trust store using `VERIFY_CERT_FLAG_GATEWAY |
  VERIFY_CERT_FLAG_LEGACY`. Gateway certificates never trigger target prompts
  or target persistent trust; untrusted, expired, mismatched or unexpected
  gateway identity fails closed before target contact. The target certificate
  inside the tunnel retains existing target host/server-name policy.
- Gateway and explicit proxy routes are mutually exclusive; enabled Gateway
  also refuses host printer cache/spool preparation and manager reconnect.
  Gateway secrets travel only over private worker IPC, are redacted from
  FreeRDP logs and are absent from argv, environment, public errors and
  metrics.

## Implementation

Feature commit `d2343ec` implements the slice.

- `packages/config/src/index.ts`: Gateway schema fields, strict
  `resolveGatewayRoute` validation (host, transport, mode, credentials, proxy
  exclusivity, unknown keys) and public validation.
- `packages/protocol/src/index.ts`: schema-21 encoder and golden validation,
  8196-byte SECRET limit, `rdpGateway` build capability dependency and
  known-bit mask.
- `native/ipc/{connection_config.hpp,connection_config.cpp,protocol.cpp}`:
  schema-21 decoder/validation, `decode_gateway_secret`, and native SECRET
  envelope limit.
- `native/rdp-worker/{connection.cpp,main.cpp}`: HELLO/CLI capability, FreeRDP
  Gateway settings, credential/log-redaction lifecycle and strict gateway
  certificate branch.
- `packages/node-bridge/src/{index.ts,native-session.ts,session-manager.ts,worker-peer-scope.ts}`:
  pre-start route validation and capability gating, private SECRET construction
  and wiping for all three modes, proxied-route/peer-scope behavior, and
  reconnect/printer-cache refusal boundaries.
- `native/ipc/host_port_tests.cpp`, `tests/unit/{config,protocol,native-route-admission,worker-peer-scope,reconnect}.test.mjs`,
  `tests/integration/{session-api,gateway}.test.mjs`: schema/config/native IPC
  coverage, policy refusals, secret non-disclosure, gateway loopback certificate
  refusal and timeout/cancellation cleanup.

## Verification

| Check | Result | Local evidence |
| --- | --- | --- |
| Full workspace `pnpm check` (canonical Windows path; version, npm READMEs, build, lint, format, tests) | **1403 passed / 295 skipped / 0 failed / 0 cancelled**, 1698 total (build/lint/format included) | `build/rdp-gateway-pnpm-check.log` |
| Clean Windows MSVC foundation build + CTest (`BRIDGE_WITH_FREERDP=OFF`) | **36/36 passed**; clean full project rebuild before final validation tweak | `build/rdp-gateway-native-ctest-clean.log` |
| Final Windows MSVC foundation build + CTest | **36/36 passed** | `build/rdp-gateway-native-ctest-final.log` |
| Final Windows MSVC linked build + CTest (`BRIDGE_WITH_FREERDP=ON`) | **56/56 passed** | `build/rdp-gateway-native-ctest-final.log` |
| UTF-8 dependency-capture rebuild + final Windows MSVC CTest | **36/36 foundation and 56/56 linked passed**; `rdp-worker/main.cpp.obj` now records 26/231 header dependencies | `build/rdp-gateway-native-ctest-utf8.log`, `build/rdp-gateway-ninja-deps.log` |
| GCC 8.3.0 / glibc 2.28 offline foundation build + CTest | **36/36 passed**; all foundation targets compiled and CTest passed in an overlay working directory inside `freerdp-bridge-gcc83-tools:local` (linked FreeRDP source is outside the foundation target) | `build/rdp-gateway-gcc83-foundation.log` (build), `build/rdp-gateway-gcc83-ctest-overlay.log` (CTest) |
| Native Gateway codec/secret tests in both Windows builds | **171 assertions in 2 test cases passed** each | local filtered `ipc-tests` output; CTest `ipc-tests` passed |
| Linked loopback Gateway fixture | **2/2 passed**: same target, separate gateway and access-token routes reached the Gateway TLS fixture, strictly rejected its untrusted certificate with zero prompts/peer events/target connections; fixed error/argv/environment/log output contained no sentinel; timeout and close cancellation joined without target contact | `build/rdp-gateway-linked.log` |
| Fake-backend session API Gateway coverage | **13/13 passed**, including separate-password and access-token absence from responses, logs and metrics | `build/rdp-gateway-linked.log` |
| Focused config/protocol/route/peer-scope/reconnect unit suite | **45/45 passed** | `build/rdp-gateway-focused.log` |

A first local `ipc-tests` run exposed a stale pre-change object in
`build/foundation` (the old MSVC dependency prefix swallowed header
dependencies). Removing project objects and rebuilding both trees from scratch
cleared the ABI mismatch; the clean and final CTest runs above both pass. No
test assertion was weakened.

A later full workspace run retained one failure in
`tests/integration/ninja-dependencies.test.mjs`: the clean MSVC rebuild ran
under the host's CP866 code page, so `/showIncludes` bytes no longer matched
CMake's UTF-8 `msvc_deps_prefix` and Ninja stored `#deps 0`. Recompiling the
project objects under `chcp 65001` recorded 26 header dependencies for
`rdp-worker/main.cpp.obj` (foundation) and 231 (linked); the targeted Ninja
integration test and both CTest suites then passed. That failed full-check log
is retained as `build/rdp-gateway-pnpm-check-deps-failed.log`.

The first GCC 8.3 CTest attempt ran with its binary directory on a Windows bind
mount through Docker Desktop; the filesystem-sensitive `safe-root-tests` and
the 100-iteration seqpacket worker loop failed there, while the same built
binaries passed after copying the build tree into the container overlay
(`build/rdp-gateway-gcc83-retest-safe.log`,
`build/rdp-gateway-gcc83-retest-seqpacket.log`, and the full overlay CTest log
above). This is a bind-mount test-environment artifact, not a compiler or
product change.

## Remaining scope

- **CON-02 (live)** remains unchecked: there is no real supported RDP Gateway
  lab, so desktop traffic, live Gateway authentication failure and live
  HTTP/RPC/access-token profiles are not claimed. Loopback TLS fixtures exercise
  local route reachability, strict certificate refusal, timeout and cancellation
  only. FreeRDP 3.32.1 maps PAA access tokens on its HTTP/WebSocket RDG path;
  RPC + access-token live behavior has no Gateway acceptance evidence.
- CON-03/CON-05 and the remaining Stage 8/V1 platform, device, application and
  wider server-profile gates stay open. Published 0.8.0 artifacts and tags are
  unchanged.
