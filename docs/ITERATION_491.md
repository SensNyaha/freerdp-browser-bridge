# Iteration 491 — Explicit HTTP CONNECT and SOCKS5

The linked worker now uses the pinned FreeRDP public transport callback to
open an explicit HTTP CONNECT or SOCKS5 tunnel over the SDK TCP layer. The
bridge negotiates the tunnel with a bounded request, response and connect
deadline, then passes that layer to FreeRDP for RDP, TLS and NLA. It refuses
route changes and keeps certificate checks bound to the configured target.
The SDK's environment-based proxy selection is disabled on every route.

Windows linked tests passed 19/19, including eight native loopback proxy
cases. Both schemes conveyed an IPv4 address and a DNS name, delivered RDP
negotiation to a TLS fixture with a rejected certificate, and failed closed
on proxy refusal and timeout. The tests set inherited proxy and bypass
variables to verify explicit route selection. Linked Windows CTest passed
55/55. See `build/491-win-final-node.log` and `build/491-win-ctest.log`.

The linked Linux worker built with GCC 8.3.0 and passed all eight native
loopback tests in an isolated container. The first attempt at the expanded
run hit an unavailable Docker engine. After starting Docker Desktop, the
same command completed. See `build/491-proxy-linux-final.log`.

On VirtualBox Astra Linux 1.7.4, XRDP 0.9.21.1 and xorgxrdp 0.9.19 were
installed from the guest's matching DVD. XRDP could not read its TLS key
until the service account was added to the existing `ssl-cert` group.
Both HTTP CONNECT and SOCKS5 subsequently reached the native `connected`
state through one loopback tunnel each, with the exact guest certificate
verified before authentication. This smoke test did not observe viewer
frames. CON-03 remains open for proxy credentials and desktop acceptance.

The `redos74` guest console remained at `Booting the kernel` on two
observations. Its guest SSH port did not return a host key through the
existing loopback forwarding rule. The VM tests do not qualify Astra
Linux 1.7.5 or RED OS 7.3. `vm_ipa` was not needed for this test.

Full `pnpm check` passed with 1401 passes, 247 skips and zero failures.
See `build/491-check.log`. The platform-specific native proxy tests in
the default suite were exercised separately by the linked runs above.
