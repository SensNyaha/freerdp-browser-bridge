# Iteration 517 - Live five-button, drag, wheel and resized-layout pointer matrix (INPUT-04)

Verification work on `feature/input-04-live-verification` (base `master`
`6c3dc7a`). No product/native/wire source changed; only ignored local lab
helpers, evidence logs and documentation are added. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Result

A fresh owned Debian 12 XRDP/Openbox/Tk fixture (`tests/fixtures/xrdp-lab`
Dockerfile, port `127.0.0.1:3393`) was started with a throwaway random password
and self-signed certificate. The bundled Windows linked worker connected with
certificate prompt acceptance, then a fullscreen Tk event-logging application
was run inside the XRDP session on `:10` to provide independent remote
application readback. Every input was sent through the public
`WorkerProcess.sendInput` path.

The matrix was repeated after `resizeDisplay(1280,720)` and after restoring
`resizeDisplay(1920,1080)`:

| Phase | Screen | Result |
| --- | --- | --- |
| Normal | 1920 x 1080 | all five DOM buttons, drag, both wheel axes/directions, coordinates |
| Resized | 1280 x 720 | same complete set with layout-appropriate coordinates |
| Restored | 1920 x 1080 | same complete set after restoration |

For every phase the remote Tk application recorded:

- absolute pointer coordinates matching the requested targets (`1500,850` /
  `120,120` normal and restored; `900,600` / `120,120` resized);
- DOM buttons 0..4 producing X button press/release pairs `1,2,3,8,9` at the
  exact requested coordinates;
- captured drag: left press at `(800,500)` (or `(300,300)` resized), motion to
  the drop point with button-1 state bit set, and left release at the drop point;
- vertical wheel up/down as X buttons `4/5` with state bit 0 and horizontal
  wheel left/right as `4/5` with state bit 1 (the X11/Tk wheel convention), one
  event in each of the four directions per phase.

All three phases reported `ok: true`; the worker reported one accepted
certificate prompt, only the allowed child environment keys, argv limited to the
worker executable and `--ipc-seqpacket-fd=...`, `secretsAbsent: true` and an
empty runtime after close. The credential password did not appear in probe or
container output (`leaked_password: false`). The fixture container was removed
after the run.

Evidence: `build/input04-owned-live.log`, `build/input04-run.log`.

## Scope

This closes **INPUT-04** for the named live owned-XRDP/X11 Openbox/Tk profile,
including all supported DOM buttons, captured drag, both wheel axes/directions
and normal/resized/restored layouts with independent remote application
readback. Physical mouse/trackpad hardware, additional Windows/server
applications, arbitrary content scrolling/drop targets and broader platform
matrices remain under separate gates (SYS-06/INPUT-05 and physical device
requirements).
