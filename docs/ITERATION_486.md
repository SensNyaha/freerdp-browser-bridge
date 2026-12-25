# Iteration 486 — Exact quota through the linked RDPDR channel

The pinned FreeRDP client channel test now fills its managed file to the
128 KiB limit through RDPDR. The next one-byte append returns
`STATUS_DISK_FULL` with a zero write count. The ledger stays at the exact
limit with no outstanding reservation. A read spanning the end returns
only the original last byte. A subsequent in-place overwrite succeeds
and reads back correctly without increasing usage.

All three linked Windows RDPDR CTest targets passed, including the drive,
port and printer groups. See `build/486-linked-ctest.log`. The peer is a test
fixture and the refusal comes from the file quota. FILE-01 and FILE-02
retain their remaining platform and live acceptance cases.
