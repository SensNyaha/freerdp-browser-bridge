# Iteration 463 — host serial/parallel policy and wire groundwork

Work remains on `feature/browser-spool-printer` (the shared Stage 8 branch).
Product manifests stay **0.7.0**; no serial or parallel device is opened,
registered or advertised by this block.

## Implementation

- Session JSON now selects serial/parallel ports by deployment alias only.
  The former request-side `path` field is gone; `driver` and `permissive`
  remain optional and must match the trusted binding when supplied.
- `SessionManager` accepts trusted `hostSerial` and `hostParallel`
  allowlists (`{ name, path, driver?, permissive? }` and `{ name, path }`),
  resolves immutable policy snapshots and binds the selection to the worker
  through the new `bindHostPorts` seam before startup.
- The private CONFIGURE wire gains schema 16: bounded serial/parallel
  descriptor lists (16 entries each, 64-byte names, 1024-byte paths,
  validated driver names, case-insensitive duplicate refusal) after the
  existing schema-15 drive section. Schema 16 permits zero drives so a
  ports-only session stays expressible.
- HELLO extension bit 131072 (`hostPorts`) is defined and validated. It
  requires the managed-channel (2048), file-service (1024) and
  private-service (8192) bits; no current worker sets it yet, so Node
  refuses port selection with `RDP_SETTING_NOT_IMPLEMENTED` on every
  shipped binary.
- Native CONFIGURE decoding accepts schema 16 with the same bounds and
  refusals, including empty-name/empty-path rejection and driver
  validation. `DeviceTypes` gains serial/parallel roles;
  `restrict_capabilities` admits exactly one bounded port capability set
  (type 3, version 1) and unions its CREATE/CLOSE/READ/WRITE/
  DEVICE-CONTROL io mask; `static_devices_only` now recognizes bounded
  `RDPDR_SERIAL`/`RDPDR_PARALLEL` descriptors for the later device
  service.

No RDPDR serial/parallel device is created and no OS port is opened: the
pinned FreeRDP 3.32.1 SDK does not compile `CHANNEL_SERIAL_CLIENT` or
`CHANNEL_PARALLEL_CLIENT`, so the bridge must supply its own device
service before any activation. That device service, OS backend and
loopback integration remain the next block.

## Verification

- Full Windows `pnpm build`: passes.
- `pnpm lint` and `pnpm format:check`: pass.
- Focused `tests/unit/host-ports.test.mjs`: **6/6 passed**; the unchanged
  host-printer suite passes alongside it.
- Native MSVC foundation CTest (including the new `ipc-tests` host-port
  cases and the `safe-root-tests` port capability case): **32/32 passed**.

## Open gates

- DEVICE-02 remains fully open: no device service, OS port IO,
  loopback/real-port integration, unplug/replug or permissions policy has
  been implemented or accepted.
- The `hostPorts` capability bit is deliberately unset in every worker;
  activating it requires the bridge-owned serial/parallel DEVICE service
  and its own acceptance evidence.
