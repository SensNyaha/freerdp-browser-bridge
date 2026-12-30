# Iteration 532 - Single reservation for WorkerProcess.connect

Pre-release audit fix on `fix/worker-connect-race` (base `master` `43cf954`).
No native, wire or published-artifact change; the workspace remains **0.8.0**
and the immutable `v0.8.0` tag (`4448823340a0a20d68781d71bc1753ee34f113d0`) is
unchanged.

## Fix

`WorkerProcess.connect()` checked `connectionRequested` before validation but
only set it after awaiting `CONFIGURE` and `SECRET` acknowledgement. Two
concurrent calls therefore both passed the gate and both emitted `CONFIGURE`;
the native worker refuses the second `CONFIGURE` as a protocol violation.

- Added a separate synchronous `connectionAttempted` reservation set
  immediately before the first `await` (SSH tunnel startup, `CONFIGURE` request
  or `SECRET` request), after all synchronous validation that precedes it.
- A second or later `connect()` call fails with `WorkerError` code
  `INVALID_STATE` before sending any IPC record, including while the first call
  is still waiting for `CONFIGURE_ACK`.
- Inventory and printer-cache preparation also refuse while a connection
  attempt is reserved, preserving the one-purpose worker invariant.
- Synchronous configuration/policy and capability validation failures before
  reservation (for example unsupported appearance/IP settings) still do not
  consume the attempt, so a rejected invalid first call cannot strand an
  otherwise valid worker.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| Focused `tests/integration/worker.test.mjs` (Node 24; real native worker plus synthetic private-IPC race fixture) | **14 passed / 0 failed** | `build/race-worker-test.log` |
| Concurrent connect test assertion | Second call rejects `INVALID_STATE` while first is awaiting delayed `CONFIGURE_ACK`; fixture observes exactly one `CONFIGURE` and one `SECRET`; post-success retry also rejects `INVALID_STATE` | `build/race-worker-test.log` |

The regression uses a synthetic private-IPC fixture and does not claim RDP or
native connection-core execution; the native protocol violation motivating the
gate is covered by the existing native connection suites.
