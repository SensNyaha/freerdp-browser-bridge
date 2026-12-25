# Iteration 489 — Explicit direct RDP routing

Direct CONFIGURE sets the public FreeRDP proxy mode to
`PROXY_TYPE_IGNORE`. The pinned SDK's default mode can consult
`https_proxy` and `HTTPS_PROXY`. The Node launcher's environment
allowlist already excludes those variables. The explicit setting
also applies when the native worker is launched by another host.

The Windows linked fixture injects a loopback proxy address into
the child environment. The session reaches the intended TLS peer,
rejects its untrusted certificate and sends zero application bytes.
The proxy sees zero connections. The control with the prior binary
also passed, so this is an explicit policy and regression guard,
with no observed change in route on that Windows build.

Windows linked CTest passed 55/55. All nine connection integration
tests passed after rebuilding the worker recovery manifest. The
first integration attempt after relinking failed on the stale
manifest. See `build/489-ctest.log` and `build/489-connections-final.log`.
Explicit HTTP and SOCKS5 proxy support and live proxy acceptance
remain open under CON-03.
