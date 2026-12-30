# Iteration 556 - Scoped 0.9.0 release baseline, explicit predecessor and limitations

Unreleased release-preparation work on `release/0.9.0` created from shared
`master` `9b0d2d1` on 2026-12-30. Public stable remains **0.8.0** and all
published 0.8.0 tags/artifacts stay immutable. No 0.9.0 version alignment,
archive, lock update, tag or publication has been made.

## Delivered

- Created candidate branch `release/0.9.0` from `9b0d2d1`, which contains the
  clean policy-gated RDPDR host-drive merge and audit hardening without the
  unmerged USB/URBDRC branch.
- Added explicit standalone upgrade-predecessor mapping `0.9.0 -> 0.8.0`
  (`ref: v0.8.0`) in `scripts/standalone/upgrade-seed.mjs`; `0.9.1` resolves to
  the 0.9.0 line and unassigned future minors such as `0.10.0` still refuse.
- Updated release-version, publisher, standalone artifact and installed-upgrade
  manifest tests for the 0.9.0 predecessor, including rejection of older,
  same-version, missing or mixed platform upgrade receipts.
- Added [RELEASE_0_9_0.md](RELEASE_0_9_0.md) with the candidate branch baseline,
  scoped capability claims (host-drive redirection plus accepted post-0.8.0
  transport/redirection and named V1 verification closures), explicit
  limitations, excluded V1/device/performance gates and required publication
  gates.
- Updated [VERSIONING.md](VERSIONING.md), [CHANGELOG.md](../CHANGELOG.md),
  [TODO.md](../TODO.md) and [V1_ACCEPTANCE_MATRIX.md](V1_ACCEPTANCE_MATRIX.md)
  with the 0.9.0 preparation status and immutable 0.8.0 boundary.

## Scope summary

The 0.9.0 candidate is a scoped capability release over public 0.8.0, not
v1.0.0. Its main new capability is policy-gated driver-free RDPDR host-drive
redirection (trusted host directories and removable-volume roots, private
CONFIGURE schema 24, monotonic read-only, handle-relative backend, physical
Windows NTFS flash CRUD/read-only/removal-reinsertion and Astra Linux 1.7.5
framed-pipe profiles). It also includes accepted post-0.8.0 Gateway, restricted-
admin, SSH jump, named host-printer/browser-spool, microphone/media and named
V1 verification closures. Physical/vendor printers, physical serial/parallel,
smartcard, USB/URBDRC, touch/pen, RemoteApp/custom channels, wider performance/
soak/platform profiles and v1.0.0 provenance remain open.

## Verification

| Check | Result | Local log |
| --- | --- | --- |
| Focused release seed/version/inventory/publisher/artifact tests | **24/24 passed** | `build/556-release-seed-tests.log` |
| `pnpm version:check` | 0.8.0 product/native, 10 manifests (version alignment pending) | local command output |
| Targeted Prettier check for changed docs/tests/scripts | passed | local command output |

## Open gates

1. Align root/workspace manifests and CMake/native project at 0.9.0 in a
   separate commit.
2. Build exact local 0.9.0 JS and Windows/Linux native runtime archives from a
   clean source commit and bind both standalone production locks.
3. Run versioned full/version checks, foundation/bundled CTest, GCC 8.3
   container CTest and feasible local packaging/consumer/audit checks.
4. Update release acceptance evidence before any tag, publication or merge.
