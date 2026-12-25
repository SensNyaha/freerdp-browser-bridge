# Iteration 504 - Candidate 0.8.0 branch baseline and scope boundary

Unreleased release-preparation work. The workspace remains at **0.7.0** across
all ten product manifests, CMake/native version and standalone locks; no tag,
archive or publication was created.

## Candidate branch baseline

- Created candidate branch `release/0.8.0` from shared baseline `9d6a003`
  (Iteration 503). The accepted 0.8.0 claim slice is frozen to the capabilities
  and limits recorded in [RELEASE_0_8_0.md](RELEASE_0_8_0.md).
- Recorded that the accepted connection-core features build on shared history
  that also contains ongoing Stage 8 printer and host-port commits. A simple
  branch cut cannot remove those shared commits without reimplementing the
  accepted features. The inherited Stage 8 paths remain experimental/private,
  opt-in through trusted-host policy, and outside accepted 0.8.0 claims; release
  notes must not claim physical remote-printing/port or V1 acceptance for them.
  If release policy requires their complete removal or runtime disablement
  rather than this documented experimental boundary, that remains an explicit
  open scope decision before version bump/publication.
- Updated release gate status, VERSIONING, CHANGELOG, TODO and SYS-07 notes.
  CON-03 independent proxy-profile and CON-05 live authentication-refusal
  limitations remain open; version bump/alignment and the full versioned
  release matrix are still pending.

## Verification

| Check | Result | Local log |
| --- | --- | --- |
| `pnpm test:bundle` packaging smoke on the candidate tree | 16 tests: 1 passed, 15 platform-artifact skips, 0 failed | `build/504-bundle-tests.log` |
| `pnpm version:check` | 0.7.0 product/native, 10 manifests | local command output |
| Formatting/diff check for changed docs | passed | local command output |

No product, native or protocol runtime code changed in this iteration. The
full iteration-502 workspace check remains the latest full product baseline;
the new release-preparation scripts/tests were covered in Iteration 503
(`19/19`).

## Next gates

Resolve or explicitly scope CON-03 and CON-05, then align manifests/CMake/locks
to 0.8.0 and run the full versioned build, packaging, consumer, standalone and
installed 0.7.0-to-0.8.0 upgrade matrix before any tag or publication. Public
0.7.0 artifacts remain immutable.
