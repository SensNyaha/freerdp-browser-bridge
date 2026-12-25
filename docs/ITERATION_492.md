# Iteration 492 — Live proxy frames on RED OS 7.3

VirtualBox lists the guest as `redos74`. An SSH session with the confirmed
guest key read `RED OS release MUROM (7.3) DESKTOP`, x86_64, XRDP
0.10.6.1 and xorgxrdp 0.10.5. SSH and XRDP were active. Neither `gcc`
nor `gcc-c++` was installed in this guest.

The Windows linked worker from `3ad7390` connected twice to this guest's
XRDP service using the confirmed guest certificate. A local SSH forward
carried traffic from the test proxy to the guest without changes to
VirtualBox networking or guest settings. Each run used one tunnel, returned
a 1024 × 768 JPEG frame of 12,915 bytes and passed a worker heartbeat.
The test closed the workers, proxy listeners and SSH connection after use.

| Route | Native state | Certificate | JPEG frame |
| --- | --- | --- | --- |
| HTTP CONNECT | `connected` | Verified | 1024 × 768 |
| SOCKS5 | `connected` | Verified | 1024 × 768 |

Windows worker SHA-256
`99a1de0254d6eaac64e096a995cef3386f6e3d28fc42f5134cca5f76ed095596`.
This covers a live RED OS 7.3 server and native capture through both
unauthenticated proxy routes. Browser rendering, proxy credentials and a
fresh GCC 11 build on the guest remain outside this check.
