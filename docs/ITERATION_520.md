# Iteration 520 - Security boundary regression and restricted sandbox baseline (SYS-05)

Verification work on `feature/sys-05-security-boundary` (base `master`
`cbac80b`). No product/native/wire source changed. A focused integration test,
local lab helpers and documented evidence are added. The workspace remains
**0.8.0**; published artifacts and the immutable `v0.8.0` tag
(`4448823340a0a20d68781d71bc1753ee34f113d0`) are unchanged.

## New automated regression test

`tests/integration/security-boundary.test.mjs` verifies:

- unknown or arbitrary configuration fields (`argv`, `extraArgs`, nested
  `auth.extra`, newline host) fail `validateSessionConfig` with the fixed
  `INVALID_SESSION_CONFIG` error and no sentinel text in the error object;
- the actual linked Windows worker connects with strict certificate policy to
  a loopback TLS fixture and refuses `RDP_CERTIFICATE_REJECTED` with zero
  application bytes, zero prompts and no verified peer;
- a generated test password sentinel is absent from accepted worker logs
  (TRACE diagnostics enabled through the host callback), captured child
  environment, spawn argv, state/failure outcome and the full serialized
  report;
- the child receives only the bounded platform environment keys and only the
  worker executable plus `--ipc-seqpacket-fd=...` argv; the runtime directory
  is empty after close.

Focused run with `BRIDGE_TEST_BINARY_DIR=build/bundled`: **2/2 passed**
(`build/sys05-security-boundary-test.log`).

## Focused regression evidence

The following existing focused suites were rerun together against
`build/bundled` (`--test-concurrency=1`) and passed with **71 passed /
9 platform-gated skips / 0 failed / 80 total**:

- new security-boundary tests;
- `tests/unit/config.test.mjs` (schema, policy and recursive redaction);
- `tests/unit/protocol.test.mjs` (bounded IPC decoding and secret tests);
- `tests/unit/input.test.mjs` (bounded input/Unicode refusal);
- `tests/integration/connection.test.mjs` (strict prompt/verified peer and
  session API secret absence);
- `tests/integration/verified-peer-tls.test.mjs` (strict refusal and actual
  strict-PKI peer observation);
- `tests/integration/session-api.test.mjs` (auth refusal, token/credential
  canaries and metrics with no identity/secret labels);
- `tests/unit/runtime-root-admission.test.mjs`,
  `tests/unit/worker-environment.test.mjs`,
  `tests/unit/worker-peer-scope.test.mjs`,
  `tests/integration/cross-principal-isolation.test.mjs`.

Evidence: `build/sys05-focused-regression.log` (Linux-only and distinct-OS-
principal cases are explicitly skipped on the Windows host).

A separate capacity/queue focus run
(`seqpacket-capacity`, `native-session-capacity`,
`resource-session-capacity`, `session-retirement-capacity`) passed **6 passed /
1 Linux-only skip / 0 failed / 7 total**
(`build/sys05-capacity-regression.log`), including 40-worker configured
capacity, overflow refusal, replacement, crash slot release and joined cleanup.

## Live owned-XRDP secret scan

The live owned Debian 12 XRDP/GTK3 session used for the INPUT-01 regression was
rerun with the bundled linked Windows worker, a throwaway random password and
TRACE FreeRDP diagnostics (`diagnostics.freeRdpLogLevel: 'TRACE'`). It accepted
the exact fixture certificate, completed eight physical keyboard/editor
scenarios and closed with `secretsAbsent: true`, `argvOnlyAllowed: true`,
`leaked_password: false`, the bounded Windows environment keys and an empty
runtime (`leftover: 0`). The worker log/error array contained no credential
value; the random password was never written to a file or printed.
Evidence: `build/sys05-live-xrdp-secret-scan.log`,
`build/sys05-live-xrdp-run.log`.

## Restricted sandbox profile smoke

The documented production runtime command was exercised against the local
`freerdp-bridge-service:0.8.0` image (config `User=node`, Debian 12):

```sh
docker run --init --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --tmpfs /run/freerdp-bridge:rw,noexec,nosuid,nodev,size=16m,uid=1000,gid=1000,mode=700 \
  -p 127.0.0.1:28080:8080 freerdp-bridge-service:0.8.0
```

Observed inside the running container and from `docker inspect`:

- `uid=1000(node) gid=1000(node) groups=1000(node)`;
- root overlay mounted `ro`; only `/run/freerdp-bridge` is a `rw,nosuid,nodev,noexec`
  tmpfs with `size=16384k,mode=700,uid=1000,gid=1000`;
- `CapInh`, `CapPrm`, `CapEff` and `CapBnd` all zero; `NoNewPrivs: 1`;
  `Seccomp: 2` (Docker default filter mode); `Privileged: false`;
  `SecurityOpt: ["no-new-privileges"]`; no device mounts;
- `GET /healthz` 200 `{"status":"ok"}`; `GET /v1/build` 200 with
  `bridgeVersion=0.8.0`, `freeRdpVersion=3.32.1`, `gitCommit=e3dc8df` and 44
  capabilities; unauthenticated `POST /v1/sessions` returned `401 AUTH_REQUIRED`.

The Docker Desktop WSL2 kernel reports `/proc/self/attr/current` as `kernel`
and no AppArmor profile (`AppArmorProfile=""`). Therefore this run verifies the
Docker default seccomp + capability-drop + no-new-privileges + read-only/UId1000
baseline; it does **not** claim an enforced AppArmor/SELinux profile. The
recommendation remains: keep the documented restricted flags, apply a host-
supported AppArmor or SELinux profile where the deployment kernel provides one,
and retain the default seccomp filter (or a reviewed narrower profile) for
production. `docs/CONTAINER_RUNTIME.md` records this measured scope.

Evidence: `build/sys05-sandbox-api.log`, `build/sys05-sandbox-id.log`,
`build/sys05-sandbox-status.log`, `build/sys05-sandbox-apparmor.log`,
`build/sys05-sandbox-mounts.log`, `build/sys05-sandbox-inspect.json`.

## Result

**SYS-05** is closed for the named automated + live regression scope: secret
scanning across logs/errors/metrics/argv/environment, strict certificate
refusal, parser/queue bounds, arbitrary argv/config refusal, per-session/
principal isolation tests, non-root container operation and the documented
restricted sandbox profile baseline. A host-enforced AppArmor/SELinux profile
is not available in this lab and remains a deployment recommendation rather
than a claimed tested profile.
