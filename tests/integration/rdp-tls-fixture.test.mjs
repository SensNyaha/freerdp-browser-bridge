import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, stat, unlink, rmdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { Writable } from 'node:stream';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

// Resource counts belong to this isolated test-file process, not other apps.
const listeners = () =>
  process.getActiveResourcesInfo().filter((name) => name === 'TCPServerWrap')
    .length;
async function released(certificatePath, before) {
  await setImmediate();
  await setImmediate();
  assert.equal(listeners(), before);
  await assert.rejects(stat(dirname(certificatePath)), { code: 'ENOENT' });
}
test('owned TLS fixture: asynchronous caller setup rejection closes the real listener and removes its private directory', async () => {
  const before = listeners(),
    failure = new Error('OWNED_SETUP_REFUSED');
  let certificatePath;
  await assert.rejects(
    withRdpTlsFixture(async (endpoint) => {
      certificatePath = endpoint.certificatePath;
      assert.equal(listeners(), before + 1);
      await setImmediate();
      throw failure;
    }),
    (error) => error === failure,
  );
  await released(certificatePath, before);
});
test('owned TLS fixture: actual API constructor integrity refusal does not leak an endpoint or execute a dummy worker', async () => {
  const { createSessionServer } = await import(
    '../../apps/bridge-api/dist/session-server.js'
  );
  const root = await mkdtemp(join(tmpdir(), 'bridge-tls-init-refusal-'));
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const worker = 'rdp-worker' + suffix,
    helper = 'rdp-runtime-recovery' + suffix;
  const files = [worker, helper, 'rdp-worker.runtime.json'];
  const bytes = Buffer.alloc(8),
    hash = createHash('sha256').update(bytes).digest('hex');
  const before = listeners();
  let certificatePath;
  try {
    await writeFile(join(root, worker), bytes, { flag: 'wx', mode: 0o600 });
    await writeFile(join(root, helper), bytes, { flag: 'wx', mode: 0o600 });
    await writeFile(
      join(root, files[2]),
      JSON.stringify({
        v: 1,
        directorySchema: 1,
        worker,
        helper,
        workerSha256: '00'.repeat(32),
        helperSha256: hash,
      }),
      { flag: 'wx', mode: 0o600 },
    );
    await assert.rejects(
      withRdpTlsFixture(async (endpoint) => {
        certificatePath = endpoint.certificatePath;
        assert.equal(listeners(), before + 1);
        const server = await createSessionServer({
          worker: {
            workerPath: join(root, worker),
            runtimeRoot: join(root, 'runtime'),
          },
          authenticate: () => ({ id: 'synthetic-owner' }),
          allowedOrigins: ['https://ui.example.test'],
          logDestination: new Writable({
            write(_bytes, _encoding, done) {
              done();
            },
          }),
        });
        await server.close();
        assert.fail('Integrity refusal must precede worker execution');
      }),
      { code: 'RUNTIME_RECOVERY_MISMATCH' },
    );
    await released(certificatePath, before);
    // A refused startup cannot create a managed session directory or run these
    // deliberately non-executable dummy files. Preserve unexpected contents.
    await assert.rejects(stat(join(root, 'runtime')), { code: 'ENOENT' });
  } finally {
    for (const name of files)
      await unlink(join(root, name)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    await rmdir(root);
  }
});
test('owned TLS fixture: successful callback returns its original value only after joined endpoint cleanup', async () => {
  const before = listeners(),
    value = Object.freeze({ owned: true });
  let certificatePath;
  const result = await withRdpTlsFixture(async (endpoint) => {
    certificatePath = endpoint.certificatePath;
    assert.equal(listeners(), before + 1);
    await setImmediate();
    return value;
  });
  assert.equal(result, value);
  await released(certificatePath, before);
});
