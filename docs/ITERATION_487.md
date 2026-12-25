# Iteration 487 — Shared file quota refund through RDPDR

The pinned FreeRDP client-channel fixture now checks two open files on
one managed share. The first file fills the session quota. Growing the
empty second file by one byte returns STATUS_DISK_FULL with zero bytes
written. A read confirms the second file is still empty, with the quota
ledger unchanged and no outstanding reservation.

An RDPDR end-of-file operation truncates the first file by one byte.
The same write to the second file then succeeds. Reads verify each file's
new EOF and the second file's content. The final ledger is back at the
exact limit with no outstanding reservation.

All three Windows linked RDPDR CTest groups passed. See
`build/487-linked-ctest.log`. The peer is a test fixture. This run covers
shared session accounting through the actual client channel. Linux,
live RDP and physical disk checks remain separate acceptance cases.
