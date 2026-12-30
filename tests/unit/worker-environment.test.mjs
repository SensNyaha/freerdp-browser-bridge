import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { workerEnvironment } from '../../packages/node-bridge/dist/worker-environment.js';

const source = {
  SystemRoot: 'C:\\Windows',
  WINDIR: 'C:\\Windows',
  PATH: '/usr/bin',
  LD_LIBRARY_PATH: '/opt/lib',
  HOME: '/home/tester',
  UNRELATED_SECRET: 'sentinel-SECRET-do-not-pass',
};

test('worker environment keeps only bounded platform variables and Windows restricted-admin provider paths', () => {
  const workerPath = resolve('build/bundled/rdp-worker.exe');
  const env = workerEnvironment('win32', workerPath, source);
  assert.deepEqual(env, {
    SystemRoot: 'C:\\Windows',
    WINDIR: 'C:\\Windows',
    PATH: '/usr/bin',
    LD_LIBRARY_PATH: '/opt/lib',
    WINPR_NATIVE_SSPI: '0',
    OPENSSL_MODULES: dirname(workerPath),
  });
});

test('Linux worker environment exposes the installed OpenSSL legacy provider only when present', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-worker-env-'));
  try {
    const bin = join(root, 'bin');
    const workerPath = join(bin, 'rdp-worker');
    await mkdir(bin, { recursive: true });
    assert.deepEqual(workerEnvironment('linux', workerPath, source), {
      SystemRoot: 'C:\\Windows',
      WINDIR: 'C:\\Windows',
      PATH: '/usr/bin',
      LD_LIBRARY_PATH: '/opt/lib',
      HOME: '/home/tester',
    });
    const modules = join(root, 'lib', 'ossl-modules');
    await mkdir(modules, { recursive: true });
    await writeFile(join(modules, 'legacy.so'), 'synthetic provider');
    assert.deepEqual(workerEnvironment('linux', workerPath, source), {
      SystemRoot: 'C:\\Windows',
      WINDIR: 'C:\\Windows',
      PATH: '/usr/bin',
      LD_LIBRARY_PATH: '/opt/lib',
      HOME: '/home/tester',
      OPENSSL_MODULES: modules,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
