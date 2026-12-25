# Iteration 478 — Native serial and parallel activity

DEVICE-04 now has a native source for a bounded activity summary. Each
guarded RDPDR port counts successful logical opens, first successful use
per open, retirement on uncertain IO and logical closes. A successful
serial control or positive byte transfer counts as use. Idle polls,
rejected requests and repeated use of the same open handle add no use count.
Server reannouncement, explicit CLOSE and shutdown retire an open handle
once. Logical close does not certify restoration of physical device settings.

The serialized registration owner can read totals by class after the SDK
releases the registered devices. Counters saturate and contain no aliases,
FileIds, paths, byte counts or payloads. The result stays inside the native
registration. Delivery to the host callback, explicit cancellation evidence,
other device classes and physical RDP acceptance remain open.

| Check | Result | Local log under build |
| --- | --- | --- |
| Windows MSVC foundation CTest | 36/36 | 478-spool462-ctest.log |
| Windows MSVC linked CTest, including mixed-class RDPDR with simulated peer | 55/55 | 478-spool-linked462-ctest.log |
| Linux GCC 8.3.0, standalone RDPDR wire unit tests | 395 assertions in 5 cases | 478-gcc83-port-audit.log |
| Iteration 477 full Node and HTTP policy audit regression | 1396 passed, 236 skipped, 0 failed | 477-check.log |

The Node run includes both policy audit tests from Iteration 477. The new
changes are native only. The GCC run covers the wire and fake backend.
No physical device or live RDP desktop was exercised in this iteration.
