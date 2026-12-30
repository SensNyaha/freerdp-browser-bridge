# Iteration 512 - Privileged restricted-admin and pass-the-hash target authentication

Unreleased work on `feature/restricted-admin` (base `master` `34cddd7`). The
workspace remains **0.8.0**; published npm packages, GitHub Releases, standalone
archives, public repository/tag identities and private `v0.8.0` (`f58edde`,
annotated tag `4448823340a0a20d68781d71bc1753ee34f113d0`) remain immutable.
This iteration implements the privileged Stage 9 restricted-admin /
pass-the-hash target authentication path with local configuration, wire/native
IPC and live Windows 10 verification. Live RDP Gateway connection (CON-02) and
wider Windows server/domain profiles remain open.

## Contract

- Restricted-admin / pass-the-hash is admitted only by explicit trusted host
  policy: `SessionConfigPolicy.restrictedAdmin === true` for
  `validateSessionConfig`/`WorkerProcess.connect`, or
  `SessionManagerOptions.restrictedAdmin === true` on the manager. Omitted,
  false or malformed policy is refused before worker startup; ordinary session
  input can never enable it.
- `auth.mode: 'restricted-admin'` requires nonempty `auth.username` and either
  nonempty `auth.password` (1..4096 UTF-8 bytes, restricted-admin password mode)
  or `auth.passwordHash` exactly 32 ASCII hexadecimal characters with
  `auth.password` absent (pass-the-hash mode). `auth.passwordHash` without
  `mode: 'restricted-admin'` is refused. Restricted admin refuses enabled
  Gateway, any proxy and TLS-only `security.protocol: 'tls'` (`auto`/`nla` are
  allowed). The manager refuses reconnect for restricted-admin/passwordHash
  configurations so credentials are never retained for worker replacement.
- CONFIGURE **schema 22** inherits schema 20 (diagnostic logging always present)
  without the schema-21 Gateway block and appends u8 credential mode: **1**
  restricted-admin password, **2** restricted-admin NT hash. It requires the
  direct zeroed proxy route, nonempty username and NLA-capable security (0
  auto or 1 NLA; 2 TLS-only refused). Schema 21 remains Gateway-only.
- Private HELLO/`--capabilities` extension bit **536870912**
  (`rdpRestrictedAdmin`, bit 29) requires `connectCore`; the known extension
  mask is now **1073741823**. Older workers without the capability are refused
  with `RDP_SETTING_NOT_IMPLEMENTED` before CONFIGURE/SECRET.
- Restricted-admin secrets use only the private SECRET message: mode 1 carries
  the canonical UTF-8 password (1..4096 bytes); mode 2 carries the raw 32-byte
  ASCII hex NT hash (case-insensitive hex, no prefix/NUL). Both retain the
  8196-byte SECRET envelope limit and exact length/UTF-8 validation. CONFIGURE
  carries only the mode. Passwords/hashes never enter argv, environment, logs,
  errors or metrics.
- Native settings map schema 22 to `FreeRDP_RestrictedAdminModeRequired=TRUE`,
  `FreeRDP_ConsoleSession=TRUE`, `FreeRDP_NlaSecurity=TRUE`, plus
  `FreeRDP_Password` (mode 1) or `FreeRDP_PasswordHash` (mode 2). Credential
  values are added to native log redaction and wiped after connect settles.
- Windows workers spawn with a sanitized environment extended by two
  non-secret variables: `WINPR_NATIVE_SSPI=0` (use WinPR SSPI consistently with
  Linux so `SEC_WINPR_AUTH_IDENTITY_PASSWORD_HASH` is honored) and
  `OPENSSL_MODULES=<worker executable directory>` (load the bundled OpenSSL
  legacy provider for MD4/NTLM). No credential is placed in the environment.

## Implementation

Feature commit `54e0629` implements the slice.

- `packages/config/src/index.ts`: `SessionConfigPolicy.restrictedAdmin`, strict
  policy/type validation, `resolveRestrictedAdminCredential` and privileged
  config validation (mode/password/hash combinations, username, Gateway, proxy
  and TLS-only refusals).
- `packages/protocol/src/index.ts`: HELLO bit 29/capability dependency/mask,
  schema-22 selection and encode validation for restricted-admin mode without
  secrets.
- `native/ipc/{connection_config.hpp,connection_config.cpp}`: schema-22
  decoder, `auth_mode`, restricted-admin credential/hash validation (197
  assertions in two filtered test cases per build).
- `native/rdp-worker/{connection.cpp,main.cpp}`: FreeRDP restricted-admin /
  console-session / NLA settings, `PasswordHash` mapping, secret redaction/wipes
  and CLI/HELLO capability advertisement.
- `packages/node-bridge/src/{index.ts,native-session.ts,session-manager.ts,worker-peer-scope.ts}`:
  policy propagation, pre-start validation/capability gating, restricted-admin
  credential buffer construction/wiping, sanitized Windows SSPI/legacy-provider
  environment, reconnect refusal, and peer-scope support without reading
  hashes.
- `native/ipc/host_port_tests.cpp`, `tests/unit/{config,protocol,native-route-admission,reconnect,worker-peer-scope}.test.mjs`,
  `tests/fixtures/rdp-tls.mjs`, `tests/integration/restricted-admin.test.mjs`:
  config/wire/native validation, capability admission, reconnect refusal,
  peer-scope non-disclosure, restricted-admin negotiation fixture and linked
  loopback certificate-refusal/secret-absence coverage.

## Verification

| Check | Result | Local evidence |
| --- | --- | --- |
| Full workspace `pnpm check` (canonical Windows path; version, npm READMEs, build, lint, format, tests) | **1407 passed / 296 skipped / 0 failed / 0 cancelled**, 1703 total | `build/restricted-admin-pnpm-check.log` |
| Final Windows MSVC foundation build + CTest (`BRIDGE_WITH_FREERDP=OFF`) | **36/36 passed** | `build/restricted-admin-native-ctest-final.log` |
| Final Windows MSVC linked build + CTest (`BRIDGE_WITH_FREERDP=ON`) | **56/56 passed** | `build/restricted-admin-native-ctest-final.log` |
| Native restricted-admin IPC/secret assertions | **197 assertions in 2 test cases passed** in both foundation and bundled builds | `build/foundation/ipc-tests.exe "*Restricted-admin*"`, `build/bundled/ipc-tests.exe "*Restricted-admin*"` |
| Focused config/protocol/route/scope/reconnect + linked restricted-admin suite | **50/50 passed** with `BRIDGE_TEST_BINARY_DIR=build/bundled` | `build/restricted-admin-linked.log` |
| GCC 8.3.0 / glibc 2.28 offline foundation build + CTest | **36/36 passed**; all foundation targets compiled and CTest passed in a container overlay `/work` working directory (linked FreeRDP source is outside the foundation target) | `build/restricted-admin-gcc83-foundation.log` |

## Live Windows 10 verification

The Windows 10 lab VM (`win10`, persisted loopback NAT forward
`127.0.0.1:13389 -> 3389`) was exercised with the bundled Windows worker and
Node SDK. A fresh certificate prompt was accepted for the lab target; the lab
password and NT hash were read/computed only in process memory and neither was
printed or committed (the NT hash calculation was self-tested against RFC 1320
vectors and cross-checked against Git OpenSSL legacy MD4 without disclosure).

Correction (Iteration 513): the 12,915-byte JPEG recorded below was the initial
blank framebuffer, not a rendered desktop. After the target enabled Restricted
Admin mode (`DisableRestrictedAdmin=0`), joined a Samba AD domain and stale
sessions were logged off, [Iteration 513](ITERATION_513.md) recorded stable
34-36 KB rendered desktop frames for domain and local administrator
restricted-admin password and NT-hash logons, Linux-linked worker checks,
non-admin domain account refusal by Windows policy, and nonblank desktop frames
surrounding live authentication refusal with the sibling session alive. The
original observations are retained with corrected scope; they alone did not
establish rendered desktop capture or CON-05 live closure.

| Scenario | Result | Evidence |
| --- | --- | --- |
| Restricted-admin password logon | connected, initial blank 12,915-byte JPEG only (not a rendered desktop; corrected in Iteration 513), 1 prompt, argv only `--ipc-seqpacket-fd=...`, secrets absent from argv/env/logs/outcome/states, empty runtime | `build/restricted-admin-live-win10.log` |
| Restricted-admin pass-the-hash logon (32-hex NT hash) | connected, initial blank 12,915-byte JPEG only (not a rendered desktop; corrected in Iteration 513), 1 prompt, argv only `--ipc-seqpacket-fd=...`, secrets absent, empty runtime | `build/restricted-admin-live-win10.log` |
| Restricted-admin wrong password | `RDP_AUTHENTICATION_FAILED`, native error 131092, no frame, secrets absent, empty runtime | `build/restricted-admin-live-win10.log` |
| Restricted-admin wrong NT hash | `RDP_AUTHENTICATION_FAILED`, native error 131092, no frame, secrets absent, empty runtime | `build/restricted-admin-live-win10.log` |
| Normal target auth regression | correct password connected with initial blank 12,915-byte JPEG only (nonblank desktop revalidated in Iteration 513); wrong password `RDP_AUTHENTICATION_FAILED` native error 131092; one prompt | `build/win10-auth-probe-512.log` |
| CON-05 live authentication refusal with sibling alive | second session wrong password ended `RDP_AUTHENTICATION_FAILED` native error 131092; first session stayed connected with initial blank 12,915-byte frames before/after, both runtimes empty; nonblank desktop evidence recorded in Iteration 513 | `build/win10-auth-refusal-sibling.log` |

## Remaining scope

- Wider Windows server/domain profiles and combined server policy matrix remain
  open; live domain restricted-admin success is recorded for the Windows 10
  lab target plus Samba AD only, and Windows Server profiles have no lab.
- FreeRDP automatic reconnect cookie handling and wider server profiles remain
  open under Stage 9; CON-05 closes on prior XRDP transport-loss/reconnect
  checks plus Iteration 513's nonblank Windows 10 desktop frames with a sibling
  session alive before/after authentication refusal. The initial blank-frame
  capture in this iteration did not by itself establish that evidence. Live
  RDP Gateway connection (CON-02) remains blocked on a real supported Gateway
  lab.
- Published 0.8.0 artifacts, tags and release identities remain unchanged.
