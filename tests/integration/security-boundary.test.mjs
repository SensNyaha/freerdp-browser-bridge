import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ConfigError,
  validateSessionConfig,
} from '../../packages/config/dist/index.js';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { createRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

const binaryDir = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
);
const workerPath = join(
  binaryDir,
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const capabilities = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  }),
).capabilities;
const linked = Boolean(capabilities.connectCore);
const sentinel = 'security-boundary-PASSWORD-sentinel';

test('security boundary: untrusted argv/extra config fields fail with fixed non-secret errors', () => {
  const base = {
    target: { host: 'rdp.example.internal' },
    auth: { username: 'example', password: sentinel },
  };
  assert.deepEqual(validateSessionConfig(base), base);
  for (const invalid of [
    { ...base, argv: [sentinel] },
    { ...base, extraArgs: [sentinel] },
    { ...base, auth: { ...base.auth, extra: sentinel } },
    { ...base, target: { host: `${sentinel}\n` } },
  ]) {
    assert.throws(
      () => validateSessionConfig(invalid),
      (error) =>
        error instanceof ConfigError &&
        error.code === 'INVALID_SESSION_CONFIG' &&
        error.message ===
          'Session configuration is invalid or disallowed by policy' &&
        !JSON.stringify(error).includes(sentinel),
    );
  }
});

test(
  'security boundary: strict certificate refusal keeps credentials out of logs, argv, environment and outcome',
  { skip: !linked, timeout: 20000 },
  async () => {
    const endpoint = await createRdpTlsFixture();
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-security-'));
    const logs = [];
    const environments = [];
    const spawnargs = [];
    const peers = [];
    const prompts = [];
    const states = [];
    class CapturingWorker extends WorkerProcess {
      spawnWorker(directory, env) {
        environments.push({ ...env });
        const child = super.spawnWorker(directory, env);
        spawnargs.push([...child.spawnargs]);
        return child;
      }
    }
    const worker = new CapturingWorker({
      workerPath,
      runtimeRoot,
      onFreeRdpLog: (entry) => logs.push(entry),
    });
    let failure;
    let settled;
    const terminal = new Promise((done) => {
      worker.on('rdp-state', (state) => {
        states.push(state);
        if (['failed', 'closed'].includes(state.state)) {
          settled = state;
          done(state);
        }
      });
      worker.on('failure', (error) => {
        failure = { code: error?.code };
        settled ??= { state: 'failed', ...failure };
        done(settled);
      });
    });
    worker.on('verified-peer', (peer) => peers.push(peer));
    worker.on('certificate', (prompt) => prompts.push(prompt.fingerprint));
    try {
      await worker.start();
      await worker.connect({
        target: { host: '127.0.0.1', port: endpoint.port },
        auth: { username: 'synthetic', password: sentinel },
        security: { protocol: 'tls', certificatePolicy: 'strict' },
        diagnostics: { freeRdpLogLevel: 'TRACE' },
        timeouts: { connectMs: 1500 },
      });
      const outcome = await Promise.race([
        terminal,
        delay(6000).then(() => undefined),
      ]);
      assert.ok(outcome, 'strict refusal must settle within bounded deadline');
      assert.equal(outcome.state, 'failed');
      assert.equal(outcome.error, 'RDP_CERTIFICATE_REJECTED');
      assert.equal(endpoint.applicationBytes, 0);
      assert.deepEqual(prompts, []);
      assert.deepEqual(peers, []);
      assert.equal(worker.verifiedPeer, undefined);

      const serialized = JSON.stringify({
        logs,
        environments,
        spawnargs,
        peers,
        prompts,
        states,
        failure,
        outcome,
        status: worker.state,
      });
      assert.equal(serialized.includes(sentinel), false);
      assert.equal(environments.length, 1);
      const allowedEnvironment = [
        'HOME',
        'LD_LIBRARY_PATH',
        'OPENSSL_MODULES',
        'PATH',
        'SystemRoot',
        'WINDIR',
        'WINPR_NATIVE_SSPI',
      ];
      for (const key of Object.keys(environments[0]))
        assert.ok(
          allowedEnvironment.includes(key),
          `unexpected env key ${key}`,
        );
      if (process.platform === 'win32') {
        assert.equal(
          Object.hasOwn(environments[0], 'WINPR_NATIVE_SSPI'),
          false,
        );
        assert.equal(Object.hasOwn(environments[0], 'OPENSSL_MODULES'), false);
      }
      assert.equal(spawnargs.length, 1);
      for (const argument of spawnargs[0])
        assert.ok(
          argument === workerPath ||
            /^--ipc-seqpacket-fd=[0-9]+$/.test(argument),
          `unexpected spawn argument ${argument}`,
        );
      await worker.ping();
    } finally {
      await worker.close();
      assert.deepEqual(await readdir(runtimeRoot), []);
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
      await endpoint.close();
    }
  },
);
