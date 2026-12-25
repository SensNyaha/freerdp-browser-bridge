# Iteration 494 — Proxy username and password

HTTP CONNECT supports Basic authentication. SOCKS5 supports
username/password and refuses a downgrade to anonymous access when a
credential pair is configured. The Node SDK requires `rdpProxyAuth`
before sending schema 18. It sends the proxy pair and the RDP password
in private SECRET, then clears its byte buffers. The worker clears its
credential buffers after the connection attempt and on teardown. The
proxy credentials cross the proxy TCP leg without bridge encryption.
The RDP TLS certificate decision still applies to the RDP endpoint.

Windows linked CTest passed 55/55 and the focused Node tests passed 38/38.
The Linux linked worker built with GCC 8.3.0 and passed 14/14 proxy tests.
The loopback fixtures verified successful and rejected credentials, no
direct fallback, and independent RDP TLS certificate enforcement. See
`build/494-win-ctest.log`, `build/494-win-node-final.log` and
`build/494-linux-proxy.log`.

On the live RED OS 7.3 / XRDP 0.10.6.1 guest, a Windows linked worker
reached `connected` through each local authenticated proxy fixture over
the existing verified SSH path. Each session used one tunnel, matched the
XRDP certificate, received a 1024 × 768 JPEG and answered a heartbeat.
The session and temporary listeners were closed. No guest settings were
changed. Browser rendering through these routes and interoperability
with independently deployed proxies were outside this run.

A full workspace `pnpm check` on the source state at `2e9c080` passed with
1366 passed, 289 skipped and 0 failed across 1655 tests. See
`build/head-check.log`.
