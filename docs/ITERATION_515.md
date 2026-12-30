# Iteration 515 - Repeated live resize/cursor/scroll and resource verification (GFX-03)

Verification work on `feature/gfx-03-repeated-resize-live` (base `master`
`c7ca70d`). No product/native/wire source changed; the reference lab viewer
script gains an explicit `--resize-loop-test` mode and the retained evidence
closes GFX-03 for the named live targets. The workspace remains **0.8.0**;
published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## Change

`scripts/test-xrdp-viewer.mjs` already had a single resize/restore browser
check. The new `--resize-loop-test` mode:

- performs six resize cycles across `1280x720`, `1600x900` and `1920x1080`
  (two complete resize/restore sequences) in the headed-Chromium reference
  harness with the bundled Windows linked worker;
- interleaves canvas focus, mouse moves and wheel input (12 wheel events,
  13 moves) before/after each resize while the actual h264 media stream is
  active;
- requires every resize to advance the actual display generation, emit new
  media configuration and fresh keyframes (post-reset discontinuity), and
  render a non-blank canvas at the requested dimensions;
- samples each cycle's browser queues (`queuedFrames <= 5`,
  `queuedBytes <= 8 MiB + 8192`, `decoderQueueSize <= 1`,
  `mediaBufferedBytes <= 16384`), Node RSS and native worker resident bytes
  (`<= 256 MiB`), then verifies cursor/display reattachment and empty runtime
  cleanup on close.

No arbitrary browser input, media or credential path was added; the existing
lab target/config contract remains in charge and no credentials are logged.

## Live evidence

All three targets exited 0 with exact guest certificate confirmation, reattach
and empty-runtime cleanup. Worker/Node resident bytes are measured by the
existing Windows process-resident helper and `process.memoryUsage().rss`.

| Target | Generations / configurations | Keyframes | Queues | Max worker RSS | Max Node RSS | Evidence |
| --- | --- | --- | --- | ---: | ---: | --- |
| RED OS MUROM 7.3 XRDP (host NAT `13391`) | `2 -> 4 -> 6 -> 8 -> 10 -> 12 -> 14` / same | 5 initial, then 8, 12, 15, 18, 21, 24 | all 0 across 6 cycles | 240,660,480 B (229.5 MiB) | 125,390,848 B | `build/viewer-resize-loop-redos-514.log` |
| Astra Linux 1.7.5 XRDP (host NAT `13392`) | `1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7` / same | 4 initial, then 6, 7, 8, 10, 11, 12 | all 0 across 6 cycles | 152,231,936 B (145.2 MiB) | 125,464,576 B | `build/viewer-resize-loop-astra175-514.log` |
| Windows 10 lab target (host NAT `13389`, local `sens` session) | `2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8` / same | 4 initial, then 7, 8, 9, 10, 12, 13 | all 0 across 6 cycles | 225,284,096 B (214.8 MiB) | 125,423,616 B | `build/viewer-resize-loop-win10-514.log` |

Each run recorded 6 resize cycles, 12 wheel inputs, 13 pointer moves, 10 input
resets, non-blank canvas, cursor replay and reattachment. The existing
`--resize-test` path was also revalidated on RED OS (`generations 2 -> 4 -> 6`,
keyframes and queues 0; `build/viewer-resize-redos-514.log`) before the loop
mode was added. Focused `eslint` and Prettier checks on the modified script
pass (`ESLINT=0`, `PRETTIER=0`).

## Scope

This closes GFX-03 for the named RED OS 7.3 XRDP, Astra Linux 1.7.5 XRDP and
Windows 10 lab profiles. Wider Windows Server profiles, 30-minute soak,
performance budgets (`GFX-04`) and upstream DVC allocation limits remain open
under their separate gates. Published 0.8.0 artifacts and tags are unchanged.
