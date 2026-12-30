# Iteration 531 - Crash, orphan recovery and capacity accounting verification (SYS-03)

Verification work on `feature/sys-03-crash-orphan-recovery` (base `master`
`045ae43`). No product, native or wire source changed; commands, ignored lab
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged. Runtime-recovery product/native code is unchanged since the
accepted 0.8.0 installed-service evidence below.

## Fresh local/process/package verification

| Check | Result | Evidence |
| --- | --- | --- |
| Runtime ownership/recovery, managed-file retirement, cancellation, recovery capacity and session-retirement capacity suites | **43 passed / 0 failed / 2 Linux-only skips** | `build/sys03-focused.log` |
| Native `runtime-ownership-tests`, `runtime-recovery-tests`, `safe-root-tests` at current HEAD (Windows MSVC; Linux GCC 8.3) | **passed**; recovery 8 cases (66/70 assertions), ownership/root suites passed | `build/file01-safe-root-tests.log`, `build/file01-runtime-recovery-tests.log`, `build/file01-gcc83-safe-root.log`, `build/file01-gcc83-recovery.log`, `build/file01-ctest-gcc83.log` |
| Windows standalone supervisor/private Node/live native worker with built 0.8.0 portable payload (`stop-byte`, `parent-eof`, `invalid-control`, `host-crash`, startup diagnostic and refusal of five malformed/foreign recovery layouts) | **10/10 passed** | `build/sys03-standalone-windows.log` |
| Windows portable archive startup orphan recovery, exact payload relocation, pending native session and joined shutdown | **1/1 passed** | `build/sys03-standalone-portable.log` |

The focused local run verifies real process/filesystem lock exclusion, parent-only
and simultaneous parent/worker hard kills, worker-only survival while live,
orphan removal before readiness, foreign/malformed content retention, bounded
cancellation/scan budgets, live-owner preservation, deterministic capacity
retention until verified cleanup, and written-uploads cleanup on hard kill.

## Retained installed/packaging-platform evidence

- Public 0.8.0 exact npm consumers, final standalone Windows MSI/ZIP and Linux
  DEB/RPM/portable artifacts pass installed upgrade, crash recovery, reinstall
  configuration retention and uninstall checks: Astra Linux 1.7.5 and RED OS
  7.3 exact DEB/RPM upgrades, Windows Server 2025/Ubuntu 24.04 hosted standalone
  lifecycle, and fresh registry-only npm consumers. Runtime-recovery behavior is
  unchanged after 0.8.0 (later product commits cover SSH jump, restricted-admin,
  local Gateway configuration and Linux OpenSSL provider path only).
- Installed standalone service crash recovery kills the service while an actual
  native session is awaiting certificate approval, verifies old session 404,
  restarts with only the service lock/empty runtime, and preserves public
  configuration; portable/standalone host-crash and parent-EOF modes above
  verify orphan cleanup and restart on the local Windows payload.
- Named actual connected-crash runs against Astra 1.7.5 and RED OS 7.3 recorded
  in [FILES.md](FILES.md#two-server-session-isolation) verify worker hard-kill
  cleanup, old file authority refusal, Node survival, reclamation of redirected
  shares and successful replacement RDP connection while a sibling remains
  readable; `files-retirement` verifies capacity release only after cleanup joins.

SYS-03 is closed for these named local, installed/standalone and packaging
profiles. Multi-user service isolation beyond the tested service principals and
new packaging targets remain part of the broader platform matrix rather than
this crash/orphan recovery gate.
