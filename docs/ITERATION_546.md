# Iteration 546 - Live Windows Server AUDIN microphone lifecycle (AUDIO-02)

Verification work on `test/audio-02-live` (base `master` `88bdc84`).
Product changes were developed on `fix/audin-windows-pcm44100` and
`fix/microphone-opus-timestamp`. The workspace remains **0.8.0**; immutable
`v0.8.0` (`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts
are unchanged.

## Scope

This iteration closes **AUDIO-02** for the named live profile:

- host: Windows Lenovo `21SK` `SMS250429-0`, Edge
  `159.0.4402.78` (headless via Playwright `1.64.0`), actual Intel Smart Sound
  microphone array through `getUserMedia`; **no generated host audio was
  emitted** (`hostAudioEmitted=false` in every report). The independent
  inventory probe (`build/audio-host-microphone.json`) records the active
  device `По умолчанию - Набор микрофонов (Технология Intel® Smart Sound для
  цифровых микрофонов)` at 48 kHz stereo, 16-bit, with echo cancellation,
  noise suppression and automatic gain control disabled. The acoustic input was
  the user's real background room/music signal captured by the host
  microphone;
- client runtime: bundled `rdp-worker.exe` SHA-256
  `eec62bd0be7d598876741b514449b79e538f5c19dc7a9c7eff2f7c83e009b7af`
  (helper `35b55fa44e89be04000cefb7c96dea45f6791f537e86ae95b24301b0e37bf4eb`),
  FreeRDP `3.32.1`, version `0.8.0`, `createSessionServer` plus
  `NativeSessionWorker`, real Edge reference-viewer attachment. The later
  clean post-test native rebuild produced a fresh manifest/worker hash
  `1724cb26d722faf14cb76b08170cb4f720e1f24cba1e83b7cc04c3b24bb0a3b5`
  (helper `6004efb139776b0a7f9b37d72992f7e4da1a7a4867d4a8c1f4558529531118ba`)
  from the same product source plus the unrelated test-only stack fix below;
- server: Windows Server 2022 Standard Evaluation (`10.0.20348`) VM
  `WIN-7UBP3P1BJ8P` with RDS-RD-Server, target RDP at `127.0.0.1:15389`,
  target certificate SHA-256
  `0fc621e537e72a1fd99f3e60fe148b93630418b47806233b6ccee992cbcb0a11`
  accepted through the prompt flow; screen `1024x768`, `audioOutput='off'`,
  microphone codec `pcm` or `opus`;
- server-side remote recorder: WinMM helper `C:\ProgramData\audio-recorder.exe`
  run under the active RDP session, capturing the `Remote Audio` capture device
  (`deviceIndex=0`) at 48 kHz stereo 16-bit into
  `C:\ProgramData\audio-capture.wav`; the Windows Server AUDIN offer contained
  only PCM16 stereo 44100 Hz, exercising the new 44.1 kHz worker profile;
- local harnesses (ignored build artifacts):
  `build/current-validation/audio_con02_harness.mjs` (browser lifecycle and
  denial scenarios), `audio_analyze_capture.py` (20 ms window RMS/energy
  analysis), `audio_session_start_record.ps1` and
  `audio_session_record_result.ps1` (remote scheduled-task recording), and
  `server_put_file.ps1`/`server_get_file.ps1` (remote evidence transfer).
  Credentials were read only from Git-ignored `.local-tests/`; every report has
  `secretLeaked=false`.

The live browser harness performs one explicit permission-granted lifecycle per
codec: start capture, stop, confirm silence, start again, detach while capture
is active, obtain fresh control/media attach tokens for the same session,
reattach, start a third capture, stop, and observe trailing silence. A separate
denial scenario clicks start with browser permission denied
(`--deny-permission-prompts`) and confirms that no samples are sent or recorded.
No host sound is generated; the central signal is the real microphone input.

## Live results

| Scenario | Browser lifecycle | Remote recorder WAV analysis |
| --- | --- | --- |
| PCM lifecycle | `requests=1/granted=1/stopped=1/faults=0`; each capture sent and accepted 180/180 packets with 0 dropped; detach during capture 2; fresh-token reattach then capture 3 180/180; source epochs advanced to 2 and 4 | 30.469 s captured; **3 isolated bursts** `2.96 / 2.24 / 2.92 s` at `14.12-17.08`, `20.40-22.64`, `25.16-28.08`; silence gaps `3.32 / 2.52 s`, trailing `2.389 s`; RMS floor `0.000010`, max `0.004941`; verdict `microphone_capture_bursts_isolated` |
| Opus lifecycle | `requests=1/granted=1/stopped=1/faults=0`; each capture sent and accepted 181/181 packets with 0 dropped; detach during capture 2; fresh-token reattach then capture 3 181/181; source epochs advanced to 2 and 4 | 20.969 s captured; **3 isolated bursts** `3.10 / 2.26 / 3.50 s` at `3.38-6.48`, `9.72-11.98`, `14.58-18.08`; silence gaps `3.24 / 2.60 s`, trailing `2.889 s`; RMS floor `0.000010`, max `0.012850`; verdict `microphone_capture_bursts_isolated` |
| PCM permission denial | `requests=1/granted=0/stopped=1/faults=0`; `sent=0/accepted=0/offered=0`; source stayed ready but no capture or grant; start button returned to enabled | 10.069 s of silence; **0 bursts**; max RMS `0.000011`; verdict `denied_no_capture_silence` |
| Opus permission denial | `requests=1/granted=0/stopped=1/faults=0`; `sent=0/accepted=0/offered=0`; source stayed ready but no capture or grant; start button returned to enabled | 10.459 s of silence; **0 bursts**; max RMS `0.000011`; verdict `denied_no_capture_silence` |

Every run finished with `failure=null`, `secretLeaked=false`, one clean browser
session, `runtimeLeftover=0`, `sessionClosed=true`, `serverClosed=true`,
`remoteCleaned=true`, and `detached=true`. The server scheduled task and
`C:\ProgramData\audio-capture.*` evidence files were removed after each run.
The browser-delivered burst durations match the capture, stop, detach and
reattach sequence; no microphone samples appear in the stop/detach/reattach
gaps or after the final stop or denial.

## Product changes exercised

### 44.1 kHz Windows Server AUDIN profile

The first live run showed Windows Server offered only PCM16 stereo 44100 Hz.
`fix/audin-windows-pcm44100` extends the bounded worker profile to consistent
PCM16 mono/stereo at 48000 or 44100 Hz:

- AUDIN ingress filters 48/44.1 kHz descriptors and applies the 10 ms minimum
  Open size at the selected rate (480 frames at 48 kHz, 441 frames at 44.1 kHz);
- `AudinSource` and `PcmCaptureSource` accept both rates; the source resamples
  each fixed 960-frame 48 kHz browser packet to 882 44.1 kHz frames with a
  bounded streaming 147/160 linear interpolation and a 40 ms rate-scaled
  prebuffer;
- `CaptureCadence` keeps exact rational deadlines for both rates
  (`48 kHz: ticks=frames*125, multiplier=6`; `44.1 kHz: ticks=frames*10000,
  multiplier=441`);
- `AudinDvcGate` retains and selects the per-format rate on Open/Format Change;
- native tests were extended for 44.1 kHz ingress, source projection,
  resampling, cadence, format bounds and DVC rate selection. `audio-tests.exe`
  passes **84 cases / 556,194 assertions**; `audin-tests.exe` passes **59 cases /
  6,953 assertions**.

### Browser Opus WebCodecs timestamp rounding

The first live Opus lifecycle attempt terminated after 13 packets
(`offered=14`, `sent=13`, `accepted=13`, `dropped=1`, `faults=1`; viewer
`MEDIA_OR_CONTROL_FAILED`). A real Edge WebCodecs probe confirmed the encoder
reports output timestamps one microsecond below the canonical input at periodic
260 ms boundaries (`260000 -> 259999` at packet 13, `520000 -> 519999` at
packet 26). `fix/microphone-opus-timestamp` accepts only a safe-integer
timestamp within +/-1 microsecond of the reserved input PTS and emits the
canonical input PTS on the RWB1 record; out-of-tolerance, fractional and
non-finite timestamps still fault and close. Unit tests accept -1/0/+1 and
reject +/-2/fractional/NaN; the Edge synthetic 30-packet test now covers both
260 ms boundaries (30/30 delivered, canonical `0..580000` us). Focused Node
unit plus Edge integration tests pass **9/9**, and the live Opus lifecycle
rerun passes all three bursts.

## Checks and remaining gates

- Native Windows/MSVC `build_audio_fix` passes: `audio-tests` 84 cases /
  556,194 assertions, `audin-tests` 59 cases / 6,953 assertions.
- Clean native `build/foundation` CTest passes **36/36** in 13.67 s and clean
  `build/bundled` CTest passes **56/56** in 30.99 s
  (`build/current-validation/native_full_ctest.out`,
  `build/current-validation/native_bundled_ctest.out`). The clean bundled
  build initially exposed a pre-existing MSVC `/analyze` C6262 stack warning in
  the unrelated RDPDR user-logon replay test; moving that test's
  `SyntheticFixture` instances to heap storage (`fix/rdpdr-test-stack-analyzer`)
  removes the warning without changing test behavior. The first local
  `pnpm check` run passed 1,423 tests with one build-integration failure because
  clean Ninja dependency records were generated under a non-UTF-8 console
  codepage; rebuilding `build/foundation`'s worker object under `chcp 65001`
  restored 26 tracked header dependencies and the focused test passes. The
  repeated full `pnpm check` passes: **1,424 passed / 303 skipped / 0 failed**
  across 1,727 tests in 982.4 s (`build/current-validation/pnpm_check.out`);
  version/readme checks, TypeScript build, lint and Prettier all pass before
  the test run.
- **AUDIO-02 is closed only for this named live Windows Server 2022 profile**
  with PCM and Opus, real host microphone capture, grant/deny, start/stop,
  detach and fresh-token reattach, and remote WinMM recording. XRDP input
  remains waiting epoch 0; other Windows/XRDP platforms, 30-minute audio
  observation, AUDIO-01 output profiles and AUDIO-03 delay/load budgets remain
  open. No broader capability or release version change is claimed.

## Evidence

- `build/audio-host-microphone.json` (non-emitting host microphone inventory)
- `build/audio-con02-pcm-lifecycle.json`
- `build/audio-con02-opus-lifecycle.json`
- `build/audio-con02-pcm-deny.json`
- `build/audio-con02-opus-deny.json`
- `build/current-validation/audio-con02-*-analysis.json`
- `build/current-validation/audio-capture-{pcm,opus}-{lifecycle,deny}.wav`
- `build/current-validation/audio_fix_build.out`
- `build/current-validation/native_full_ctest.out`
- `build/current-validation/native_bundled_ctest.out`
- `build/current-validation/pnpm_check.out`
- Server lab VMs were stopped/saved and the temporary `R:` mapping removed
  after verification; published 0.8.0 artifacts and tags remain immutable.
