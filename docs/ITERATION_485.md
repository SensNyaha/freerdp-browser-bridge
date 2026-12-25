# Iteration 485 — Windows sharing refusal during upload publication

An independent Win32 reader opens the already committed destination
without delete sharing. The staged replacement has already been written
and both sandbox write views have closed. Windows refuses the destination
open with delete access and the store returns `busy`. This exercises OS
sharing at publication admission, before the final rename syscall.

The previous file remains listed and readable with its original bytes.
The staged entry stays hidden and charged until abort. After removing
it and closing the reader, a new upload uses the recovered capacity,
replaces the destination and invalidates its former ID.

The focused MSVC test passed all 43 assertions. The entire Windows
SafeRoot CTest target passed. See `build/485-ctest.log`.
The earlier workspace `pnpm check` completed with 1399 passed, 238 skipped
and no failures. See `build/481-check.log`. The new regression changes
only the native test suite. FILE-02 still has separate physical and live
acceptance cases.
