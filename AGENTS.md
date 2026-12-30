# Development rules

Read CODEX_INSTRUCTIONS.md and the relevant normative documents before changing code.
Priority: explicit user instructions, SPECIFICATION.md, accepted ADRs, architecture/protocol, TODO.md.
Preserve the original documentation. Record gaps and blockers; never silently reduce requirements.
One C++20 worker per session. FreeRDP must not run inside Node; no arbitrary FreeRDP argv.
GUI capture and screenshots of RDP lab sessions are permitted for development, testing and diagnostics.
Pin FreeRDP 3.32.1 to the commit in native/dependencies.json. Use its public headers as authority.
Node.js 24, pnpm, strict TypeScript; CMake/Ninja, C++20, RAII, warnings as errors.
Explicit user target (2026-10-21): port to GCC 8.3.0 for Astra Linux 1.7.5 and retain mandatory RED OS 7.3/GCC 11 support. Keep platform acceptance separate from compiler/foundation results.
Use bounded queues and parser limits before allocation. No production/session secrets in argv, env, files, logs, errors or metrics.
Explicit user exception (2026-10-08): during local development, authorized XRDP lab credentials may be stored in plaintext in Git-ignored .local-tests/ files and read by local test helpers. This exception does not permit secrets in argv, env, logs, commits, build artifacts or production persistence. Test credentials must still reach the worker through private IPC.
Certificate verification is strict by default. Device access is policy controlled and capability gated.
Tests must distinguish native lifecycle integration, fake-worker tests and actual RDP/device integration.
Check TODO items only after their acceptance conditions pass. Record test evidence and commit references.
Make focused commits after verified working blocks. Do not claim unsupported or untested capabilities.
Develop each feature on its own branch. Merge it into the shared branch only after its acceptance conditions and required checks pass.
Run pnpm check and native CTest for touched foundation code. Update docs when wire contracts change.
Lab VM lifecycle rule (2026-12-28): when a project lab VM (`astra 1.7.5`, `redos74`, `astra 1.7.4`, `win10`, or future lab VMs) is not needed for a while, save its state (`VBoxManage controlvm <vm> savestate`) or shut it down cleanly, and verify it is not running before leaving the task idle. Restore saved VMs only when needed. Never stop, save or alter unrelated/personal VMs (`kubuntu_ipa_test`, VMware/Hyper-V machines) without explicit user permission.
