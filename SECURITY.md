# Security architecture

## 1. Threat model

Trust boundaries:

- browser/API caller may be authenticated but not trusted to choose host filesystem/device access;
- RDP server is remote/untrusted protocol input;
- FreeRDP/codecs are native parsers and therefore a high-impact attack surface;
- redirected devices may expose sensitive local resources;
- session credentials are secrets;
- future companion agent crosses another machine boundary.

Primary consequence: the Node API process must not share a memory address space with FreeRDP sessions.

## 2. Worker sandbox

Linux production recommendation:

- non-root UID/GID;
- one process per session;
- private runtime directory mode 0700;
- `PR_SET_PDEATHSIG` or equivalent parent-death behavior;
- `no_new_privs`;
- seccomp profile after initial feature matrix is known;
- AppArmor/SELinux profile where deployment supports it;
- no host network namespace requirement beyond outbound RDP/Gateway connectivity;
- device nodes mounted/allowed only for sessions/policies that need them;
- filesystem read-only except runtime/sandbox/spool paths.

Do not run the whole container `--privileged` merely to support USB.

Linux worker startup requires the configured `runtimeRoot` itself to be a real
directory owned by the service UID, without group/other write permission. A
symlink, foreign owner or writable shared root is refused with
`RUNTIME_DIRECTORY_REFUSED` before creating a session directory or starting a
worker. Existing ownership/permissions are never repaired automatically. A new
root is created with mode 0700; an existing safe 0750 root remains 0750 and its
session directories remain private. Use a dedicated service-owned directory
inside `/tmp`, rather than configuring `/tmp` itself.

The host must supply trusted ancestor directories. This admission check does
not claim protection against a privileged host or a malicious process running
as the service UID. Published 0.3.0 adds bounded schema-1 recovery after both
supervisor and worker are killed, using independent Node ownership endpoints,
native marker locks and a verified worker/helper cohort. Recovery removes only
known orphan metadata and empty owned directories; live, uncertain, legacy and
unknown content is retained. [Recovery contract](docs/RUNTIME_RECOVERY.md).
Broader multi-user/service isolation and future drive/spool retention remain
open under Stage 1.

Actual distinct-principal lifecycle checks additionally verify Windows
LocalService and separate Linux UIDs against private live/sibling/orphan session
directories under a readable runtime root. Foreign operations are denied, live
owner heartbeats remain usable and only the owner reclaims the orphan.
[Accepted profiles and limits](docs/RUNTIME_RECOVERY.md#cross-principal-acceptance).
This does not change the same-OS-user or privileged-host trust boundary above.

## 3. Secrets

Secrets include passwords, gateway credentials, access tokens, pass-the-hash values, smartcard PINs and future companion credentials.

Rules:

- API only over TLS outside localhost/trusted reverse proxy;
- secrets passed to worker through inherited private IPC after spawn;
- never command-line args;
- never environment variables for per-session secrets;
- recursive log redaction;
- no Prometheus labels with usernames/hosts if deployment considers them sensitive;
- keep secret lifetime short;
- do not persist credentials in core bridge by default.

The API logger applies recursive key-based redaction to each completed JSON
record, including child bindings and later setBindings values. Error-only calls
use a fixed message instead of Pino's implicit error.message. The default
request serializer omits URLs/headers/bodies; public errors use stable codes.
Malformed or over-64-KiB serialized log records become a fixed rejection record.
This bounds destination output, not Pino's preceding formatting allocation.
Messages supplied explicitly by trusted application code must still be constant
and must never interpolate credentials; key-based redaction cannot identify
secrets embedded in arbitrary free text. [Regression evidence](docs/history/iterations/201-250.md#iteration-216).

For explicit per-session FreeRDP diagnostic logging (`diagnostics`), the worker
is configured only after capability negotiation and defaults to OFF. The
native worker redacts configured password/proxy credential bytes and known
secret-bearing key prefixes, replaces control/non-ASCII bytes and bounds each
record to 512 printable ASCII bytes before private stderr emission. This
redaction is bounded best-effort and cannot identify arbitrary secrets embedded
in free text; TRACE requires explicit host opt-in. Raw stderr is discarded by
Node, and only validated `BRIDGE_LOG` lines may reach optional host-only
callback sinks. Such log records are not persisted by the bridge and must not
be exposed through public session events, browser attachments, metrics or
shared untrusted logs. Exact credential copies used for redaction are wiped
when connect settles; key-pattern redaction and configured logging remain
active through the connected session and are disabled when the worker retires.

For authorized local development, `node scripts/audit-local-artifact-secrets.mjs`
checks the current Linux release inputs and SPDX artifacts for the ignored lab
password in UTF8 and UTF16LE. It streams decompressed archive contents without
extracting files or printing matches. Password bytes stay in process memory;
reports contain only fixed artifact paths, hashes, scanned byte counts and pass
state. This is an exact known-value regression, not an unknown-secret detector.
Its lab-file read requires the existing local-development exception; the helper
is not a production credential store or a CI credential provisioning mechanism.
[Bounds and actual scope](docs/history/iterations/201-250.md#iteration-217).
On Windows, the explicit `--windows` profile scans the native and companion
SBOM ZIPs with the same in-memory known-password policy and bounds; it writes
a separate scalar receipt. [Windows evidence](docs/history/iterations/201-250.md#iteration-221).

## 4. Certificate validation

Strict is default. `ignore certificate` is not a normal product mode and must require privileged deployment policy. Prompt/TOFU stores only certificate identity/fingerprint metadata.

Certificate change after prior trust must require explicit confirmation. The API should distinguish unknown certificate from changed certificate.

## 5. API security

The bridge defines an authentication hook but does not prescribe the future web product identity system. Minimum deployment behavior:

- reverse-proxy or built-in bearer/session auth;
- attach token scoped to one session and role;
- short TTL and single-use or connection-bound semantics;
- CSRF protection where cookie auth is used;
- Origin validation on WebSocket upgrades;
- per-IP/principal rate limits on session creation and auth prompts;
- maximum sessions and uploads;
- authorization check on every session/file/print endpoint.

## 6. Filesystem safety

- all browser-facing file IDs are opaque, not paths;
- canonicalize under session sandbox;
- `openat2`/equivalent safe path resolution on Linux when practical;
- reject symlinks for redirected roots unless policy explicitly allows them;
- reject sockets/devices/FIFOs in browser upload/download paths;
- quota bytes and file count;
- sanitize RDP drive/share display names separately from local paths;
- policy-selected host-drive aliases use trusted deployment paths only
  (`hostDrives.allow`); session JSON selects only aliases through
  `source: { kind: 'host-drive' }` and never carries raw host paths
  (`host-path` remains refused);
- host-drive roots and descendants are opened handle-relative without
  following reparse points/symlinks, host paths stay in private IPC only and
  read-only policy is monotonic.

## 7. Device safety

USB/smartcard/serial/parallel access is deployment policy, never user-supplied raw device path unless caller is privileged. Enumerate a safe device inventory and select by opaque id. Driver-free flash-drive redirection uses policy-gated RDPDR host-drive aliases rather than WinUSB/URBDRC host driver binding.

Custom VC/DVC and external helper execution are disabled by default. Do not expose `/rdp2tcp` or arbitrary executable path to untrusted browser clients.

## 8. Native hardening

CI release builds should enable:

- stack protector;
- PIE/RELRO/NOW where platform supports it;
- FORTIFY where toolchain supports it;
- ASan/UBSan test builds;
- compiler warnings as errors for project-owned native code;
- checked return values, especially FreeRDP 3 APIs marked nodiscard;
- dependency scanning and prompt FreeRDP security patch upgrades.

## 9. Audit events

Record structured non-secret events:

- session create/connect/disconnect/failure;
- certificate trust decisions;
- enable/use of USB/smartcard/printer/serial/host-path drive;
- file upload/download metadata (size, opaque id; filename according to policy);
- worker crash/watchdog kill;
- admin policy rejection.

Do not record clipboard contents or media.
