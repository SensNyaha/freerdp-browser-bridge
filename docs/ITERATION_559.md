# Iteration 559 — 0.9.0 public release delivery and retained MSI qualification failure

Public delivery of the scoped **0.9.0** release on 2026-12-30. All five public
GitHub Releases/tags and all ten exact npm packages are public; hosted source
CI and standalone build/verify/publish pass; the seven final standalone files,
manifest and checksum list were downloaded and verified. Public 0.8.0
artifacts/tags remain immutable and all V1/1.0 gates remain open.

## Public source, tags and releases

- Private immutable `v0.9.0` remains `880930d1cf9ffb90811ccf952a2db1ca6528a62d`
  (annotated tag object `5bb333b50ec2cc321afba2f9b15b69b3ccda3019`, not moved).
- Public core `v0.9.0` tag remains
  `514d11e9d1bc1c90b1b1a45999bb88b54f5899c5` (annotated tag object
  `ac6bd22233ecb67040b58430d03a3c704ca4ee1e`; Release ID `503498760`).
- Public core `main` was advanced through hosted-only fixture fixes and a
  narrow standalone post-tag publisher guard to
  `2cb0fdaddf7d694c19b43b6709a493430491204e`. GitHub compare
  `514d11e...2cb0fda` is `ahead` by 5 commits and changes only
  `tests/integration/browser-spool.test.mjs`,
  `tests/integration/worker.test.mjs`,
  `tests/packaging/standalone-portable.test.mjs`,
  `tests/unit/standalone-release-publish.test.mjs`,
  `scripts/standalone/release-publish.mjs` and
  `scripts/standalone/release-preflight.mjs`. No packaged product or build
  input changed.

| Repository | Public source | Tag object | Release ID | Npm workflow |
| --- | --- | --- | --- | --- |
| `SensNyaha/freerdp-browser-bridge` | `514d11e` | `ac6bd22233ecb67040b58430d03a3c704ca4ee1e` | `503498760` | `52691796549` (attempt 2) |
| `SensNyaha/freerdp-bridge-fastify` | `0dd0a42` | `23bd4b1bd8203ca7859af58d565030fb104be6b9` | `503547871` | `52699461975` (attempt 2) |
| `SensNyaha/freerdp-bridge-nestjs` | `095e5f1` | `ad45d2f2721563562b165b17fd0f86c42d79a681` | `503549309` | `52699561695` |
| `SensNyaha/freerdp-bridge-http` | `578fb5e` | `fe906801965db8287428e9389eec371f083cb51c` | `503550012` | `52699656349` |
| `SensNyaha/freerdp-bridge-express` | `af342f9` | `9add48dcbb862764c7355dff7975cd99a928bf1c` | `503555880` | `52700543912` |

Public foundation run `52708555840` and GCC 8.3 foundation run `52708555815`
both passed attempt 1 at `2cb0fda`.

## Local changes and checks

Release-branch fixture/test fixes kept product source identical to the tag:

- `78ffcc7` browser-spool backpressure pacing; `1f12665` framed-pipes race
  fixture; `bd319ac` cold hosted portable-service test budget (60 s);
  `b15fae0` non-private inherited-ACL scratch fixture.
- `275bb48` standalone publisher/preflight guard: an annotated tag descendant
  is accepted only after GitHub Compare API proof that the tag is the merge base
  and every changed path is `tests/**` or the two standalone publisher modules.
  Exact equality remains the normal case; candidate/product paths remain
  refused. Focused tests **16/16** passed (`build/559-tag-source-focused.log`).
- Full `pnpm check` after the guard: **1438 passed / 303 skipped / 0 failed / 0
  cancelled**, 1741 tests, 1003.6 s (`build/560-check.log`).

## Hosted standalone publication

Standalone run `52708555727` at `2cb0fda` passed `plan`, both platform `build`
jobs, `verify` and `publish` on attempt 1; attempt 2 reran idempotently with
the same publish success. Publish uploaded 9 assets and confirmed exact
readback (`{"version":"0.9.0","sourceCommit":"2cb0fda...","assets":9,
"uploaded":9,"publicExact":true}`). All seven final installers/source
companions, `standalone-manifest.json` and the checksum list were downloaded
and verified by `build/559-verify-public.mjs`
(`build/560-verify-public-2.log`, `build/public-0.9.0/acceptance.json`).

Retained delivery failures (not hidden):

- `52700055621` (`fe869f6`): Windows portable test failed the original 15 s
  cold-start readiness deadline on both attempts.
- `52702679054` (`c2fdeca`): Windows portable ACL fixture failed; replaced by
  an ordinary inherited-ACL non-private scratch root.
- `52703834923` (`e0658ab`): builds and verify passed; `publish` failed
  `STANDALONE_RELEASE_TAG_CHANGED` because `main` had post-tag test fixes while
  tag `v0.9.0` remained at `514d11e`.
- Earlier hosted foundation attempts exposed `browser-spool.test.mjs` pacing
  and `worker.test.mjs` framed-pipes fixture variance; final `2cb0fda`
  foundation/GCC 8.3 pass.

## Public npm and release verification

`build/560-verify-public-2.log` verified five public Releases and all ten npm
packages:

- core Release has 16 assets (delivery manifest, six exact npm archives, seven
  standalone files, checksum list and standalone manifest); each adapter Release
  has its exact archive and delivery manifest.
- all ten packages are npm `latest=0.9.0` with matching SHA-512 integrity,
  expected repository URLs, and provenance attestations whose subject digests
  match the exact local archives (`build/release-558-archives/`).
- core npm `52691796549` and Fastify npm `52699461975` needed attempt 2; NestJS,
  HTTP and Express passed attempt 1. All ten packages are public exact/latest.

Final public standalone files:

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `freerdp-bridge_0.9.0_amd64.deb` | 122542198 | `12ea9d933fd94757747ea0a751dfb211ec0b15957ad708a9389ac8832ccef801` |
| `freerdp-bridge-0.9.0-1.x86_64.rpm` | 123115134 | `d5f2f3a5c941a6b87df8b51d60935690c012a41597890cdd971f972e0e668833` |
| `freerdp-bridge-0.9.0-corresponding-source-linux-x64-gnu.tar.gz` | 4009729 | `2a291c09c5aa1a269b49d0d624131d5ddbdaec556d76242447b290d3f2c326c6` |
| `freerdp-bridge-0.9.0-corresponding-source-win32-x64.tar.gz` | 440162 | `f5db37af838869fb5d15dd5eb566c1c68ece65d6550c75d7389b7af8881c1610` |
| `freerdp-bridge-0.9.0-linux-x64-gnu.tar.gz` | 122907334 | `5efd00adc0bd2fd7ac0c6e3e6004bdc10ac41b3abae85cfe057e073e68b066f2` |
| `freerdp-bridge-0.9.0-win32-x64.msi` | 37057244 | `49ced0eb25707ffbf4a1e5bd9acfe8d521565717a07ae8330fda33808ffe78cb` |
| `freerdp-bridge-0.9.0-win32-x64.zip` | 48182108 | `7da1651ab5b7f2f11b5e2fe7c6af18bbf23a437c897fd98ef86f9c3a7e990991` |

Manifest SHA-256:
`b0563949d898fae52a66cff5c46f872d1999e128f6b2cb47c8ba83909e3e7de9`;
checksum list SHA-256:
`9823c4d7f30ee59c75efbfab3eaa38e47cd55746fb59d7597153b9cf162095ef`.
All eight checksum rows matched downloaded bytes and Release digests.

## Retained post-publication Windows MSI qualification failure

The same standalone workflow's `Published Windows MSI resource qualification /
installed` job failed on both attempts. The exact public MSI
(`49ced0eb...`) installed, configured, and cleaned up correctly, then the RDP
connection failed.

Diagnostics (retained under `build/560-*`; temporary `diag` branches were
deleted):

- Run `52713580527` (`build/560-msi-evidence3/acceptance.json`): one accepted
  certificate prompt, `certificateFailed: false`, state `failed`,
  `errorCode: RDP_CONNECT_FAILED`, elapsed **342 ms**.
- Run `52715057162` (`build/560-msi-evidence-noredirect/acceptance.json`):
  identical failure with drive redirection omitted, elapsed **220 ms** —
  excludes RDPDR/managed-drive regression as the trigger.
- Run `52715057347` (`build/560-msi-evidence-sspi1/acceptance.json`):
  diagnostic-only ephemeral change of installed
  `worker-environment.js` from `env.WINPR_NATIVE_SSPI = '0'` to `'1'` made the
  complete installed flow pass (`accepted: true`, real RDP/HTTP/RDPDR checks
  and full cleanup; MSI hash unchanged on disk). This identifies the 0.9.0
  `WorkerProcess` forced WinPR SSPI setting as the cause but is not acceptance
  of the unmodified public artifact.
- An attempted 0.8.0 rerun (`52715966074`) stopped before the MSI step on a
  unit-level PowerShell timeout (`build/560-080-qual-job.log`) and does not
  replace the 0.8.0 historical passing run `51800413447`.

Published 0.9.0 bytes and tags are immutable and are **not** replaced. The
post-publication MSI qualification remains open/failed for 0.9.0; the fix
requires a separate aligned follow-up release (for example 0.9.1) with new
exact archives/locks and delivery. Fresh public registry-only consumer projects
and final public DEB/RPM Astra/RED OS 0.9.0 upgrade suites were not run and are
not claimed. Remaining V1 gates, USB/URBDRC isolation and all release
limitations stay open.
