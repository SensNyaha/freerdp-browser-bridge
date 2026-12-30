# Iteration 521 - OS IME composition and committed multiline Unicode readback (INPUT-02)

Verification work on `feature/input-02-live-verification` (base `master`
`6d88662`). No product/native/wire source changed; ignored local lab helpers
and evidence logs are added with this documentation. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## OS IME composition (owned XRDP/GTK3 + IBus Hangul)

A fresh owned Debian 12 XRDP/Openbox container image was extended with
IBus 1.5.27, `ibus-hangul` 1.5.4, `ibus-gtk3` and the GTK 3 editor app. The
session started `ibus-daemon -drx` inside its `dbus-run-session`, selected the
`hangul` engine, and launched the focused `Gtk.TextView` app with
`GTK_IM_MODULE=ibus`/`XMODIFIERS=@im=ibus`. The test used the public
`WorkerProcess.sendInput` physical set-1 scancode path after selecting Hangul
input mode with Shift+Space, then sent the six Dubeolsik composition keys
`g k s r m f` followed by Space to commit the preedit.

The application's own text buffer read back exactly `한글 ` (Hangul U+D55C
U+AE00 plus the committing space). The engine query inside the same D-Bus
session reported `hangul`; the key sequence and `changed` events show the
commercial IME converting composed jamo to syllables before the app buffer
received them. The worker accepted the exact fixture certificate, reported
`secretsAbsent: true`, `argvOnlyAllowed: true`, sanitized Windows-worker
environment keys, and an empty runtime. Password leakage was false; the
container was removed after the run.

Evidence: `build/input02-xrdp-hangul-live.log` (OS IME scenario
`hangul.ok=true`; the same log intentionally retains the XRDP committed-Unicode
limitation described below), `build/input02-run.log`.

## Committed multiline Unicode + supplementary characters (Windows 10 app)

A Windows Forms multiline TextBox application was placed in the authorized
Windows 10 lab session and launched from the RDP desktop through Win+R. It
posts its exact `TextBox.Text` back as UTF-8 JSON to a host-side file polled
over the lab OpenSSH access. One public `sendInput({type: 'text', ...})` batch
was sent:

```
Line 1: Привет 日本語 😀🚀
Line 2: é\tend
```

with an actual LF between lines, tab, combining acute, Cyrillic, Japanese and
the supplementary emoji U+1F600/U+1F680. The Windows edit control normalized
the committed LF to its standard CRLF on readback; every other character and
all supplementary pairs/combining marks matched exactly. The readback
codepoint list includes `41f 440 438 432 435 442` (Cyrillic), `65e5 672c 8a9e`
(Japanese), `1f600 1f680` (supplementary), `301` (combining acute), tab `9`,
and the expected CRLF `d a`.

The session used exact fingerprint
`sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4`,
one accepted prompt, sanitized worker environment keys
(`OPENSSL_MODULES`, `PATH`, `SystemRoot`, `WINDIR`, `WINPR_NATIVE_SSPI`),
allowed argv only, no credential leak, and `leftover: 0`.
Evidence: `build/input02-windows-live.log`, `build/input02-windows-run.log`.

## Retained XRDP committed-Unicode limitation

The same committed Unicode batch was also sent to the owned Debian 12 XRDP
0.9.21 (`input02-xrdp-hangul-live.log`) and Debian 13 XRDP 0.10.1
(`build/input02-unicode-live.log`) profiles. Both delivered ASCII, tab and LF
but dropped Cyrillic, Japanese, combining acute and supplementary characters in
this X11/xorgxrdp path (`Hello  Line 2\t e end`). The OS IME composition above
is therefore claimed for the owned XRDP/GTK3/IBus profile, while committed
non-ASCII readback is claimed for the Windows 10 application profile; non-ASCII
committed Unicode on those XRDP versions remains an explicit platform limitation
under broader server profiles, not silently treated as supported.

## Partial/uncertain delivery and no automatic duplicate retry

- Native `build/foundation/ipc-tests.exe "Unicode*"` passed **3 test cases /
  73 assertions** (`build/input02-native-unicode-tests.log`): a failing Unicode
  unit stops the batch immediately, no following units are sent, an accepted
  down whose release failed is retained for release retry only, no automatic
  replay occurs, and the partial batch cannot be undone.
- Focused Node `tests/unit/input.test.mjs` + `tests/integration/input.test.mjs`
  with the Windows linked binary passed **16/16** (`build/input02-node-input-tests.log`):
  bounded UTF-16BE vectors and malformed refusal, Ubuntu/Edge preedit staying
  local, one explicit commit, unavailable/pause statuses retaining the draft
  without automatic retry, and control timing/limits.

## Result

**INPUT-02** is closed for the named live profiles: OS IME composition
(IBus Hangul on owned XRDP/GTK3) and committed multiline Unicode including
supplementary characters with exact remote application readback (Windows 10
WinForms TextBox, with verified LF-to-CRLF edit-control normalization), plus
native and Node partial/uncertain no-retry evidence. Other OS IMEs/languages,
broader Windows/server/application profiles and non-ASCII committed Unicode on
XRDP 0.9.21/0.10.1 remain explicitly scoped limitations.
