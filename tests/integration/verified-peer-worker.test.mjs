import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { eventually } from '../fixtures/session-worker.mjs';
const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const fixture = fileURLToPath(
  new URL('../fixtures/verified-peer-worker.mjs', import.meta.url),
);
const fingerprint =
  'sha256:000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
const config = (policy = 'strict') => ({
  target: { host: 'synthetic.invalid', port: 3389 },
  auth: { username: 'synthetic', password: 'owned-fixture-only' },
  security: { protocol: 'tls', certificatePolicy: policy },
});
async function run(mode, body) {
  const root = await mkdtemp(join(tmpdir(), 'bridge-verified-peer-'));
  class Peer extends WorkerProcess {
    spawnWorker(directory, env) {
      return spawn(process.execPath, [fixture, mode], {
        cwd: directory,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }
  }
  const worker = new Peer({
    workerPath,
    runtimeRoot: root,
    ipcTransport: 'framed-pipes',
  });
  const observations = [];
  worker.on('verified-peer', (peer) => observations.push(peer));
  try {
    await body(worker, observations);
  } finally {
    await worker.close();
    assert.deepEqual(await readdir(root), []);
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
test('framed host port audit projects one report and refuses unsolicited, duplicate and wrong-class records', async () => {
  for (const [mode, count, failed] of [
    ['port-audit', 1, false],
    ['port-audit-v2', 1, false],
    ['port-duplicate', 1, true],
    ['port-wrong-class', 0, true],
    ['port-unrequested', 0, true],
    ['port-legacy', 0, false],
  ]) {
    await run(mode, async (worker) => {
      const observed = [];
      const states = [];
      worker.on('host-port-activity', (summary) => observed.push(summary));
      worker.on('rdp-state', (state) => states.push(state.state));
      await worker.start();
      const connecting = worker.connect(config(), {
        serial: [{ name: 'COM1', path: '/dev/synthetic' }],
        ...(mode !== 'port-unrequested' ? { audit: true } : {}),
      });
      if (failed) {
        await connecting.catch(() => {});
        await eventually(() => worker.state === 'failed');
      } else {
        await connecting;
        await eventually(() => states.includes('closed'));
        await worker.ping();
      }
      assert.equal(observed.length, count, mode);
      if (count)
        assert.deepEqual(observed[0].serial, {
          opened: 1,
          used: 1,
          closed: 1,
          retiredOnIoError: mode === 'port-audit-v2' ? 1 : 0,
          ...(mode === 'port-audit-v2' ? { cancelledIo: 1 } : {}),
        });
    });
  }
});

test('fake verified peer: PKI or exact session approval produces one immutable active observation; legacy has no identity', async () => {
  for (const mode of ['pki', 'session', 'legacy-clean'])
    await run(mode, async (worker, seen) => {
      await worker.start();
      assert.equal(worker.verifiedPeer, undefined);
      const prompted =
        mode === 'session' ? once(worker, 'certificate') : undefined;
      await worker.connect(config(mode === 'session' ? 'prompt' : 'strict'));
      if (prompted) {
        const [prompt] = await prompted;
        await worker.decideCertificate(
          { ...prompt, untrusted: false, hostnameMismatch: false },
          true,
        );
      }
      await eventually(
        () =>
          seen.length === (mode === 'legacy-clean' ? 0 : 1) &&
          (mode !== 'legacy-clean' || worker.state === 'ready'),
      );
      if (mode === 'legacy-clean') assert.equal(worker.verifiedPeer, undefined);
      else {
        const expected = {
          port: 3389,
          fingerprint,
          untrusted: mode === 'session',
          hostnameMismatch: mode === 'session',
        };
        assert.deepEqual(worker.verifiedPeer, expected);
        assert.deepEqual(seen, [expected]);
        assert.ok(Object.isFrozen(worker.verifiedPeer));
        assert.ok(Object.isFrozen(seen[0]));
        assert.notEqual(worker.verifiedPeer, worker.verifiedPeer);
      }
      await worker.ping();
      await worker.close();
      assert.equal(worker.verifiedPeer, undefined);
    });
});
test('fake verified peer: wrong provenance, scope, order, flags or acknowledgement cannot create reusable identity', async () => {
  for (const mode of [
    'wrong-port',
    'wrong-fingerprint',
    'wrong-flags',
    'unapproved',
    'duplicate',
    'preconnect',
    'late',
    'connected-without',
    'legacy-event',
    'invalid-schema',
    'wrong-request',
    'strict-prompt',
    'refused-then-peer',
    'pki-while-prompt',
    'approved-but-pki',
  ])
    await run(mode, async (worker, seen) => {
      if (mode === 'preconnect') {
        await worker.start().catch(() => {});
        await eventually(() => worker.state === 'failed');
        assert.equal(worker.verifiedPeer, undefined);
        assert.deepEqual(seen, []);
        return;
      }
      await worker.start();
      const decisions = [
        'wrong-fingerprint',
        'wrong-flags',
        'refused-then-peer',
        'approved-but-pki',
      ];
      const prompted = decisions.includes(mode)
        ? once(worker, 'certificate')
        : undefined;
      await worker
        .connect(
          config(
            decisions.includes(mode) || mode === 'pki-while-prompt'
              ? 'prompt'
              : 'strict',
          ),
        )
        .catch(() => {});
      if (prompted) {
        const [prompt] = await prompted;
        await worker
          .decideCertificate(prompt, mode !== 'refused-then-peer')
          .catch(() => {});
      }
      await eventually(() => worker.state === 'failed');
      assert.equal(worker.verifiedPeer, undefined);
      assert.equal(seen.length, mode === 'duplicate' ? 1 : 0);
    });
});
test('fake verified peer: joined close hides late valid observations and refuses post-terminal identity', async () => {
  for (const mode of ['closing-late', 'closing-session', 'closing-terminal'])
    await run(mode, async (worker, seen) => {
      await worker.start();
      const prompted =
        mode === 'closing-session' ? once(worker, 'certificate') : undefined;
      await worker.connect(
        config(mode === 'closing-session' ? 'prompt' : 'strict'),
      );
      if (prompted) {
        const [prompt] = await prompted;
        await worker.decideCertificate(prompt, true);
      }
      assert.equal(worker.verifiedPeer, undefined);
      await worker.close();
      assert.equal(
        worker.state,
        mode === 'closing-terminal' ? 'failed' : 'closed',
      );
      assert.equal(worker.verifiedPeer, undefined);
      assert.deepEqual(seen, []);
    });
});
