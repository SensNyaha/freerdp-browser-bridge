# Iteration 496 - Explicit TLS security level and certificate server name

Unreleased work on `feature/rdp-tls-settings`. The workspace remains at
**0.7.0**. The native connection core now accepts the capability-gated
`security.tlsSecurityLevel` (integer 0..5) and `target.serverName` fields that
the public schema already reserved. They map through CONFIGURE schema 19 to
`FreeRDP_TlsSecLevel` and `FreeRDP_UserSpecifiedServerName`; an absent server
name keeps the target host identity and the default OpenSSL security level
remains 2 (112-bit).

CONFIGURE schema 19 composes with the schema-17/18 proxy route block: direct
routes encode a zero proxy route, while proxied routes retain HTTP CONNECT or
SOCKS5 selection and the optional proxy authentication flag. Native decoding
bounds the level, validates the server name as DNS, IPv4 or unbracketed IPv6,
and rejects malformed routes, names and trailing bytes. Private HELLO bits
16777216 (`rdpTlsSecurityLevel`) and 33554432 (`rdpServerName`) require
`connectCore`; older workers remain refused before CONFIGURE/SECRET.

The worker still rejects redirected or unexpected certificate hostnames, and
certificate prompt flags now reflect the explicitly configured server name.
The server name is used for TLS/SNI and certificate verification while the TCP
route remains the configured target host and port. A higher security level
can refuse the TLS handshake before any certificate prompt. Proxy parsing,
existing schema 1..18 encodings and the default route are unchanged.

## Changes

Commit `46fd992` implements the feature.

- `packages/config`, `packages/protocol`, `packages/node-bridge`: validate and
  capability-gate both fields, encode schema 19, include both fields in the
  canonical worker peer scope and map the server name and level into the
  worker request.
- `native/ipc/connection_config.*`, `native/rdp-worker/connection.cpp`,
  `native/rdp-worker/main.cpp`: schema-19 wire codec and FreeRDP settings
  mapping, certificate expected-name check and HELLO/CLI capabilities.
- `native/ipc/host_port_tests.cpp`, `tests/unit/protocol.test.mjs`,
  `tests/unit/config.test.mjs`, `tests/unit/worker-peer-scope.test.mjs`,
  `tests/unit/microphone-reset.test.mjs`,
  `tests/integration/connection.test.mjs`: schema-19 vectors, malformed input
  refusal, capability dependency, peer-scope normalization and linked TLS
  fixture behavior.

## Verification

| Check | Result | Local log under `build/` |
| --- | --- | --- |
| Windows MSVC linked CTest | 55/55 | 496-win-ctest.log |
| GCC 8.3.0 offline container build of `rdp-worker` and `ipc-tests` | Passed; schema-19 118 assertions, host-port and proxy CONFIGURE filters passed; CTest `ipc-tests` and `compiler-policy-tests` 2/2 | 496-gcc83.log |
| Node linked TLS fixture and targeted suites | 60/60 | targeted run before full check |
| Full workspace `pnpm check` | 1368 passed / 290 skipped / 0 failed, 1658 total | 496-check.log |

The first full run had one transient Edge click timeout in
`pcm-port-browser.test.mjs` (1367 passed / 290 skipped / 1 failed; retained in
`496-check-flaky.log`). The isolated file passed 3/3, and the final full rerun
on the committed source state passed with zero failures.

The linked fixture proves `target.serverName: "localhost"` changes the
prompt from a hostname mismatch to a match for a `CN=localhost` certificate.
Setting `tlsSecurityLevel: 5` against that RSA-2048 endpoint fails before any
certificate prompt and without application bytes, while the default still
reaches the prompt.

## Live lab checks

The Windows linked worker and Node SDK were exercised against the existing
VirtualBox Astra Linux 1.7.4 and RED OS MUROM 7.3 XRDP services through a
local SSH forward. The worker verified each guest's exact XRDP SHA-256
certificate before authentication; no guest settings changed.

| Guest | Certificate name | Default target name | `serverName` result | `tlsSecurityLevel: 5` |
| --- | --- | --- | --- | --- |
| Astra Linux 1.7.4 | `astra.astra` (`CN`/SAN) | `hostnameMismatch: true`, connected, 1024 x 768 JPEG 12915 bytes | `hostnameMismatch: false`, connected, same JPEG | `RDP_CONNECT_FAILED`, no prompt |
| RED OS MUROM 7.3 | `XRDP` (`CN`) | `hostnameMismatch: true`, connected, 1024 x 768 JPEG 12915 bytes | `hostnameMismatch: false`, connected, same JPEG | `RDP_CONNECT_FAILED`, no prompt |

Logs: `build/496-astra-tls.log` and `build/496-redos-tls.log`. The default
level 2 was also exercised explicitly with `serverName`. The live checks do
not qualify exact Astra 1.7.5, native RED OS GCC 11 or a broader server/OS
matrix; CON-06 remains open for remaining timeout/retry/logging and wider
live profiles.
