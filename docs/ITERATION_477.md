# Iteration 477 — Serial and parallel port policy audit

The trusted host can configure `SessionManagerOptions.hostPortAudit`
or pass the same callback as `sessions.hostPortAudit` to the HTTP
adapter. For schema-valid port selections the callback receives a frozen
record containing the event type, device class and policy outcome.
An allow records the policy decision before worker creation. A deny
identifies the first rejected class. Malformed input continues to receive
the ordinary validation error. Host sink failures leave the session
result intact. The host owns audit delivery and retention.

The records contain no path, alias, principal, session identifier,
credential or payload. The HTTP regression verifies that neither the
audit event nor the trusted device path appears in responses or request
logs. The unit test covers mixed selections, unlisted and duplicate
aliases, synchronous and asynchronous sink failure and malformed input.

| Check | Result |
| --- | --- |
| Workspace TypeScript build | Passed |
| Host-port unit tests | 10/10 passed |
| Windows linked worker, host-port unit and lifecycle checks | 12 passed, 1 Linux skip |
| HTTP session API suite | 12/12 passed |

DEVICE-04 still requires device lifecycle events for attach, use, cancel
and detach, other sensitive device classes and live verification.
