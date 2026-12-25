# Iteration 493 — IPv6 proxy endpoints and targets

HTTP CONNECT and SOCKS5 accept IPv6 literals for both the proxy endpoint
and the RDP target. HTTP CONNECT formats the target as `[address]:port`,
while SOCKS5 uses its 16-byte address field. CONFIGURE still carries the
unbracketed literal. The Node SDK requires the IPv6 proxy capability before
sending such a route. Both protocol encoders refuse scoped and bracketed
addresses in CONFIGURE.

Windows passed 55/55 linked CTest and 21/21 focused Node tests. The linked
Linux worker compiled with GCC 8.3.0 and passed 10/10 proxy integration
tests. For the IPv6 cases, both the proxy listener and RDP TLS fixture
bound to `::1`. Tests verified the route encoding, that the fixture
received exactly one tunneled connection, and that strict certificate
verification blocked RDP application data. See `build/493-win-ctest.log`,
`build/493-win-node-final.log` and `build/493-linux-proxy-final.log`.

This extends local coverage for CON-03. Live IPv6 desktop and proxy
authentication are still pending.
