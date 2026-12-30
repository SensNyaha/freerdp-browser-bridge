# Iteration 522 - Live server/codec profile matrix (GFX-01)

Verification work on `feature/gfx-01-live-profile-matrix` (base `master`
`ead02c8`). No product/native/wire source changed; ignored lab probes,
sanitized screenshots/logs and documentation are added. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Live profiles

Each session used the bundled Windows linked worker through `SessionManager` +
`NativeSessionWorker`, accepted the exact lab certificate prompt, requested
1920 x 1080 with dynamic resolution, and exercised:

1. the first 1080p frame and readable text (fixed text shown by a Windows
   WinForms document window for Windows profiles; owned XRDP/Openbox/Tk
   `desktop.py` text tiles for XRDP profiles);
2. cursor state delivery (shape/visibility/revision; the server does not echo
   local pointer moves, so server position remains `(0,0)` while local pointer
   position remains a client/browser overlay responsibility);
3. `resizeDisplay` to 1280 x 720, capture, restore to 1920 x 1080 and capture;
4. control/media lease detach and fresh attachment, checking replayed display
   generation/framebuffer revision, cursor snapshot and frame;
5. joined session close and empty runtime (`leftover: 0`).

| Server / color depth | Negotiated profile | First frame | Resize 1280x720 | Restored 1920x1080 | Reattachment | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Windows 10, 24-bit | classic bitmap; `rdpgfx` not negotiated (`noGfx=true`) | 77,884 B, readable text | 56,233 B, generation 1 -> 3 | 77,884 B | display gen 3/fb 21 matches, cursor rev 7 replay, frame 77,884 B rev 32 | `build/gfx01-win-classic24.log`, `gfx01-classic24-first.jpg`, `gfx01-classic24-resized.jpg`, `gfx01-classic24-restored.jpg`, `gfx01-classic24-reattached.jpg` |
| Windows 10, 32-bit | RDPGFX CAPVERSION_8/81, server confirmed 81; `RDPGFX_CODECID_CAVIDEO` (RemoteFX); no AVC | 78,165 B, readable text | 60,564 B, generation 2 -> 4 | 79,975 B | display gen 4/fb 15 matches, cursor rev 3 replay, frame 78,165 B rev 22 | `build/gfx01-win-gfx32.log`, `gfx01-gfx32-first.jpg`, `gfx01-gfx32-resized.jpg`, `gfx01-gfx32-restored.jpg`, `gfx01-gfx32-reattached.jpg` |
| XRDP 0.9.21 (owned Debian 12), 32-bit | `rdpgfx` listener loaded but no CapsConfirm/active GFX; classic bitmap fallback | 153,791 B, readable desktop text | 75,761 B, generation 1 -> 3 | 161,170 B | display gen 3/fb 109 matches, cursor rev 10 replay, frame 161,242 B rev 141 | `build/gfx01-xrdp0921-live.log`, `gfx01-xrdp0921-first.jpg`, `gfx01-xrdp0921-resized.jpg`, `gfx01-xrdp0921-restored.jpg`, `gfx01-xrdp0921-reattached.jpg` |
| XRDP 0.10.1 (owned Debian 13), 32-bit | RDPGFX CAPVERSION_81; server selected `RDPGFX_CODECID_CAPROGRESSIVE` and `RDPGFX_CODECID_PLANAR`; no AVC | 157,569 B, readable desktop text | 77,424 B, generation 2 -> 6 | 165,018 B | display gen 6/fb 19 matches, cursor rev 10 replay, frame 165,328 B rev 23 | `build/gfx01-xrdp101-live.log`, `gfx01-xrdp101-first.jpg`, `gfx01-xrdp101-resized.jpg`, `gfx01-xrdp101-restored.jpg`, `gfx01-xrdp101-reattached.jpg` |

For the Windows 10 classic profile, the same probe observed no RDPGFX channel
negotiation and no `codecId` events; for the Windows 10 RDPGFX profile it
observed `RecvCapsConfirmPdu: RDPGFX_CAPVERSION_81` and `Got GFX
RDPGFX_CODECID_CAVIDEO`; for XRDP 0.9.21 it observed only `Loading Dynamic
Virtual Channel rdpgfx` / listener creation and no caps confirm; for XRDP
0.10.1 it observed `RecvCapsConfirmPdu: RDPGFX_CAPVERSION_81` and the
CAPROGRESSIVE/PLANAR wire commands. Each live session accepted one exact
certificate fingerprint, left no runtime contents, and used no changed product
or native source.

## Unsupported profiles reported explicitly

- **AVC420**: not selected/negotiated by either tested Windows 10 or XRDP
  server profile in this matrix. Synthetic AVC420 admission/decoder tests and
  the existing linked fixtures remain valid component evidence, but are not
  claimed as a live negotiated AVC420 desktop profile.
- **AVC444/AVC444v2**: explicitly disabled in the client (`FreeRDP_GfxAVC444`
  false) and `Gfx::command` returns `ERROR_NOT_SUPPORTED`; no live AVC444
  profile is claimed.
- **True scaled-output mapping**: still rejected by the existing bridge/FreeRDP
  contract; only identity output mapping was exercised here.
- Windowed GFX mapping, Windows Server profiles, wider XRDP/Astra/RED OS
  versions, 30-minute soak and performance budgets remain outside this named
  matrix (tracked under SYS-06, GFX-04 and CON-06).

## Result

**GFX-01** is closed for the named live Windows 10 classic-24/RDPGFX-32 and
owned XRDP 0.9.21/0.10.1 profiles with first-frame text, cursor state/replay,
resize/restoration and reattachment replay verified. It explicitly records the
AVC420/AVC444 profiles as not negotiated/unsupported for these targets and
configurations.
