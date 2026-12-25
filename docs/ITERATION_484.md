# Iteration 484 — Linux publication syscall failure

The new FILE-02 case writes the committed and staged files, then uses
a child-only syscall filter to make Linux x86_64 `renameat2` return ENOSPC.
The production store returns its disk-full status. The old file and its
bytes stay visible, the staged file stays hidden, and both sizes remain
charged until abort. The test removes the staged entry, uses the refunded
capacity for a new file and verifies complete cleanup.

The focused case and the entire SafeRoot CTest target passed in the
offline GCC 8.3.0 Linux container. See `build/484-gcc83.log`.
The injected return does not qualify physical exhaustion, Windows final
rename, installed distributions or a live RDP session. FILE-02 stays open.

The previous full Node run recorded one Winspool wrong-token failure
with exit 205. That case passed on an isolated rerun. See
`build/479-check-final.log` and `build/484-winspool-retry.log`.
