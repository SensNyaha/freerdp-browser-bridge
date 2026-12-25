# Iteration 474 - Emulated Windows COM VM validation

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. No product source changed in this iteration. This is an emulated
Windows 10 VM run of the existing Windows COM backend and test binaries; no
physical serial device, real-driver latency qualification, remote RDP
application or platform acceptance is claimed.

## Lab validation

- A Windows 10 Enterprise x64 VirtualBox guest at build 19045.6456 was used
  as a local test host. Its previous Guest Additions 7.2.8 WDDM driver was
  disabled (`VBoxWddm` service start type 4) after the desktop froze following
  an installed Windows update; the test workload ran on the basic display
  driver. The cause of that guest freeze (driver/update interaction) was not
  isolated and this workaround is recorded as a lab environment blocker, not a
  product change.
- The signed com0com 3.0.0 driver package was installed in the guest after
  importing its catalog signer and timestamp certificate chains into the lab
  VM trust stores. A null-modem pair `CNCA0` = `COM10`, `CNCB0` = `COM11` was
  created; PnP reported all three devices `OK`, the `SERIALCOMM` registry map
  contained both ports and `SerialPort.GetPortNames()` returned
  `COM10,COM11`.
- Existing MSVC foundation test binaries and their debug runtime DLLs were
  copied into an ASCII VM directory. Tests ran as the temporary `bridge`
  member through VirtualBox guest control.

## Verification

Logs are local build outputs under `build/`.

| Scope | Result | Local log under build/ |
| --- | --- | --- |
| Windows Node 24 / pnpm check | not rerun: no product source changed; latest clean check remains Iteration 472 | 472-check.log |
| Emulated Windows VM com0com pair setup | `COM10`/`COM11` primary/master pair, PnP status `OK` | vm-ipa-com0com-ports.log |
| `host-port-com-loopback.exe --confirm-dedicated-loopback COM10` with echo peer on `COM11` | exit 0, `Local COM loopback passed.`, peer read 16 and echoed 16 bytes | vm-ipa-com-results.log |
| Same loopback with non-echo peer | exit 1, `COM loopback failed at echo timeout.`, peer read 16 bytes and sent no echo | vm-ipa-com-results.log |
| `host-port-com-tests.exe` in the VM | 170 assertions in 8 test cases passed, exit 0 | vm-ipa-com-results.log |
| Hidden `[com-stall]` and `[com-sync-stall]` children in the VM | both exit 205 with `simulated pending cancellation` / `simulated synchronous stall` | vm-ipa-com-results.log |

The loopback probe exercises exclusive admission, 9600 8N1 readback, a
16-byte binary echo across the virtual pair, handle close/reopen and profile
restore. The virtual pair is an emulated null-modem fixture; this run does not
establish behavior of a physical UART driver, original device settings on
physical hardware, line profiles over RDP or remote application transfers.

## Remaining acceptance

[DEVICE-02a through DEVICE-02d](V1_ACCEPTANCE_MATRIX.md#smartcard-serial-parallel-and-usb)
remain open, including the DEVICE-02b Windows local preflight on a qualified
physical/real-driver loopback with independent comparison of initial baud,
line settings and timeouts, remote application IO over RDP, unplug during IO,
Windows LPT, line profiles, sensitive-device audit, PRINT-07 through PRINT-09
and exact Astra Linux 1.7.5 / RED OS 7.3 platform acceptance.
