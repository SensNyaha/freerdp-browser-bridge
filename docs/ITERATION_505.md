# Iteration 505 - Frozen 0.8.0 scope, claim boundaries and release limitations

Unreleased release-preparation work on `release/0.8.0`. The product remains
**0.7.0** across all ten manifests, CMake/native version and standalone locks;
no 0.8.0 version bump, tag, archive or publication was created.

## Delivered

- Froze the 0.8.0 candidate capability list in
  [RELEASE_0_8_0.md](RELEASE_0_8_0.md): explicit authenticated HTTP CONNECT /
  SOCKS5 proxy routes, explicit TLS security level/server name, persistent
  certificate trust, bounded worker-replacement reconnect, manager idle-session
  timeout, safe input release, and per-session FreeRDP diagnostic logging with
  native redaction. Existing 0.7.0 capabilities remain the regression baseline.
- Resolved the residual shared-history scope decision: inherited host printer,
  spool, CUPS/Winspool, host serial/parallel and private transport code remains
  **experimental/private, opt-in only and outside accepted 0.8.0 claims**. It
  is not advertised as delivered, and making it default or accepted later
  requires separate gates.
- Recorded explicit 0.8.0 release limitations (V1 gates stay open):
  - **CON-03:** proxy routes are verified with local authenticated fixture
    proxies and live SSH-forwarded lab XRDP; independently deployed third-party
    proxy products and additional live proxy refusal/timeout profiles remain
    unverified and unclaimed.
  - **CON-05:** bounded reconnect is verified live for transport loss/recovery,
    deadline exhaustion, token/lease refusal, store recheck and sibling
    survival; non-retryable authentication refusal is covered only by
    manager/linked tests. Live authentication-refusal evidence and FreeRDP
    auto-reconnect cookies remain excluded.
- Updated `CHANGELOG.md`, `TODO.md`, `docs/VERSIONING.md` and
  `docs/V1_ACCEPTANCE_MATRIX.md` with the frozen scope and limitation records.
- Removed the open "decide CON-03/CON-05 wording or disable Stage 8" scope
  questions from the release gates; exact 0.8.0 archive/lock binding, version
  alignment, versioned checks, packaging/consumers and installed 0.7.0-to-0.8.0
  upgrades remain open.

## Verification

| Check | Result | Local command |
| --- | --- | --- |
| Prettier check for changed Markdown | passed | `pnpm exec prettier --check ...` |
| `git diff --check` | passed | `git diff --check` |
| `pnpm version:check` | 0.7.0 product/native, 10 manifests | local output |

No product, native, protocol or script code changed in this iteration. The
iteration-502 full workspace baseline remains the last code-wide check; exact
version alignment and versioned checks are the next gate.

## Next gates

1. Produce exact 0.8.0 npm/runtime archives for both platforms, align the ten
   manifests and CMake to 0.8.0, and advance both standalone production locks
   through the existing version-only lock-advance contract.
2. Run versioned Windows/Linux `pnpm check`, native foundation/linked CTest,
   GCC 8.3 and exact platform checks, consumer/standalone packaging, installed
   0.7.0-to-0.8.0 upgrades, audits and publication authorization.

Public stable remains **0.7.0**; its artifacts stay immutable.
