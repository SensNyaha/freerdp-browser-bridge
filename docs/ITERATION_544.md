# Iteration 544 - Live session capacity soak (SYS-02)

Verification work on `test/sys-02-live-soak` (base `master`
`17f63d4`). No product, native, wire or published artifact source changed.
The workspace remains **0.8.0**; immutable `v0.8.0`
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. Printer/serial/device capability claims are unchanged.

## Scope

This iteration closes **SYS-02** for the named live load-lab profile:

- 34 temporary Linux accounts (17 on Astra Linux 1.7.5, 17 on RED OS 7.3),
  all independent XRDP accounts with no same-user reconnect shortcut;
- real Windows linked worker `build/bundled/rdp-worker.exe` (SHA-256
  `7d422bbfe87b603a05a603a1c241c546ed56ffa74c34745057a8d28b8669144b`)
  connecting through the two VirtualBox lab RDP forwarding ports;
- SessionManager limits `maxSessions=34`, `maxPerPrincipal=4`, real certificate
  prompt matching and country/route isolation;
- 30 idle sessions (lightweight xmessage on Astra, static Tk on RED OS) plus
  4 simultaneous active media sessions (animated xterm scrolling text on two
  Astra accounts and X11 moving-block scene on two RED OS accounts) continuously
  captured through media leases.

Temporary account credentials existed only in Git-ignored
`.local-tests/sys02-live-users.secrets.json` during the run and were deleted
during cleanup. No secret is present in argv, environment, logs or evidence.

## Method and results

`build/current-validation/sys02-live-soak.mjs` (ignored local harness) created
the sessions in bounded batches, responded to each certificate prompt with the
exact expected guest fingerprint (34 prompts, 0 mismatches), and ran the
following live checks:

| Check | Result |
| --- | --- |
| Initial live admission | 33 sessions connected before the failure arm: 29 idle + 4 active; no errors/reconnects |
| Per-principal limit | Fifth create under the first four-session principal refused with `SESSION_LIMIT`; worker factory delta 0 |
| Startup/connect failure | Real worker pointed at a local stalled TCP endpoint failed with `RDP_CONNECT_TIMEOUT`; active count stayed 33; all 33 live siblings stayed connected; failed attempt was terminal |
| Replacement | Replacement session connected normally, restoring 34 live sessions (30 idle + 4 active) |
| Global limit | 35th create refused with `SESSION_LIMIT`; worker factory delta 0 |
| Soak | 60,115 ms (120 checks every 500 ms); all 34 live sessions remained connected; `siblingSurvival=true` |
| Active media | Astra active sessions captured 347 frames / 12,550,357 bytes and 347 / 12,547,573 bytes; RED OS active sessions captured 278 / 3,487,387 bytes and 285 / 3,575,206 bytes; zero capture errors |
| Bridge cleanup | Manager final statistics: active 0, retained 0, tokens 0, attachments 0, rateKeys 0, states {}; 35 workers spawned (33 initial + failed + replacement), 34 live workers closed, 1 failed attempt recorded; runtime leftover entries 0; elapsed 91.3 s total |
| Lab teardown | All 34 temporary accounts/homes and RedOS helper scripts removed; both guests report 0 sys02 accounts/processes/homes; host has 0 `rdp-worker.exe` processes |

The XRDP server keeps detached sessions for reconnect after a client
disconnects; the lab teardown explicitly terminated the temporary account
sessions, deleted the accounts/homes and verified zero residual guest processes
before evidence was recorded. Bridge-side ownership cleanup (manager, workers,
media leases, tokens, runtime roots) was verified empty by the harness itself.

## Evidence

- Full run JSON: `build/sys02-live-soak.json`; raw log
  `build/sys02-live-soak.log`; progress trace `build/sys02-live-progress.log`.
- Smoke preflight for both guests: `build/sys02-smoke.json` with 3 captured
  frames each and clean runtime/manager shutdown.
- Lab cleanup receipt: `build/sys02-cleanup.json`.
- Temporary provisioning/harness scripts are ignored local test helpers under
  `build/current-validation/`; no tracked product code changed.

## Checks

- Focused printer/Node tests from Iteration 543 remain applicable to unchanged
  product source; full Windows `pnpm check` from Iteration 542 remains **1,423
  passed / 303 skipped / 0 failed / 0 cancelled** across 1,726 tests.
- Version check: `{"productVersion":"0.8.0","nativeVersion":"0.8.0","manifests":10}`.
- Workspace remains 0.8.0; immutable `v0.8.0` and published artifacts are
  unchanged.

## Outcome

**SYS-02 checked** for the named live 30-idle + 4-active-media profile on
Astra Linux 1.7.5 and RED OS 7.3 XRDP, including per-principal and global
limits, a live startup/connect failure with sibling survival, replacement,
60 s soak and complete bridge/lab cleanup. Wider server profiles, long-duration
soaks and other hardware/device gates remain separate.
