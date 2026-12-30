# ADR-013: Policy-gated Node-managed SSH jump transport

Status: Accepted (additive unreleased transport, Iteration 516).

## Decision

An explicit session `ssh` route may be delivered through one host-policy
allowlisted OpenSSH jump host. Node owns the SSH connection/tunnel; FreeRDP
still runs in the single existing per-session native worker. The route is
consumed in Node before CONFIGURE, preserving worker IPC schemas, argv
restrictions and strict RDP certificate validation against the original target
identity.

## Rationale

Remmina-style SSH jump access is useful for bastion/jump-host networks while
preserving the bridge's security boundaries: no credentials/keys in argv or
environment, no arbitrary FreeRDP arguments, no persistent profiles (ADR-005),
strict SSH host-key verification without TOFU, and explicit host policy rather
than untrusted session JSON paths.

## Consequences

- Deployment policy owns allowed jump routes, private key path and strict
  `known_hosts` path; session JSON owns only bounded non-secret jump address
  fields.
- One jump host and public-key authentication only in this slice; proxy/gateway
  chaining, target IP-selection preferences, multi-hop chains and host
  printer/port bindings are refused.
- Worker lifecycle joins tunnel cleanup; `SessionManager` reconnect opens a fresh
  tunnel for a replacement worker.
- The Node endpoint admits only an exact HTTP CONNECT request authenticated by
  a per-session 256-bit credential delivered through private worker IPC; the
  worker uses its existing HTTP CONNECT proxy capability, so no new wire layout
  is introduced. Foreign/unauthenticated clients cannot spawn OpenSSH or reach
  the target. Restricted-admin auth is mutually exclusive with SSH jump.
- Wire/IPC contracts and published 0.8.0 artifacts remain unchanged.
