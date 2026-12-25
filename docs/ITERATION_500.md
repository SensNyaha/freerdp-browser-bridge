# Iteration 500 - Host idle-session timeout

Unreleased work on `feature/idle-session-timeout`. The workspace remains at
**0.7.0**. The optional `timeouts.idleSessionMs` configuration is now a
deterministic manager lifecycle timeout for an abandoned connected session. It
is consumed before worker startup; no native worker CONFIGURE or FreeRDP
setting is added.

## Runtime contract

- `timeouts.idleSessionMs` accepts integer milliseconds 1000..86400000 or
  `null`. Omission and `null` disable the timeout. The public schema already
  reserved the field; config tests now pin the bounds and types.
- `SessionManager` strips the field before invoking the worker. Direct
  `WorkerProcess.connect` still refuses it with `RDP_SETTING_NOT_IMPLEMENTED`
  rather than silently ignoring a recognized unsupported setting (covered in the
  linked worker connection API loop).
- A session is idle only when it is `connected` and has zero active
  `control`/`media` attachments. Entering `connected` with no attachment starts
  one unref'd timer for the configured interval. Connecting, awaiting-user,
  reconnecting, closing, failed and closed states do not run it.
- Any successful channel attach cancels the pending timer. Releasing one of
  multiple channels starts none; releasing the last channel while connected
  starts a fresh full interval. A replacement worker from reconnect starts a
  fresh interval after it reaches `connected` if nothing is attached.
- Expiry transitions `closing -> closed` through the ordinary bounded cleanup
  and joined worker termination. It emits no `session.error` and retains no
  secret or remote content. Explicit close, failure and shutdown cancel pending
  timers, preventing a timer from closing a retained snapshot or a second
  worker.
- This is host-side attachment inactivity, not a measurement of remote keyboard
  or application activity and not a server-side RDP idle policy. Per-session
  FreeRDP logging and remaining CON-06 settings stay open.

## Verification

| Check | Result | Local log |
| --- | --- | --- |
| Full workspace `pnpm check` (final clean rerun) | 1388 passed / 292 skipped / 0 failed / 0 cancelled, 1680 total (build/lint/format included) | 500-check-final.log |
| Focused idle/config/session-manager unit suites | 29/29 passed | local node test output |
| Linked Windows worker + certificate/native/reconnect/idle suites (sequential) | 37/37 passed | 500-node-targeted.log |
| Live Astra Linux 1.7.4 XRDP | Connected-no-attachment close 2017 ms; attached session stayed connected through 2500 ms and captured 12915-byte JPEG, detached and closed in 2039 ms with second JPEG 42612 bytes; worker PID retired, no error events, empty runtime | 500-astra174-idle.log |
| Live Astra Linux 1.7.5 XRDP | Connected-no-attachment close 2026 ms; attached held 2500 ms with JPEGs 12915/42588 bytes, detached and closed in 2018 ms; worker PID retired, no error events, empty runtime | 500-astra175-idle.log |
| Live RED OS MUROM 7.3 XRDP | Connected-no-attachment close 2029 ms; attached held 2500 ms with JPEGs 12917/12915 bytes, detached and closed in 2027 ms; worker PID retired, no error events, empty runtime | 500-redos-idle.log |

Live checks used the Windows linked worker and current Node SDK through local
SSH forwards to the already configured lab XRDP guests. Each guest certificate
was matched against the pinned exact fingerprint; sessions used the existing
private lab credentials, and evidence logs contain only fixed scalar fields.
Each phase verified the captured worker PID exited and the private runtime
directory was empty after shutdown.

The transiently slower initial Astra 1.7.4 attempt did not close within the
first six-second assertion and is not counted; the clean repeat above passed
both phases. Two earlier full-check attempts were invalidated by host/VM
operations during the run: the first was interrupted by laptop sleep and hit
unrelated `resource-deadline` event-loop-stall cancellations (isolated file
4/4 passed in `500-resource-deadline.log`); the second hit two Edge timeouts
while the running VMs were being saved for headless conversion (both affected
files passed 4/4 in `500-edge-isolated.log`). The final rerun with no host
operations passed 1388 / 292 skips / 1680 total with zero failures or
cancellations. No dependency, native source, protocol schema, Release setting or
product version changed.

## Remaining gaps

- Idle semantics intentionally cover no attached viewer/control lease rather
  than remote input inactivity; measuring or enforcing application input
  inactivity remains separate.
- FreeRDP per-session log level/filter with secret redaction, RemoteApp/RAIL,
  custom channel allowlists, Gateway and the broader Windows/server profiles
  remain open under CON-06/CON-07/SYS-06.
- Physical/device, packaging/consumer and exact native platform gates remain
  unchanged and open.
