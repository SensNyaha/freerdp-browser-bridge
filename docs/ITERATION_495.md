# Iteration 495 - Live browser viewer through authenticated proxies

Unreleased work on `feature/host-port-service`. The workspace remains at
**0.7.0**. This iteration records live browser acceptance for the explicit
proxy implementation from [Iteration 494](ITERATION_494.md) on the available
Astra Linux 1.7.4 and RED OS MUROM 7.3 lab VMs. No product code changed.

## Setup

- Linked Windows `rdp-worker.exe` built from source state `2e9c080`
  (`gitCommit: uncommitted` export, FreeRDP 3.32.1, capabilities
  `rdpProxy`, `rdpProxyIpv6`, `rdpProxyAuth`, `connectCore`), SHA-256
  `bdac4efd791bc17b4ae481c236f2ac0341458ddef5d3a7d54f2824adee0e0867`.
  Node SDK and HTTP API were built at the same source state.
- Headed-browser path was exercised with installed Microsoft Edge 159.0.4402.72
  launched headless through `playwright-core` against the reference harness
  (`apps/reference-harness`).
- Each VM session used the real `POST /v1/sessions`, attach token and viewer
  harness, an authenticated loopback HTTP CONNECT or SOCKS5 fixture proxy, and
  a local SSH forward from that fixture to guest port 3389. The guest XRDP
  service stayed unchanged. Proxy credentials were random per run, passed only
  through the normal private path, and are not recorded here. A later rerun of
  the lab helper removed an unintended trailing newline before private IPC;
  guest XRDP sesman logs confirmed successful authentication on both VMs, and
  the results table reflects the refreshed run.
- The worker verified the exact guest XRDP SHA-256 certificate through the
  prompt flow before sending authentication. Astra Linux 1.7.4 pin
  `sha256:d6168dfdfd3b7f358bd07250101ac7112725f071ea7297c23f2e7ceda0869877`;
  RED OS 7.3 pin
  `sha256:c42cb8b81ab8e14f92b55d89d25492f6f1cb3ff3bcc36283f9571fa38a6f5d95`.

## Results

| Guest | Route | Browser codec | Canvas | Contrast | Frames | Tunnels | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Astra Linux 1.7.4 | HTTP CONNECT + Basic auth | JPEG | 1024 x 768 | 255 | 3 | 1 | `build/495-astra-browser.log` |
| Astra Linux 1.7.4 | SOCKS5 + user/password | H.264 | 1024 x 768 | 255 | 2 | 1 | `build/495-astra-browser.log` |
| RED OS MUROM 7.3 | HTTP CONNECT + Basic auth | JPEG | 1024 x 768 | 255 | 4 | 1 | `build/495-redos-browser.log` |
| RED OS MUROM 7.3 | SOCKS5 + user/password | H.264 | 1024 x 768 | 255 | 4 | 1 | `build/495-redos-browser.log` |

For every row the headless Edge canvas contained non-blank desktop pixels,
the negotiated codec matched the requested one, the fixture observed exactly
one proxy tunnel, the worker reported the exact guest certificate, both
viewer attachment and session deletion succeeded, and the runtime directory
was empty after joined cleanup. Each failed browser or session assertion would
have returned a non-zero exit status; both VM runs exited 0.

This covers the browser viewer, live authenticated proxy success and strict
RDP endpoint certificate verification on both lab VMs. Independently deployed
proxy products, proxy authentication refusal and timeout over the live route
(covered by linked loopback tests), browser rendering on Windows RDP, and
exact Astra 1.7.5 / native RED OS GCC 11 profiles remain open under CON-03 and
the platform matrix.
