# Iteration 482 — Exact HTTP managed-file quotas

The FILE-01 regression uses the real HTTP router, a linked source worker,
private framed IPC and the native filesystem. The fixture supplies a
synthetic RDP connection state without a desktop.

- File limit 8 bytes. Accept 7 and 8 and reject 9 before native mutation.
- Session limit 12 bytes. Reach 11, reject a request that would reach 13
  through native admission, then fill exactly 12. Verify every committed
  file remains byte-for-byte readable and refused names are absent.
- Reject a duplicate name with 409 and leave existing content unchanged.
  Delete explicitly, verify the original locator returns 404 and upload a
  fresh file under the original name.
- While a chunked upload is in progress, reject another upload with
  429 FILE_BUSY before native dispatch. Disconnect the first producer,
  join the abort and reuse the released quota.

Both targeted cases and all 11 cases in the broader HTTP suite passed
with the Windows linked worker. See `build/482-files-api.log`. FILE-01 remains open
for the remainder of the platform and lifecycle matrix. FILE-02 physical
disk-full and FILE-04 live fairness have independent evidence requirements.
