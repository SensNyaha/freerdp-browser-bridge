# Iteration 501 - Live safe input release across session boundaries

Unreleased verification work on `feature/input-release-live`. The workspace
remains at **0.7.0**. No product, native or wire source changed in this
iteration; only the ignored local lab harness and documentation are added.
This closes the target owned-XRDP **INPUT-03** release verification on exact
Astra Linux 1.7.5 and RED OS 7.3.

## Runtime evidence

The Windows linked worker (`build/spool-linked462/rdp-worker.exe`) and Node
`NativeSessionWorker`/`SessionManager` ran against the lab XRDP guests through
local SSH forwards. A persistent private observer on the guest read the active
XRDP X11 display with `XQueryKeymap` and `XQueryPointer` only; it injects no
input and logs only fixed JSON fields. Test credentials remained in the
git-ignored `.local-tests` file and reached the worker only through private IPC.

Each boundary held Control, Shift, left mouse and right mouse at `(400, 300)`.
Before release, the independent X11 observer reported keycodes `[37, 50]`
(Control_L and Shift_L) and pointer buttons bitmask `3` (left and right).
Every boundary ended with `controlLeft: false`, `buttons: 0`, `held: []`, a
joined worker shutdown and an empty runtime directory.

| Boundary | What was sent | Observed result |
| --- | --- | --- |
| Explicit reset (blur/release path) | Public `control.sendInput({ type: "reset" })` after a fresh 1024 x 768 JPEG desktop render | Ctrl/Shift and left/right released; no stale lease involved; joined cleanup |
| Detach | `control.release()` while held, then `control.sendInput({ type: "reset" })` on the detached lease | Manager reset cleared remote state; the detached lease was refused with `ATTACH_INVALID` |
| Close | `manager.close(sessionId, owner)` while held | Graceful worker close delivered reset before teardown; worker PID retired and runtime emptied |
| Transport loss and reconnect | Controlled local TCP relay drop and blocked retry, restore, manager worker replacement, old-token/lease refusal, fresh media lease and JPEG before explicit reset | Old token and old lease refused with `ATTACH_INVALID`; inherited buttons persisted until the post-render reset; reset cleared all held state; post-reset JPEG captured; joined cleanup |

The post-render reset order follows the accepted behavior in [INPUT.md](INPUT.md):
the reference client sends one initial reset after the matching desktop has
rendered. A reset sent before XRDP finishes attaching its session module can be
dropped by the server; no fixed production delay or wire change was added.

## Live guest results

| Guest | XRDP / xorgxrdp | Result | Evidence |
| --- | --- | --- | --- |
| Astra Linux 1.7.5 (exact target) | `xrdp 0.9.23.1-0astra3`, `xorgxrdp 1:0.9.19-0astra4` | All four boundaries passed; inherited state before reset was `controlLeft: false, buttons: 3` after server keyboard synchronization, reset produced `controlLeft: false, buttons: 0, held: []`; reconnect JPEG 12915 bytes, post-reset JPEG 49116 bytes; 2 worker instances, 1 blocked retry connect | `build/501-astra175-input-release.log` |
| RED OS MUROM 7.3 | `xrdp 0.10.6.1-2.el7`, `xorgxrdp 0.10.5-1.el7` | All four boundaries passed; inherited and rendered-before-reset state was `controlLeft: true, buttons: 3, held: [37, 50]`; reset produced `controlLeft: false, buttons: 0, held: []`; reconnect JPEG 12915 bytes, post-reset JPEG 25232 bytes; 3 worker instances, 2 blocked retry connects | `build/501-redos-input-release.log` |

Both runs used the current linked worker and a fresh 1024 x 768 desktop frame
before the reconnect reset. Logs contain no passwords, certificate secrets or
private input text.

## Legacy lab note

The older Astra Linux 1.7.4 legacy VM (`xrdp 0.9.21.1-0astra1`,
`xorgxrdp 1:0.9.19-0astra1`) is not the target Astra 1.7.5 platform. On that VM
the XRDP connection child aborts with `SIGABRT` and glibc heap-corruption
messages after client input, which disconnects the session before a subsequent
reconnection. Clean-service probes and the no-input/no-reset controls are kept
in `build/501-probe-*-astra174.log`; they are retained diagnostics, not
acceptance results for Astra 1.7.4. Target Astra 1.7.5 and RED OS 7.3 above do
not reproduce the abort.

## Verification baseline

No product or native file changed in this iteration. The last full workspace
check on the unchanged code commit `22eb6c9` remains **1388 passed / 292
skipped / 0 failed / 0 cancelled**, 1680 total (`build/500-check-final.log`),
with build, lint, format and tests included.

## Remaining gaps

- Live authentication-refusal evidence for CON-05 remains open: XRDP keeps its
  interactive login dialog instead of returning an RDP authentication failure,
  and the current Windows lab endpoint has no verified RDP listener/credentials.
- Immediate reset before the first rendered desktop frame is not claimed for
  XRDP; the accepted contract resets after the desktop renders.
- Windows application/presentation hard-loss release, physical keyboard/mouse
  hardware, full layout/IME and touch/pen matrices remain separate gates.
- Legacy Astra 1.7.4 XRDP 0.9.21.1 input abort is recorded as a lab/server
  limitation and is not covered by target Astra 1.7.5 evidence.
