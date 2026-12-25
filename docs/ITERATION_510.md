# Iteration 510 - Hosted 0.8.0 candidate closure and CI gate fixes

Unreleased release-preparation work on `release/0.8.0`. Public stable remains
**0.7.0**; no stable 0.8.0 tag, public archive or stable publication has been
made. The immutable acceptance prerelease candidates and failed attempts are
retained separately.

## Source and CI fixes (`d060935`, `1d71963`)

- `d060935`: the hosted GCC 8.3 foundation CTest container used
  `--cap-drop ALL`, so the Linux serial admission test's `probe_as` child
  could not `setresgid`/`setresuid` to UID 65534 and returned
  `AdmissionFailure::io_error` instead of exercising the kernel permission
  refusal. The GCC 8.3 workflow grants only `SETUID` and `SETGID` to that
  CTest container while keeping `--security-opt no-new-privileges`; test
  assertions and timeouts are unchanged. The fixture README records the
  exact capability boundary.
- `d060935`: hosted Windows `Expand-Archive` failed with the runner's
  PowerShell/.NET overload error. `scripts/standalone/extract-node.ps1` now
  replaces only the requested destination and extracts with
  `System.IO.Compression.ZipFile.ExtractToDirectory`; local fresh Node and
  WiX extraction plus a direct MSI build pass.
- `1d71963`: the `ipc-fuzz` sanitizer/fuzz target linked `output_queue.cpp`
  whose cache hooks reference the existing host-printer/cache-wire
  implementations. Add `native/ipc/host_printers.cpp` and
  `native/printers/cache_wire.cpp` to the target.

## Retained candidate attempts and final hosted acceptance

- First public candidate `042b4dc` (prerelease tag
  `standalone-candidate-0.8.0-042b4dcd0a1e`, release ID `497180526`)
  retained failed GCC 8.3 CTest and Windows standalone extraction jobs plus
  an initial Windows NTFS source-worker ECONNRESET flake; failed logs are
  retained under `build/current-validation/`.
- Second candidate `dc75c36` (tag `standalone-candidate-0.8.0-dc75c364488b`,
  release ID `497192281`) passed hosted GCC 8.3 CTest and hosted standalone
  run `51768649585` (Windows Server 2025 and Ubuntu 24.04 candidate builds,
  installed 0.7.0-to-0.8.0 upgrades, combined verification), while the
  sanitizer `ipc-fuzz` link failed; retained as a failed source-CI attempt.
- Final candidate `5c91a0f8120be4e36071d429398b4cadd2cdb59d` (tag `standalone-candidate-0.8.0-5c91a0f8120b`, release ID
  `497202593`, public branch head `3d2c3872e3d00ad202b8d35511f51a9788a0a55d`)
  passes hosted source CI `[foundation 51770194145](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194145), [GCC 8.3 51770194328](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194328), [Windows NTFS 51770194250](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194250), [standalone 51770194202](https://github.com/SensNyaha/freerdp-browser-bridge/actions/runs/51770194202)` and hosted standalone run
  `51770194202`. The standalone candidate artifacts are
  `candidateOnly: true` and were downloaded and hash-verified:

- `freerdp-bridge-0.8.0-1.x86_64.rpm`: 123041484 bytes, SHA-256 `60047392ed54555c9d8d70549bfc8f5c8c75b0208ae24e5be4b07a0b5337878e`.
- `freerdp-bridge-0.8.0-corresponding-source-linux-x64-gnu.tar.gz`: 4007424 bytes, SHA-256 `5fb4e4b69bd58bc306ab4ab978b2f7ba1b77617c7752d7d030b1f57f7b00ad59`.
- `freerdp-bridge-0.8.0-corresponding-source-win32-x64.tar.gz`: 440158 bytes, SHA-256 `e22154f583ff956070c90ef6225c6c8596a9f8bc9db32f065fee8654755af6b3`.
- `freerdp-bridge-0.8.0-linux-x64-gnu.tar.gz`: 122809152 bytes, SHA-256 `d7f08318f093264ea996fff0a5fc9d841bb25f0a842f75d5ae5226322027a0b3`.
- `freerdp-bridge-0.8.0-win32-x64.msi`: 37003712 bytes, SHA-256 `293828cd4aab014f6f04d126d1888f7bfefe23fa798110bd930c6e9c0666827d`.
- `freerdp-bridge-0.8.0-win32-x64.zip`: 48102347 bytes, SHA-256 `e329a9ba069cdcfe5bfe94c9a7bce07eacb21f97c83d9174a25cff2f7f57d315`.
- `freerdp-bridge_0.8.0_amd64.deb`: 122453004 bytes, SHA-256 `c0f38b3e6f444fc72c0f91260e7b1f91e908a32be7b4bfb4dfc7e03727a7bbfb`.

## Local verification still binding

- Full versioned Windows `pnpm check`: `1397/293/0/0`
  (`507-check.log`); Linux `1402/312/0/0`
  (`509-linux-check-final2.log`). A later canonical-path Windows rerun
  passed 1395 and retained two Edge PCM browser 3-second timeouts
  (`510-check.log`); the unchanged isolated rerun passed 5/5
  (`510-edge-pcm-isolated.log`). The earlier `R:` subst-alias run failed only
  with duplicate ESM class identities and is retained
  (`510-check-alias-path-failed.log`). Hosted foundation CI at the final
  candidate passes the Windows MSVC full `pnpm check`, four Linux compiler
  jobs and sanitizers/fuzz. Test-only `c06a589` fixes remain in place.
- Native CTest: Windows foundation 36/36 and linked 56/56; GCC 8.3 container
  `3/3` plus targeted assertions; exact RED OS 7.3 GCC 11.4.1 linked CTest
  `57/57` with source hash `e1d5f5b1...`, worker SHA-256 `916d3659...`.
- Eight exact-archive consumers (strict TypeScript, 12 inventory profiles and
  15 synthetic-RDP managed-file profiles), ten isolated npm dry runs, MSI
  policy extraction 2/2, Linux application/runtime-image SBOM and known-secret
  audits, and installed Astra 1.7.5 / RED OS 7.3 0.7.0-to-0.8.0 upgrades pass.
- Prepublication aggregate:
  `build/current-validation/inventory08-prepublication-acceptance.json`.
  Public 0.7.0 remains immutable; final release publication is the next gate.
