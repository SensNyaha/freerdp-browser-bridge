# Iteration 481 — Report missing host-port activity

After bounded session cleanup the audit sink receives one
`host-port.activity-unavailable` event for each selected class whose
final summary was missing or invalid. A valid zero summary remains an
ordinary activity record. A late summary cannot revise the finalized
audit. The event contains only its type and the device class and does
not imply that the device has detached or that worker retirement succeeded.

The TypeScript workspace build passed. The SDK, framed-worker and HTTP
targeted run passed 28 tests. It covers a zero summary during graceful
close, a simulated crash, invalid counters, a cleanup timeout and a late
report. See `build/481-focused.log`. This change touches host SDK code and
does not alter the private wire or native runtime.

The full workspace check was started with the existing foundation
worker. DEVICE-04 still requires live device and remaining class coverage.
