# Iteration 519 - Live US/Russian/German keyboard layout matrix (INPUT-01)

Verification work on `feature/input-01-live-verification` (base `master`
`12de6ac`). No product/native/wire source changed; ignored local lab helpers
and evidence logs are added with this documentation. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Setup

A fresh owned Debian 12 XRDP/Openbox container fixture (`bridge-input01-xrdp`
derived from `tests/fixtures/xrdp-lab/Dockerfile` plus `python3-gi`/GTK 3)
was started on `127.0.0.1:3394` with a throwaway random password and a fresh
self-signed certificate. The bundled Windows linked worker connected through
the public `WorkerProcess` with certificate prompt acceptance. Inside the live
XRDP session a fullscreen `Gtk.TextView` application on display `:10` acted as
the remote editor, logging key presses/releases and every changed buffer as
JSON lines. Remote XKB layouts were switched with `setxkbmap -layout us|ru|de`
in the same session. All key input went through public `WorkerProcess.sendInput`
physical set-1 scancodes; no direct remote injection, clipboard transfer or
committed Unicode shortcut was used.

## Verified matrix

Each row starts from a cleared editor buffer and compares exact final editor
text read back through the application's own buffer/changed events.

| Scenario | Layout | Action | Exact readback |
| --- | --- | --- | --- |
| US basic | `us` | physical H E L L O, LeftShift+Digit1 | `hello!` |
| US sided modifiers | `us` | LeftShift+A, RightShift+B, tap Left/Right Ctrl and Left/Right Alt | `AB`; presses observed as `Shift_L`(50), `Shift_R`(62), `Control_L`(37), `Control_R`(109), `Alt_L`(64), `Alt_R`(113) |
| US Left Ctrl selection | `us` | type ABC, LeftCtrl+A, Z | `z` (selection replaced) |
| US Right Ctrl selection | `us` | type ABC, RightCtrl+A, Y | `y` (selection replaced) |
| Russian | `ru` | physical G H B D T N, LeftShift+G, RightShift+A | `приветПФ` |
| German / AltGr / dead key | `de` | Z, Y, dead-acute (`Equal`), E, RightAlt+Q, RightAlt+E | `yzé@€`; right Alt arrives as `ISO_Level3_Shift` keycode 113 |
| Locks and keypad | `us` | CapsLock, A, B, CapsLock, C, NumLock, Numpad7/8/9/Add, ScrollLock | `ABc789+`; CapsLock states `[0,2]`, NumLock states `[0,16]`, `Scroll_Lock` observed |
| NumLock off keypad | `us` | NumLock toggle off, Numpad7, Numpad8 | empty string (no digits inserted) |

All rows matched (`ok: true` for every scenario). Modifier checks confirmed all
six distinct left/right modifier keycodes, AltGr/level-3 behavior, composed
dead-key text, CapsLock and NumLock state transitions, and ScrollLock delivery.
The GTK3 editor is an actual X11 remote application; text readback is its
application buffer, not just a locally computed character or log echo.

## Safety and cleanup

The worker emitted one certificate prompt and accepted the exact fixture
fingerprint. The session used the standard sanitized Windows linked worker
environment keys (`OPENSSL_MODULES`, `PATH`, `SystemRoot`, `WINDIR`,
`WINPR_NATIVE_SSPI`); spawn argv contained only the worker executable and
`--ipc-seqpacket-fd=...`. The random credential was absent from worker
logs/env/argv/outcome and from probe/container output
(`leaked_password: false`, `secretsAbsent: true`), and the runtime directory
was empty after close (`leftover: 0`). The fixture container was removed after
the run. No tracked secret or private helper is committed.

Evidence: `build/input01-owned-live.log`, `build/input01-run.log`.

## Result

**INPUT-01** is closed for the named live owned-XRDP/GTK3 profile: US, Russian
and German layouts, both sides of Shift/Control/Alt, AltGr, dead-key
composition, keypad with NumLock on/off, CapsLock, ScrollLock and exact remote
editor readback pass. Physical keyboard hardware, additional languages/OS IME
composition, other server/application profiles and broader international
hardware matrices remain tracked elsewhere (`INPUT-02`, physical/SYS-06 gates).
