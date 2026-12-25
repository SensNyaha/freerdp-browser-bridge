# Iteration 476 — Linux runtime marker permissions regression

SYS-05 now has a direct Linux regression test for the marker permissions
that caused the fixture failure in [Iteration 475](ITERATION_475.md).
The test sets mode 0664 to exercise group write and 0602 to exercise
other write. It checks refusal, preservation of mode and size, and
successful acquisition after restoring mode 0600. Runtime behavior is
unchanged.

| Check | Result |
| --- | --- |
| Linux GCC 8.3.0, offline container, umask 0002, ownership tests | 83 assertions in 7 cases passed. See `build/476-gcc83-ownership.log`. |
| Windows MSVC foundation CTest | 36/36 passed. See `build/476-foundation.log`. |

The Linux run compiled the ownership source and its tests directly with
warnings as errors. Iteration 475 remains the full Node suite evidence.
The new test did not run on either VM. SYS-05 and the exact platform,
live RDP and hardware gates remain open.
