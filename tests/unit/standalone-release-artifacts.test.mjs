import test from 'node:test';
import assert from 'node:assert/strict';
import {
  standaloneReleaseNames,
  standaloneReleaseManifest,
} from '../../scripts/standalone/release-artifacts.mjs';
const receipts = (version = '0.2.5', upgradeFrom = '0.2.4') =>
  ['win32-x64', 'linux-x64-gnu'].map((platform) => ({
    schema: 1,
    version,
    sourceCommit: 'a'.repeat(40),
    platform,
    files: standaloneReleaseNames(version, platform).map((name) => ({
      name,
      bytes: 1,
      sha256: 'b'.repeat(64),
      integrity: 'sha512-' + Buffer.alloc(64, 1).toString('base64'),
    })),
    acceptance: {
      portable: true,
      installed: true,
      realRdpDesktop: false,
      os: platform === 'win32-x64' ? 'windows-2025' : 'ubuntu-24.04',
      upgradeFrom,
    },
  }));

test('standalone 0.3.0 requires accepted 0.2.5 upgrade evidence for both platform receipts', () => {
  const input = receipts('0.3.0', '0.2.5');
  const manifest = standaloneReleaseManifest(input);
  assert.equal(manifest.version, '0.3.0');
  assert.equal(manifest.files.length, 7);
  for (const previous of ['0.2.4', '0.3.0', '0.2.-1', null]) {
    const changed = structuredClone(input);
    changed[1].acceptance.upgradeFrom = previous;
    assert.throws(
      () => standaloneReleaseManifest(changed),
      /STANDALONE_RELEASE_MANIFEST_INVALID/,
    );
  }
});

test('standalone 0.4.0 requires 0.3.0 upgrade evidence on each platform and rejects old or mixed predecessors', () => {
  const input = receipts('0.4.0', '0.3.0');
  const manifest = standaloneReleaseManifest(input);
  assert.equal(manifest.version, '0.4.0');
  assert.equal(manifest.files.length, 7);
  assert.ok(
    manifest.acceptance.every((profile) => profile.upgradeFrom === '0.3.0'),
  );
  for (const index of [0, 1])
    for (const previous of ['0.2.4', '0.2.5', '0.4.0', null]) {
      const changed = structuredClone(input);
      changed[index].acceptance.upgradeFrom = previous;
      assert.throws(
        () => standaloneReleaseManifest(changed),
        /STANDALONE_RELEASE_MANIFEST_INVALID/,
      );
    }
});
test('standalone 0.5.0 requires exact 0.4.0 upgrade evidence for both platform receipts', () => {
  const input = receipts('0.5.0', '0.4.0'),
    before = structuredClone(input),
    manifest = standaloneReleaseManifest(input);
  assert.equal(manifest.version, '0.5.0');
  assert.equal(manifest.files.length, 7);
  assert.ok(
    manifest.acceptance.every((value) => value.upgradeFrom === '0.4.0'),
  );
  assert.deepEqual(input, before);
  for (const index of [0, 1])
    for (const previous of ['0.2.5', '0.3.0', '0.5.0', '0.5.-1', null]) {
      const changed = structuredClone(input);
      changed[index].acceptance.upgradeFrom = previous;
      assert.throws(
        () => standaloneReleaseManifest(changed),
        /STANDALONE_RELEASE_MANIFEST_INVALID/,
      );
    }
});

test('standalone 0.6.0 managed-file delivery binds public 0.5.0 upgrade evidence on both platforms', () => {
  const input = receipts('0.6.0', '0.5.0'),
    before = structuredClone(input),
    manifest = standaloneReleaseManifest(input);
  assert.equal(manifest.version, '0.6.0');
  assert.equal(manifest.files.length, 7);
  assert.ok(
    manifest.acceptance.every((value) => value.upgradeFrom === '0.5.0'),
  );
  assert.deepEqual(input, before);
  for (const index of [0, 1])
    for (const previous of ['0.2.5', '0.3.0', '0.4.0', '0.6.0', null]) {
      const changed = structuredClone(input);
      changed[index].acceptance.upgradeFrom = previous;
      assert.throws(
        () => standaloneReleaseManifest(changed),
        /STANDALONE_RELEASE_MANIFEST_INVALID/,
      );
    }
});

test('standalone 0.9.0 requires exact 0.8.0 upgrade evidence for both platform receipts', () => {
  const input = receipts('0.9.0', '0.8.0'),
    before = structuredClone(input),
    manifest = standaloneReleaseManifest(input);
  assert.equal(manifest.version, '0.9.0');
  assert.equal(manifest.files.length, 7);
  assert.ok(
    manifest.acceptance.every((value) => value.upgradeFrom === '0.8.0'),
  );
  assert.deepEqual(input, before);
  for (const index of [0, 1])
    for (const previous of ['0.7.0', '0.8.1', '0.9.0', '0.9.-1', null]) {
      const changed = structuredClone(input);
      changed[index].acceptance.upgradeFrom = previous;
      assert.throws(
        () => standaloneReleaseManifest(changed),
        /STANDALONE_RELEASE_MANIFEST_INVALID/,
      );
    }
});

test('standalone release requires both exact platform sets, source identity and accepted two-version upgrade without claiming real RDP', () => {
  const input = receipts(),
    before = structuredClone(input);
  assert.equal(standaloneReleaseManifest(input).files.length, 7);
  assert.deepEqual(input, before);
  for (const mutate of [
    (r) => r.pop(),
    (r) => r.push(r[0]),
    (r) => (r[1].platform = 'win32-x64'),
    (r) => (r[1].version = '0.2.6'),
    (r) => (r[1].sourceCommit = 'c'.repeat(40)),
    (r) => r[0].files.pop(),
    (r) => (r[0].files[0].name = '../outside'),
    (r) => (r[0].files[0].bytes = 536870913),
    (r) => (r[0].files[0].sha256 = 'bad'),
    (r) => (r[0].files[0].integrity = 'bad'),
    (r) => (r[0].acceptance.installed = false),
    (r) => (r[0].acceptance.upgradeFrom = null),
    (r) => (r[1].acceptance.realRdpDesktop = true),
    (r) => (r[1].acceptance.os = 'Astra 1.7.5'),
  ]) {
    const changed = receipts();
    mutate(changed);
    assert.throws(
      () => standaloneReleaseManifest(changed),
      /STANDALONE_RELEASE_MANIFEST_INVALID/,
    );
  }
});
