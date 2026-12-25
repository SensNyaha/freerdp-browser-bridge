# Iteration 490 — Proxy routing with the pinned FreeRDP SDK

An isolated Linux container using GCC 8.3.0 and the bundled FreeRDP
3.32.1 SDK built an experimental worker with explicit unauthenticated
HTTP CONNECT and SOCKS5 routing. Four loopback tests paired two synthetic
proxies with a TLS RDP fixture. The worker opened the TCP connection to
each proxy, then closed it before writing a proxy handshake. The RDP
fixture received no connection. See `build/490-proxy-linux-trace.log`.

At pinned commit `bf217a504e54cc719880c228e82353382cd7d4fa`, both
`http_proxy_connect` and `socks_proxy_connect` in
`libfreerdp/core/proxy.c` return false when `is_ipv6_addr` is false
or WinPR's URL check fails. The first condition independently rejects
IPv4 and DNS target names. The bundled Windows WinPR build also rejects
bare proxy hostnames in `proxy_prepare`, whose false result allows the
transport to select a direct route. An SDK hostname check alone is
therefore insufficient to advertise working proxy support.

The experimental implementation was removed from the product diff.
The native adapter continues to refuse both schemes before starting a
worker. Its regression test now includes HTTP CONNECT without credentials.
CON-03 remains open. A replacement must send the proxy handshake for
supported address forms, preserve RDP target certificate checks and prove
that proxy refusal, timeout and bypass settings never trigger a direct
connection. The container evidence is independent of Astra Linux and
RED OS acceptance.
