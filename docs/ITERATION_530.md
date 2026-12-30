# Iteration 530 - Remaining RDP settings validation, mapping and live superset (CON-06)

Verification work on `feature/con-06-settings-live-matrix` (base `master`
`63a7da6`). No product, native or wire source changed; ignored lab helpers,
logs and documentation are added. The workspace remains **0.8.0**; published
artifacts and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`)
are unchanged.

## Live supported-settings superset

A fresh Windows 10 lab session through `SessionManager` and the bundled linked
worker accepted exactly the lab certificate prompt
`sha256:7b0a5900501fcd564699c9cf1e0906cb046c2c242ba9db2798178e591d1bd0d4` with one
combined configuration exercising every supported settings family:

- `security`: explicit `protocol: "nla"`, `certificatePolicy: "prompt"`,
  `minimumTls: "1.2"`, `tlsSecurityLevel: 1`;
- `target`: explicit IPv4 preference/force (`preferIPv6: false`,
  `forceIpVersion: 4`);
- `display` and `input`: 1920 x 1080, 32-bit, `dynamicResolution: true`,
  `input.touch: true`;
- `quality`: `low-bandwidth`, `maxFps: 10`, `targetBitrateKbps: 750`,
  `maxBitrateKbps: 1000`, `wallpaper: false`, `fontSmoothing: true`
  (capability-gated appearance projection);
- `media`: PCM output with the compatibility `200` ms buffer;
- `clipboard`: bidirectional text/HTML/image with `maxItemBytes: 65536`;
- `redirection`: managed sandbox drive `F06RW`;
- `timeouts`: `connectMs`, `tcpAckMs` and manager-level `idleSessionMs`;
- `diagnostics`: `freeRdpLogLevel: "DEBUG"` with a bounded host log filter.

The session reached `connected`, produced a nonblank 1920 x 1080 JPEG frame
(33,267 bytes), reported clipboard state `ready: true`, `maximum: 65536`,
`html: true`, `image: true`, emitted 220 sanitized log entries including DEBUG
with no credential string present, and closed with an empty runtime
(`leftover: 0`). This proves all supported categories can be selected together
on a real server without becoming arbitrary FreeRDP argv.

## Validation and truthful refusal matrix

The same probe checked 24 explicit settings across schema and worker-admission
boundaries; every refusal happened before any certificate prompt:

| Setting/category | Result |
| --- | --- |
| Unknown top-level key (`argv`) / unknown nested auth key | `INVALID_SESSION_CONFIG` |
| `display.multiMonitor`, `smartSizing`, `desktopScalePercent`, `deviceScalePercent`, `orientation` | `RDP_SETTING_NOT_IMPLEMENTED` |
| `media.hardwareEncode`, `media.videoCodec`, `media.audioLatencyMs` | `RDP_SETTING_NOT_IMPLEMENTED` |
| `security.certificatePolicy: "tofu"`, `protocol: "rdp"`, `protocol: "ext"` | `RDP_SETTING_NOT_IMPLEMENTED` |
| `auth.mode: "smartcard"` | `RDP_SETTING_NOT_IMPLEMENTED` |
| `redirection.camera`, `redirection.webauthn`, `remoteApp.enabled` | `RDP_SETTING_NOT_IMPLEMENTED` |
| `redirection.smartcards`, `usb`, `staticChannels`, `dynamicChannels`, host-path drive | `INVALID_SESSION_CONFIG` |
| Unlisted serial alias without trusted policy | `INVALID_SESSION_CONFIG` |
| Reconnect with stateful clipboard selection | `RDP_SETTING_NOT_IMPLEMENTED` |

Unsupported schema fields are therefore explicitly refused with fixed codes
rather than silently ignored or forwarded; ADR-011's multimonitor/smart-sizing/
scale/orientation alternatives remain out of scope and truthfully refuse.
Unknown top-level/nested values fail schema validation before a worker can map
them to FreeRDP settings.

## Retained live and local profile evidence

- Focused unit suites at current HEAD: **51/51 passed** across config,
  performance-settings, FreeRDP diagnostic logging, certificate trust,
  reconnect, host-port policy and native-route admission
  (`build/con06-unit-suite.log`, `build/con06-config-tests.log`).
- Earlier named live profiles retained in their documents: explicit TLS
  security level/server name on Astra Linux 1.7.4/1.7.5 and RED OS 7.3
  (Iterations 496/498), timeouts/idle-session retirement (500), per-session
  bounded diagnostic logging (502), live auth failure/restricted-admin and
  Windows NLA checks (512/513), live proxy routes (514), SSH jump (516),
  GFX resize/queue/profile matrix (515/522), clipboard matrix (526), managed
  drives (529), and printer/device policy acceptance (525/527/528).
- Native/linked config/protocol tests cover bounded settings encoding,
  capability gates, schema/revision compatibility, omitted-value defaults and
  public FreeRDP setting mapping; no unknown field becomes an arbitrary argv
  option.

CON-06 is closed for the exposed settings, truthful refusal/validation matrix
and named live Windows/XDRP categories above. Wider Windows Server SKUs,
independent server visual-effect interpretation and backend-specific audio/
device behavior remain under the separate server/device/platform gates.
