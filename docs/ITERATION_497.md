# Iteration 497 - Persistent certificate trust

Unreleased work on `feature/certificate-trust`. The workspace remains at
**0.7.0**. Commit `b6fef58` adds the trusted-host certificate trust store and
explicit `remember` decision required by CON-04, while preserving strict
first-connection validation and no silent trust-on-first-use.

## Runtime contract

- `SessionManagerOptions.certificateTrust` accepts a trusted host store with
  `read(key)`, `remember(key, fingerprint)` and `forget(key)` operations.
  `DirectoryCertificateTrustStore({ directory, maxEntries? })` is the bounded
  private file implementation: the directory is private (`0700` on POSIX), files
  are regular `0600` files written atomically with a random temporary name,
  only 64-hex canonical keys and 71-byte `sha256:` fingerprints are accepted,
  symlinks/corrupt sizes are refused and entries are capped (default 256, max
  4096). No host, path or alias appears in a file name.
- Trust keys are SHA-256 over the canonical target host/port and expected
  certificate name (`target.serverName` or target host), with DNS/IDNA and IPv6
  canonicalization. The store never receives credentials, session IDs or
  payloads.
- `certificate.response` accepts optional `remember: true`. It is honored only
  with `accept: true`, a configured store, a name-valid prompt and a worker
  advertising new HELLO bit 26 `certificateValidity`. Invalid requests return
  fixed `CERTIFICATE_TRUST_REFUSED` (409); store failures return fixed
  `CERTIFICATE_TRUST_FAILED` (500). No path, key or pointer leaks into public
  error text.
- On a prompt-mode connection with a stored record, the manager auto-accepts
  only the exact stored fingerprint with no hostname mismatch, rejects a
  different fingerprint with fixed `RDP_CERTIFICATE_CHANGED` (502) and rejects
  a wrong-name certificate with `RDP_CERTIFICATE_REJECTED`. The native check
  reports expired and not-yet-valid certificates as a separate validity flag
  and refuses them before any prompt or trust lookup, so stale/persisted trust
  cannot override expiry. The linked `certificate-tests` target covers valid,
  expired and mismatched public certificates without private keys.
- `SessionManager.trustedFingerprint(target)` and
  `forgetTrustedFingerprint(target)` inspect and remove one canonical target
  identity. Removal restores the ordinary first-connection prompt path;
  strict mode still rejects untrusted chains even when a stored record exists.
  Workers without `certificateValidity` keep session-only prompts and refuse
  `remember` (fail closed). The worker itself still persists nothing.

## Verification

Logs are local build outputs under `build/`.

| Check | Result | Local log |
| --- | --- | --- |
| Windows MSVC linked CTest including new `certificate-tests` | 56/56 | 497-win-ctest.log |
| GCC 8.3.0 offline container build: `rdp-worker`, `ipc-tests`, `certificate-tests`; certificate 6 assertions, schema-19/host-port/proxy filters and CTest 3/3 | Passed | 497-gcc83.log |
| Full workspace `pnpm check` | 1372 passed / 292 skipped / 0 failed, 1664 total | 497-check.log |
| Linked Windows TLS fixture: persist/reconnect/changed/wrong-name/removal, strict-with-store and expired-before-prompt | Passed (linked suite 30/30 with unit protocol/certificate tests) | 497-node-targeted.log |
| Node unit certificate trust store/manager suites and protocol/HELLO capability checks | Passed | 497-node-targeted.log |
| Live Astra Linux 1.7.4 XRDP (certificate `astra.astra`): remember/reconnect JPEG, changed/wrong-name rejects, forget restores prompt | Passed; 1024 x 768 JPEG 12915 bytes on both accepted sessions | 497-astra-trust.log |
| Live RED OS MUROM 7.3 XRDP (certificate `XRDP`): same flow | Passed; 1024 x 768 JPEG 12915 bytes on both accepted sessions | 497-redos-trust.log |

The live checks used the Windows linked worker and Node SDK through a local SSH
forward to the existing guests. Each VM log records `remember` (prompted,
verified exact certificate, connected, JPEG), `reconnect` (no prompt, connected,
JPEG), `changed` (`RDP_CERTIFICATE_CHANGED`, no prompt), `wrong-name`
(`RDP_CERTIFICATE_REJECTED`, no prompt) and `forget` (prompt restored).
Runtime directories were empty after joined cleanup. The full workspace check
passed 1372 tests with 292 expected skips and zero failures; the linked TLS
fixture cases run against the Windows linked worker in `497-node-targeted.log`
and are skipped by the default foundation-binary workspace configuration.

Exact Astra 1.7.5 and native RED OS GCC 11 builds, wider Windows server profiles,
`SYS-06` platform acceptance and remaining device/live hardware gates stay open.
Optional host applications must opt into the store to expose persistence; the
reference browser form remains session-only unless a trusted host configures
the store and sends `remember`.
