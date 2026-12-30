# Iteration 539 - Remaining V1 gate assessment and local SYS-02 soak

Verification work on `test/sys-02-remaining-blockers` (base `master`
`d42385f`). No product, native, wire or test source changed; ignored local
probe scripts, logs and documentation are added. The workspace remains
**0.8.0**; the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) and published artifacts are
unchanged. The master full-workspace check from Iteration 537 remains
applicable: **1,421 passed / 303 skipped / 0 failed / 0 cancelled** across
1,724 tests (`build/iteration-537-pnpm-check.log`).

## SYS-02 local component soak

`build/current-validation/sys02-local-soak.mjs` exercises the current
`SessionManager` with 30 idle sessions and four simultaneous active media
sessions using `FakeSessionWorker` only (synthetic local manager capacity
evidence; not live RDP). Limits were `maxSessions=34` and
`maxPerPrincipal=4`. The four active media workers each emitted PCM audio
state/config/packet events at 20 ms cadence and accepted capture requests
about every 100 ms through a media lease.

Results (`build/sys02-local-soak.json` / `.log`):

| Check | Result |
| --- | --- |
| Idle + active admission | 30 idle + 4 active = 34 sessions connected |
| Per-principal limit | Fifth session under a four-session principal refused with `SESSION_LIMIT` |
| Global limit | 35th session refused with `SESSION_LIMIT`; refused creates allocated no worker (`factoryCalls=34`) |
| Startup failure | One slot closed, then a hanging worker timed out with `WORKER_START_TIMEOUT`; active count returned to 33 and all siblings stayed connected |
| Sibling survival | Capacity refilled to 34; all 34 sessions stayed connected through the 15.06 s soak |
| Active media | Per session: 738-739 audio packets and 152 capture calls; all four active |
| Cleanup | `workersSpawned=36`, `workersClosed=36`, `lingeringAudioListeners=0`, final statistics active/retained/tokens/attachments/rateKeys all 0, 0 state entries |

### Live SYS-02 blocker

Both XRDP guests report `MaxSessions=50`, but Astra explicitly configures
`AllowMultipleConnectionsPerSession=false` and RED OS uses the default
false-equivalent behavior. A second connection for the same user reconnects or
replaces the existing XRDP session rather than producing an independent
session; previous lab work also recorded that enabling multiple connections to
one Xorg session crashed xorgxrdp (Iteration 499). The guests have 3 vCPU /
4,007,280 kB RAM (Astra) and 4 vCPU / 4,957,980 kB RAM (RED OS), and no
30-distinct-account/30-Xorg-session fixture is provisioned. Therefore the
required **live** 30-idle + 4-active-media soak, live startup-failure/sibling
retention and live cleanup remain open; the local synthetic manager result is
component evidence only.

## SYS-01 blocker

Iteration 535 records 0/5/10% loopback packet loss with active desktop, PCM
audio and 16 MiB redirected-drive transfer, and Iteration 538 adds active
pointer input and control pings at 0% loss. The remaining SYS-01 requirements
are not covered:

- controlled RTT/jitter has no implementation here; both tested guests report
  no `tc` binary (`NO_TC`), so kernel netem is unavailable without installing
  or changing guest tooling;
- stale-frame drop accounting and recovery after impairment clears in the same
  active session are not measured;
- reconnect/error behavior under the combined loss+RTT+jitter profile and
  active input/large transfer remains open.

SYS-01 remains unchecked.

## GFX-04 blocker

`PERFORMANCE.md` requires framebuffer-change-to-media-packet p95 <= 40 ms,
browser decode/render p95 <= 30 ms, cursor transport <= 35 ms and media queue
delay <= 150 ms with static-text and scrolling/video scenes. Existing native
and live evidence records encode/capture and audio aggregates, but there is no
controlled static-text/scrolling/video scene harness or live browser
decode/render/cursor transport measurement covering those four independent
stages; framebuffer dirty-to-send age is not instrumented. The previously
recorded independent aggregate numbers are not substituted for the missing
stage metrics. GFX-04 remains unchecked.

## SYS-06 and SYS-07 blockers

- **SYS-06:** Full Windows check, native foundation/linked suites, GCC 8.3
  linked CTest (56/57 on Astra; compiler-policy-test skipped), exact RED OS
  GCC 11.4.1 linked CTest 57/57, public standalone/package consumers and named
  Windows/XDRP profiles remain recorded. The complete final matrix still needs
  the enabled physical device profiles (DEVICE-01/02/03 and PRINT-06 hardware),
  live CON-02 Gateway, wider Windows Server/application profiles and related
  open gates. Unavailable physical/server profiles are not inferred from
  foundation or Linux-container checks. SYS-06 remains unchecked.
- **SYS-07:** v1.0.0 provenance cannot be bound while no v1.0.0 candidate is
  declared and the workspace is explicitly kept at immutable 0.8.0 with
  remaining V1 gates open. Existing 0.8.0 source/worker/SBOM/consumer/upgrade
  evidence remains recorded in [RELEASE_0_8_0.md](RELEASE_0_8_0.md); no new
  tag, version bump or published artifact is created. SYS-07 remains
  unchecked.

## Scope

This iteration closes no remaining checkbox. It adds honest local component
evidence for SYS-02 and records the exact blockers for SYS-01, GFX-04, SYS-02,
SYS-06 and SYS-07 without reducing any requirement.
