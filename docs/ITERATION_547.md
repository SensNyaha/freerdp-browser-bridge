# Iteration 547 - Windows generic-driver browser spool printing (PRINT-07)

Verification work on `test/print-07-live` (base `master` `6f6fb08`). No
product, native, wire or published artifact source changed. The workspace
remains **0.8.0**; immutable `v0.8.0`
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. Printer redirection remains opt-in/experimental outside the 0.8.0
capability claims.

## Scope and method

This iteration closes **PRINT-07** for the named Windows 10 and Windows Server
2022 generic-driver profiles:

- client: Windows host `SMS250429-0` with bundled linked `rdp-worker.exe`
  SHA-256 `1724cb26d722faf14cb76b08170cb4f720e1f24cba1e83b7cc04c3b24bb0a3b5`
  (helper `6004efb139776b0a7f9b37d72992f7e4da1a7a4867d4a8c1f4558529531118ba`),
  `SessionManager` with trusted `browserSpool` policy `{name: "Virtual",
  driver: "Generic / Text Only", maxJobBytes: 4 MiB, maxTotalBytes: 16 MiB}`;
- session redirection `printers: [{mode: "spool", default: true}]`, audio
  output off, `1280x720`, exact certificate-prompt acceptance checked against
  each target fingerprint;
- target 1: Windows 10 lab VM at `127.0.0.1:15390`, fingerprint
  `sha256:b4942a9177b47304c9e846f60ad98b6ac6f992b97cf88c49481248535d226458`;
- target 2: Windows Server 2022 Standard Evaluation `10.0.20348` VM
  `WIN-7UBP3P1BJ8P` at `127.0.0.1:15389`, fingerprint
  `sha256:0fc621e537e72a1fd99f3e60fe148b93630418b47806233b6ccee992cbcb0a11`;
- installed generic driver on both targets: `Generic / Text Only`
  (`prnge001.inf`, Manufacturer `Generic`, `Windows x64`);
- temporary reference queue on each target: `BridgePrint07Ref` using the same
  `Generic / Text Only` driver and a virtual file port
  (`C:\ProgramData\print07-reference.prn` on Server 2022,
  `C:\Users\sens\print07-reference.prn` on Windows 10); removed after each run;
- an interactive scheduled task in the active RDP session enumerated printers,
  verified the default redirected `Virtual` printer, printed the fixed
  `Bridge PRINT-07 fixed document` / `0123456789` document to the reference
  queue and then to the default redirected printer. The browser-spool control
  stream observed `printer.job.ready`, listed exactly one job, and downloaded
  its bytes. Downloaded bytes were compared byte-for-byte with the reference
  driver output, and the fixed text was checked in the output. No physical
  queue or host print helper was used.

## Results

| Check | Windows 10 target | Windows Server 2022 target |
| --- | --- | --- |
| Selected redirected printer | `Virtual*`, default `true`, driver `Generic / Text Only`, port `TS001` | `Virtual (redirected 2)`, default `true`, driver `Generic / Text Only`, port `TS001` |
| Driver metadata | `Generic / Text Only`, `prnge001.inf` generic Windows x64 driver | Same generic Windows x64 driver |
| `printer.job.ready` | Exactly one event; one listed job | Exactly one event; one listed job |
| Reference/driver output | 69 bytes; SHA-256 `a04b7aa98f578b2d617dc3e79ea15536cedf4f004a386ebfba3604a16c5f6bab` | 69 bytes; SHA-256 `a04b7aa98f578b2d617dc3e79ea15536cedf4f004a386ebfba3604a16c5f6bab` |
| Downloaded body | 69 bytes, byte-identical to reference; contains fixed text (`Generic / Text Only` control formatting with leading CR/LF and form feed) | 69 bytes, byte-identical to reference; contains fixed text |
| Job size vs notice | 69 == 69 | 69 == 69 |
| Host physical queue/helper | Before/after host queues empty; no host `rdp-print-broker.exe` observed; worker PID observed only while session live | Same |
| Cleanup | Task, reference printer/port/file gone; session `closed`; runtime leftover `0`; no host worker/broker/queue | Same |

Both profiles returned `ok=true`, every recorded check `true`, and
`secretLeaked=false`. The downloaded bytes are the Generic / Text Only driver
output, not a PDF or physical-printer capture; the temporary reference queue
only provided the comparable driver output and was removed afterwards. The
installed `Generic / Text Only` driver remains available on the two lab guest
VMs. The Windows 10 target's localized printer-name suffix is preserved in raw
evidence; the uncontroversial prefix `Virtual`, flag, driver and port were
validated.

## Checks and remaining gates

- Local/native/Node code was unchanged by this iteration; the full checks
  recorded in [Iteration 546](ITERATION_546.md) remain the current source
  baseline (native foundation CTest 36/36, bundled CTest 56/56, `pnpm check`
  1,424 passed / 303 skipped / 0 failed).
- **PRINT-07 checked** for the named Windows 10 and Windows Server 2022 generic
  `Generic / Text Only` browser-spool profiles.
- **PRINT-06** physical printer/vendor-driver claims remain open. Other Windows
  Server SKUs and wider platform profiles remain under SYS-06 and are not
  claimed by this iteration.

## Evidence

- `build/print07-win10-probe.json`, `build/print07-win-probe.json`
- `build/print07-win10-reference.prn`, `build/print07-win10-downloaded.prn`
- `build/print07-reference.prn`, `build/print07-downloaded.prn`
- Local harness helpers in ignored `build/current-validation/`:
  `print07_win_probe.mjs`, `print07_win10_probe.mjs`, `print07_*.ps1`,
  `win10_ssh_tool.py`, `win10_driver_setup.ps1`, and their `.out` logs.
- The server and Windows 10 lab VMs were stopped/saved after verification;
  temporary queues, ports, tasks and files were removed. The source tree was
  pruned of old build artifacts after this run (see final cleanup note).
