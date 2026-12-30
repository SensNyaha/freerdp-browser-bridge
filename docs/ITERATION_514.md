# Iteration 514 - Independent Squid/Dante live proxy verification and disabled file clipboard

Verification work on `feature/live-verification-514` (base `master` `b6a42a8`).
No product, native or wire source changed in this iteration; only ignored local
lab helpers, evidence logs and documentation are added. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## CON-03 independent proxy products

Previously CON-03 had live worker/browser evidence through loopback test
fixtures, while independently deployed proxy products remained open. This
iteration installed and configured two real proxy products in the RED OS MUROM
7.3 lab guest (`dc1`, XRDP certificate
`sha256:c42cb8b81ab8e14f92b55d89d25492f6f1cb3ff3bcc36283f9571fa38a6f5d95`):

- **Squid 6.14** (`squid-6.14-3.el7.x86_64`) HTTP CONNECT proxy on
  `3128`, requiring HTTP Basic proxy authentication through the packaged
  `basic_ncsa_auth` helper.
- **Dante 1.4.4** (`dante-server-1.4.4-1.el7.x86_64`) SOCKS5 server on
  `1080`, requiring username/password authentication against the system
  password file.

Both target XRDP was directly reachable from the same guest (`10.0.2.15:3389`),
so proxy authentication refusal and timeout failures cannot be explained by an
unreachable target or a fallback direct route. Temporary VirtualBox NAT rules
exposed the same guest proxy ports to the Windows host for the bundled Windows
worker; those rules, proxy configuration files and proxy secret files were
removed after the checks.

### Verification matrix

The Linux-linked GCC 8.3.0 worker (staged with the final Node bridge including
`worker-environment.js`, Node 24) ran inside the RED OS guest and connected
through loopback proxies to local XRDP. The bundled Windows worker ran on the
host and connected through temporary NAT forwards to the guest proxies. Each
accepted session required exact peer fingerprint confirmation, captured a
1024 x 768 JPEG frame and completed a heartbeat; each failed session reported
no prompt/frame. Every child environment was sanitized, every spawn argv
contained only the worker executable and `--ipc-seqpacket-fd=...`, all secret
variants (including Basic authorization encodings) were absent from logs,
environment, argv, outcome and states, and runtime directories were empty.

| Worker | Scenario | Result | Evidence |
| --- | --- | --- | --- |
| Linux-linked | Squid HTTP CONNECT, valid auth | connected, peer verified, 12,915-byte JPEG | `build/redos-proxy-http-auth.log` |
| Linux-linked | Squid HTTP CONNECT, wrong auth | failed `RDP_CONNECT_FAILED` (131084), 0 prompts/frames | `build/redos-proxy-http-wrong-auth.log` |
| Linux-linked | Squid HTTP CONNECT, timeout (`connectMs: 1500`) | failed `RDP_CONNECT_TIMEOUT` (131083), 0 prompts/frames | `build/redos-proxy-http-timeout.log` |
| Linux-linked | Dante SOCKS5, valid auth | connected, peer verified, 12,915-byte JPEG | `build/redos-proxy-socks-auth.log` |
| Linux-linked | Dante SOCKS5, wrong auth | failed `RDP_CONNECT_FAILED` (131084), 0 prompts/frames | `build/redos-proxy-socks-wrong-auth.log` |
| Linux-linked | Dante SOCKS5, timeout (`connectMs: 1500`) | failed `RDP_CONNECT_TIMEOUT` (131083), 0 prompts/frames | `build/redos-proxy-socks-timeout.log` |
| Windows bundled | Squid HTTP CONNECT, valid auth | connected, peer verified, 12,915-byte JPEG | `build/win10-proxy-http-auth.log` |
| Windows bundled | Squid HTTP CONNECT, wrong auth | failed `RDP_CONNECT_FAILED` (131084), 0 prompts/frames | `build/win10-proxy-http-wrong-auth.log` |
| Windows bundled | Dante SOCKS5, valid auth | connected, peer verified, 12,915-byte JPEG | `build/win10-proxy-socks-auth.log` |
| Windows bundled | Dante SOCKS5, wrong auth | failed `RDP_CONNECT_FAILED` (131084), 0 prompts/frames | `build/win10-proxy-socks-wrong-auth.log` |

Child environment keys were exactly `HOME`, `OPENSSL_MODULES`, `PATH` on the
Linux-linked worker and `OPENSSL_MODULES`, `PATH`, `SystemRoot`, `WINDIR`,
`WINPR_NATIVE_SSPI` on the Windows worker. Timeout scenarios used a temporary
input drop on the real proxy listener port for the bounded connect window;
rules were removed after each scenario. A ten-log post-run secret scan found no
lab or proxy credential values.

Linked proxy/fake-endpoint regression also passes: `node --test
tests/integration/proxy-wire.test.mjs` against `build/bundled` reports **14
passed / 0 failed / 0 skipped** (`build/proxy-wire-linked-514.log`).

This closes CON-03 for the implemented explicit HTTP CONNECT and SOCKS5 routes
with the named Squid 6.14 and Dante 1.4.4 products on RED OS 7.3 plus the
previously recorded Astra Linux 1.7.4/1.7.5 and RED OS XRDP/browser fixtures.
Other third-party proxy products, versions, authentication schemes and platform
combinations remain unadvertised and outside the named claim.

## CLIPFILE-01 explicit file clipboard deferral

The existing explicit deferral behavior was revalidated: public HTTP
capabilities expose `clipboardFiles: false`, selecting `clipboard.files: true`
in any direction throws `RDP_SETTING_NOT_IMPLEMENTED` before native process
start, and no file-format clipboard command or host-path/file-content exposure
exists in the clipboard protocol. The focused unit/integration run reports
**17 passed / 0 failed / 5 unrelated skips** across 22 tests
(`build/clipfile-focus-514.log`), including the deferred file clipboard native
adapter refusal and public capability assertions. File clipboard itself remains
unimplemented; enabling it requires a separate implementation and acceptance
update.

## Remaining scope

- Live RDP Gateway (CON-02) remains blocked on a real supported Gateway lab.
- Windows Server/domain OS profiles and wider application/device matrices remain
  open.
- Remaining CON-06 settings, CON-07 RemoteApp/custom channel policy, audio,
  printer, physical device, soak/performance and release-provenance gates remain
  open as recorded in `docs/V1_ACCEPTANCE_MATRIX.md`.
- Published 0.8.0 artifacts, tags and release identities remain immutable.
