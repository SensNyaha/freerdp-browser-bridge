# Iteration 483 — Managed-file commit refusal and quota return

The FILE-02 regression fills the staged upload with 128 KiB across at
least two acknowledged native writes. Its destination already contains
a different 128 KiB file. The real native COMMIT returns `exists`, the API
returns HTTP 409 `FILE_EXISTS`, and the native ABORT succeeds before the
request completes. No commit result or write result is synthesized.

The API lists only the original entry after failure. Its bytes remain
readable unchanged. An upload under a fresh name consumes the recovered
quota exactly. An additional byte is then refused.

This run uses the Windows linked source worker and actual native file IPC
with synthetic RDP state. This case covers collision at publication.
Physical disk exhaustion and an operating-system failure during rename
remain distinct FILE-02 cases.
