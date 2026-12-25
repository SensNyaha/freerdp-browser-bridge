# Iteration 488 — Refuse unsupported routes before worker startup

The native session adapter moves the existing Gateway and proxy refusal
ahead of child startup and session resource initialization. Explicit
disabled Gateway and null proxy keep the same fixed refusal as before.
The direct route still starts and connects through the same adapter.

The adapter test covers shared and separate Gateway credentials, HTTP
proxy with credentials, SOCKS5 and the explicit inactive forms. It observes
zero start or connect calls on refusal and a content-free error. The workspace
build and all 13 tests in the targeted adapter and HTTP API run passed.
The full workspace check was started.

This covers the current unsupported route behavior in CON-01 and CON-03.
Actual Gateway/proxy connection, scheme and authentication support, private
credential transport and live acceptance remain open.
