# Iteration 529 - Live remote managed-drive CRUD and refusal matrix (FILE-03)

Verification work on `feature/file-03-live-managed-drive-crud` (base `master`
`5a1e4fb`). No product, native or wire source changed; ignored lab helpers,
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged.

## Fresh live Windows 10 matrix

A fresh Windows 10 lab RDP session used the bundled linked worker through
`SessionManager` with trusted managed-files policy (`maxTotalBytes` 8 MiB,
`maxFileBytes` 4 MiB, `maxEntries` 64), a writable session-sandbox drive
`F03RW` (`\\tsclient\F03RW`) and read-only thinclient drive `F03RO`
(`\\tsclient\F03RO`). The exact certificate prompt fingerprint
`sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4`
was verified. Seeds were uploaded through the authenticated managed-files
owner; an owned remote PowerShell application performed the following through
the actual redirected drives.

| Requirement | Live result |
| --- | --- |
| Upload/create and exact binary readback | Remote app read both share seeds with identical SHA-256; read a host-uploaded 131,111-byte binary file (`host-new.bin`) with matching SHA-256. Remote app created an opaque 131,111-byte Unicode-named file (`remote-Ж日本語😀.bin`), read it back with exact SHA-256, and the host HTTP/native owner later read the replaced file. |
| Rename and replace | Remote app created a `nested` directory, moved the Unicode file into `nested/renamed-Ж日本語😀.bin`, verified old path absence and exact readback; replaced its content in place with a shorter 65,599-byte binary document and verified exact SHA-256. Host managed-files listing/download then observed the renamed Unicode file with the exact replaced bytes. |
| Delete | Remote app deleted a second Unicode file (`delete-Ж日本語😀.bin`) and the host-uploaded `host-new.bin`; subsequent existence checks and host listing confirmed absence. |
| Read-only share enforcement | Remote attempts to create a file, open the seed for write, rename, delete and create a directory through `F03RO` were all refused with Win32 error 5 (access denied); the read-only seed remained byte-identical to its SHA-256. Host HTTP listing/download also saw the intact seed. |
| Traversal, symlink/junction, hardlink and special/device names | Remote attempts to read via `..\..\Windows\win.ini` failed with error 2, no outside content; host-created real NTFS hardlink and directory junction inside the managed tree were both refused for remote reads (error 2, no secret content); creation of a `NUL.txt` device name was refused with error 87. Native retained suites cover Linux FIFO/device-node, further traversal/reparse/hardlink cases and stale resolved IDs. |
| Cross-session isolation and stale handles | Retained accepted two-server HTTP/RDP evidence in [FILES.md](FILES.md#two-server-session-isolation) verifies separate session sandboxes/quotas/opaque IDs, foreign principal/session refusal, crash cleanup and replacement while a sibling remains readable on Astra 1.7.5 and RED OS 7.3 across Windows framed and Linux RWS1/framed workers. Native SafeRoot/DriveSession suites cover stale resolved FileIds/views and link/device-node refusals; the live run above verifies current Windows 10 application CRUD and path/link refusal behavior. |
| Cleanup | Injected negative entries were removed; session close joined worker/runtime cleanup with an empty runtime (`leftover: 0`) and no remote scheduled task/files remained. |

Evidence: `build/file03-win-probe.log` (scalar checks, hashes and Win32 error
numbers; no credential or secret content).

## Retained and current linked/native verification

- Public 0.6.0 Windows application and installed Astra/RED OS profiles already
  established Unicode CRUD, read-only refusals and installed-service cleanup for
  Windows/Linux workers; those named release profiles are retained in
  [FILES.md](FILES.md#accepted-managed-file-capabilities).
- Current HEAD native/linked files suites (`safe-root-tests`, `rdpdr-device-tests`)
  passed in Iterations 523/524 on Windows MSVC and Linux GCC 8.3, including
  traversal, symlink/hardlink/device-node, stale-ID, quota and read-only guards.
- `rdpdr-device-tests` at current HEAD passed 7,353 assertions / 32 cases on
  Windows and 7,461 assertions / 33 cases on Linux GCC 8.3.

FILE-03 is closed for the named remote Windows 10 managed-drive CRUD/refusal
profile together with the retained named Astra/RED OS and cross-session/stale
evidence. Wider Windows Server profiles, arbitrary third-party applications,
FILE-04 transfer fairness and the complete resource/soak matrix remain open.
