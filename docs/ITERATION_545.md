# Iteration 545 - Live RD Gateway connection (CON-02)

Verification work on `test/con-02-live-gateway` (base `master`
`fa7ee48`). No product, native, wire or published artifact source changed.
The workspace remains **0.8.0**; immutable `v0.8.0`
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged.

## Scope

This iteration closes **CON-02** for the named live profile:

- real **Windows Server 2022 Standard Evaluation** Desktop Experience
  (`10.0.20348`, build `20348`) lab VM, workgroup computer
  `WIN-7UBP3P1BJ8P`, with the **RDS-Gateway** role installed and
  `TSGateway` service running (`Automatic`);
- CAP `BridgeCAP` (`BUILTIN\Administrators`, password authentication) and
  RAP `BridgeRAP` (`BUILTIN\Administrators`, protocol `RDP`, resource group
  `ALL`); the RAP port list was temporarily set to `*` for the timeout port
  below and restored to `3389` after the run;
- gateway TLS certificate `CN=bridge-gw.lab.local` issued by the lab CA
  `CN=Bridge Lab Gateway CA` (SHA-256
  `4917e644c934048aa2002dcfaf650d7058bac4b93cb42ddd2efa905c52fe2606`),
  strictly verified by the client worker using the system trust store
  (`Verify return code: 0 (ok)`); the target RDP certificate
  `CN=WIN-7UBP3P1BJ8P` has SHA-256
  `0fc621e537e72a1fd99f3e60fe148b93630418b47806233b6ccee992cbcb0a11`,
  matching every accepted certificate prompt;
- client: **Astra Linux 1.7.5** (`astra`, `1.7_x86-64`, kernel
  `6.1.50-1-generic`) running staged Linux-linked `rdp-worker` (SHA-256
  `5896e64cd8728135df643562e351c4f898853f01efa9ae6b1e0cd613554c8829`,
  bridge version `0.8.0`, worker git identity `8acc0a2`, FreeRDP `3.32.1`,
  Node `v24.21.0`; `rdpGateway` and `connectCore` advertised);
- route: client resolves `bridge-gw.lab.local` to `10.0.2.2` and reaches the
  VirtualBox NAT forward `15444 -> 443` on the RD Gateway; the Gateway then
  connects to the Windows Server RDP service at `10.0.2.15:3389` inside the
  tunnel. Gateway and target are roles on the same lab server; the target
  certificate prompt independently identifies the RDP endpoint;
- credentials were read from Git-ignored `.local-tests/` files and delivered
  to the worker only over private IPC stdin/secret handling. The separate
  gateway credential used a distinct local account with its own password.
  No password appears in argv, environment, logs, public errors or evidence;
- for the timeout and mid-connect cancellation arms, a temporary passive TCP
  listener on the Gateway server (`10.0.2.15:3390`) accepted connections and
  sent no data, and the RAP port list temporarily allowed port `3390`.

## Method and results

`build/current-validation/gateway_con02_run.py` and
`gateway_suite_guest.mjs` (ignored local harnesses) ran seven scenarios
sequentially from Astra Linux 1.7.5 against the real RD Gateway. Each scenario
used a fresh `SessionManager` and runtime root, accepted only the exact target
fingerprint, and recorded failure/cancellation/cleanup behavior.

| Scenario | Result |
| --- | --- |
| Same-credentials, HTTP (`same-http`) | Connected in 510 ms; one target certificate prompt matched; 6 JPEG frames (`1024x768`, sizes `12915, 12915, 12915, 61426, 78886, 78886`); final frame 78,886 bytes, SHA-256 `4dda0fc5f75484a7aac315343d9236caf70347967c2a3c0e9795503d1d0e8677` showing the Server Manager desktop; close `closed` in 27 ms; cleanup zero |
| Separate gateway credentials, HTTP (`separate-http`) | Distinct gateway-only account and target account; connected in 744 ms; one target certificate prompt matched; 9 JPEG frames (`1024x768`, sizes `12915, 12915, 12915, 61426, 78886, 78886, 78886, 78901, 78906`); final frame 78,906 bytes, SHA-256 `88e4021ef2b3366f5d856512ca48422fa0cd08a6e3de2f2e1bd40ba9161254b5` showing the Server Manager desktop; close `closed` in 31 ms; cleanup zero |
| Gateway authentication failure (`gateway-auth-failure-http`) | Wrong gateway password with correct target credentials; no certificate prompt or frames; terminal `RDP_AUTHENTICATION_FAILED` in 393 ms; cleanup zero |
| Target authentication failure (`target-auth-failure-http`) | Correct distinct gateway credentials, wrong target password; target certificate prompt matched and was accepted; no frames; terminal `RDP_AUTHENTICATION_FAILED` in 423 ms; cleanup zero |
| Timeout through Gateway to stalled target (`timeout-stalled-target-http`) | `connectMs=5000` to `10.0.2.15:3390`; Gateway authentication/authorization and resource connection occurred; terminal `RDP_CONNECT_TIMEOUT` at 5,199 ms; no prompt or frames; cleanup zero |
| Cancellation at certificate prompt (`cancel-prompt-http`) | Real Gateway/target tunnel reached the target certificate prompt (fingerprint matched); `close()` without responding returned `closed` in 15 ms; no frames; cleanup zero |
| Cancellation during connect (`cancel-connect-http`) | Real Gateway with stalled target and `connectMs=30000`; `close()` while connecting returned `closed` in 35 ms; no prompt or frames; cleanup zero |

Every scenario spawned exactly one worker, returned `runtimeLeftover=0`,
`workerProcessesRemaining=0`, `shutdownTimedOut=false`, and manager
statistics `active=0`, `retained=0`, `tokens=0`, `attachments=0`,
`rateKeys=0`, `states={}`. The suite baseline worker count was 0, the Node
process exited 0, and scanning stdout/stderr/report for both password values
reported `secretLeaked=false`. Full suite output is in
`build/gateway-con02-astra.json` and `build/gateway-con02-astra.log`.

## Gateway-side evidence

The Windows Server RD Gateway operational log for the final run window
(`2026-12-28T19:12:31Z`-`19:13:24Z`) records 20 events: HTTP/NTLM
authorization (`200`/`300`/`302`) for the two successful connections and the
attempted authenticated arms, and `303` disconnects for the two desktop
sessions with transferred data (`40,429` sent / `344,420` received bytes and
`50,233` sent / `602,880` received bytes). The Security log records both
expected authentication failures: `4625` for the gateway account from
`10.0.2.2` (wrong gateway password) and `4625` for `Administrator` from
`10.0.2.15`/`astra` (wrong target password through the Gateway), both
`0xc000006d`/`0xc000006a`. Evidence: `build/gateway-con02-window.json`,
`build/gateway-con02-server-events.json`, `build/gateway-con02-server-profile.json`.
Desktop frame evidence: `build/gateway-frame-same-http.jpg`,
`build/gateway-frame-separate-http.jpg`.

## Cleanup

The temporary port-3390 listener process, script, PID file and firewall rule
were removed; `BridgeRAP` port numbers were restored from `*` to `3389`;
`TSGateway` remained `Running` with HTTPS port 443 listening and port 3390
closed (`build/gateway-con02-server-cleanup.json`). Both project lab VMs
(`win-server-2022-gateway` and `astra 1.7.5`) were saved with
`VBoxManage controlvm ... savestate`; no project VM remains running. The
unrelated `kubuntu_ipa_test` VM was not touched. The Astra system trust store
entry for the public lab gateway CA and the `/etc/hosts` lab name remain as
non-secret lab configuration; temporary harness/frame files were removed from
the guest.

## Checks

- Version check: `{"productVersion":"0.8.0","nativeVersion":"0.8.0","manifests":10}`;
  immutable `v0.8.0` remains `4448823340a0a20d68781d71bc1753ee34f113d0`.
- No product source changed; the full Windows `pnpm check` from Iteration 542
  remains **1,423 passed / 303 skipped / 0 failed / 0 cancelled** across 1,726
  tests.

## Outcome

**CON-02 checked** for the named live Windows Server 2022 RD Gateway HTTP/NTLM
profile with same and separate gateway credentials, verified desktop frames,
gateway and target authentication failures, timeout, cancellation and complete
worker/server cleanup. Gateway RPC transport, live PAA access-token flow, wider
Windows Server/domain profiles and physical device gates remain outside this
claim.
