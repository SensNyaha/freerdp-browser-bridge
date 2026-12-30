# Iteration 526 - Remaining clipboard format, permission, quota and producer matrix (CLIP-01)

Verification work on `feature/clip-01-live-clipboard-matrix` (base `master`
`b2f6a10`). No product, native or wire source changed; ignored lab helpers,
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged.

## Fresh live Windows 10 matrix

A fresh Windows 10 lab RDP session used the bundled Windows linked worker via
`SessionManager`/`NativeSessionWorker`, public control leases and an owned
remote PowerShell/Win32 clipboard fixture running inside the same interactive
desktop session (`OpenClipboard`/`SetClipboardData`/`GetClipboardData` for
`CF_UNICODETEXT`, `HTML Format` CF_HTML bytes and `CF_DIBV5`). The session
accepted only the exact lab certificate prompt
`sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4`
and configured `clipboard: { mode: bidirectional, text: true, html: true,
images: true, maxItemBytes: 16384 }`.

| Area | Live result |
| --- | --- |
| Permissions/ownership | Before `startClipboard`, text read/write returned `unavailable`; a media lease was rejected for clipboard access; only one control grant owned all formats. |
| Text both directions | Local Unicode/emoji/multiline text was accepted and was readable by the remote Win32 clipboard app with exact LF/CRLF normalization. Remote producer writes produced two newer revisions with exact readback; an old-revision read returned `stale`. |
| HTML both directions | Local fragment with bold/table formatting, Unicode and text fallback was accepted; remote `HTML Format` bytes carried exact CF_HTML offsets and fragment plus fallback text. Two remote `HTML Format` producer changes produced accepted reads with exact fragments; an old-revision read returned `stale`. |
| Image both directions | A 32 x 32 opaque RGBA pattern was accepted and appeared remotely as canonical `CF_DIBV5` (124-byte header, top-down, exact BGRA pixels). Two remote `CF_DIBV5` producer changes produced exact RGBA readback; an old-revision read returned `stale`. |
| Quotas/item limits | Exact text boundary 8,191 ASCII bytes (`(8191+1)*2 = 16384`) was accepted and read remotely; 8,192 bytes was refused as `invalid`. HTML body above `maxItemBytes-170` and 64 x 64 image above the item cap were refused as `invalid`; the active offer remained usable. |
| Revoke | `stopClipboard()` was accepted, local accepted/pending state cleared, and the remote OS clipboard no longer exposed text, HTML or image (`remoteAfterRevoke` all false). |
| Bounded parsers/fail-closed | Focused clipboard unit suites at current HEAD passed **127/127** (wire/codec HTML/image/text, budgets, ownership, permissions, malformed/truncated/over-quota refusal). Retained native/hosted sanitizer/fuzz and historical OS/application profile evidence remain in the clipboard documents. |
| Cleanup/secrets | Exact credential values were absent from probe results, control events, INFO worker logs and raw stderr (`secretsAbsent: true`); session close left an empty runtime (`leftover: 0`). |

Evidence: `build/clip01-win-probe.log` (JSON checks/statuses),
`build/clip01-unit-all.log` (127 unit passes).

## Retained named profile evidence

- Owned XRDP 0.10.1 / prepared Tk Unicode text roundtrip in both directions,
  real headed Edge Clipboard API, permission denial, no-format revoke, viewer
  clearing and joined PID/runtime cleanup remain recorded from the accepted
  named XRDP clipboard slice ([clipboard history](history/iterations/401-450.md#iteration-404)
  and [Windows Notepad slice](history/iterations/351-400.md#iteration-392)).
- Owned XRDP negative HTML peer evidence records explicit HTML refusal with no
  implicit text fallback and a separate explicit Unicode read.
- Headed Edge OS ClipboardItem text/HTML and opaque PNG profiles plus actual
  Windows RDP HTML and image application profiles remain recorded in
  [CLIPBOARD_BROWSER.md](CLIPBOARD_BROWSER.md) and its linked release records.
  Those runs establish real browser Clipboard API permission/grant behavior
  and additional application profiles; this iteration did not repeat their
  headed-browser steps.

## Scope

CLIP-01 is closed for the named live Windows 10 + owned remote Win32 clipboard
fixture matrix across text/HTML/image and for the retained named XRDP/Tk text
and Edge OS/RDP profiles. Explicit bounds/refusal behavior is covered by the
current unit suites. OS file clipboard remains intentionally disabled
(CLIPFILE-01); XRDP HTML/image are not claimed, arbitrary third-party
applications/servers and total CPU/RSS clipboard budgets remain outside these
named profiles.
