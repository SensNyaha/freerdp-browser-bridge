import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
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
if (process.env.BRIDGE_FREERDP_SMOKE_REQUIRED === '1')
  assert.equal(
    linked,
    true,
    'FreeRDP smoke requires a linked worker built with BRIDGE_WITH_FREERDP=ON',
  );
const skip = linked
  ? false
  : 'Linked FreeRDP worker required; foundation/fake peers are not smoke evidence';

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function terminal(worker) {
  return new Promise((done) => {
    const receive = (value) => {
      if (!['failed', 'closed'].includes(value.state)) return;
      worker.off('rdp-state', receive);
      done(value);
    };
    worker.on('rdp-state', receive);
  });
}

function configuration(port, certificatePolicy) {
  return {
    target: { host: '127.0.0.1', port },
    auth: { username: 'synthetic', password: 'freerdp-smoke-only' },
    security: { protocol: 'tls', certificatePolicy },
    timeouts: { connectMs: 2500, tcpAckMs: 1000 },
  };
}

async function withSmokeWorker(run) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-freerdp-smoke-'));
  const worker = new WorkerProcess({
    workerPath,
    runtimeRoot,
    requestTimeoutMs: 4000,
    shutdownTimeoutMs: 3000,
  });
  let pid;
  let cleanupError;
  try {
    const build = await worker.start();
    pid = worker.pid;
    await run(worker, build);
  } finally {
    try {
      await worker.close();
      for (let i = 0; i < 100 && pid !== undefined && alive(pid); ++i)
        await delay(25);
      if (pid !== undefined) assert.equal(alive(pid), false);
      assert.deepEqual(await readdir(runtimeRoot), []);
    } catch (error) {
      cleanupError = error;
    }
    await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
  }
  if (cleanupError) throw cleanupError;
}

test(
  'FreeRDP smoke: linked worker starts, answers heartbeat and empties its runtime',
  { skip, timeout: 15000 },
  async () => {
    await withSmokeWorker(async (worker, build) => {
      assert.equal(build.freeRdpVersion, '3.32.1');
      assert.equal(build.targetFreeRdpVersion, '3.32.1');
      assert.equal(build.capabilities.connectCore, true);
      assert.equal(build.capabilities.rdp, false);
      assert.equal(worker.state, 'ready');
      await worker.ping();
    });
  },
);

test(
  'FreeRDP smoke: strict certificate refusal closes before application bytes',
  { skip, timeout: 20000 },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      await withSmokeWorker(async (worker) => {
        let prompted = false;
        worker.on('certificate', () => {
          prompted = true;
        });
        const outcome = terminal(worker);
        await worker.connect(configuration(endpoint.port, 'strict'));
        assert.equal((await outcome).error, 'RDP_CERTIFICATE_REJECTED');
        assert.equal(prompted, false);
        assert.equal(worker.verifiedPeer, undefined);
        assert.equal(endpoint.applicationBytes, 0);
        await worker.ping();
      });
    }),
);

test(
  'FreeRDP smoke: prompt rejection refuses without application bytes',
  { skip, timeout: 20000 },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      await withSmokeWorker(async (worker) => {
        const prompted = once(worker, 'certificate');
        const outcome = terminal(worker);
        await worker.connect(configuration(endpoint.port, 'prompt'));
        const [prompt] = await prompted;
        assert.match(prompt.fingerprint, /^sha256:[0-9a-f]{64}$/);
        assert.equal(prompt.fingerprint, endpoint.fingerprint);
        await worker.decideCertificate(prompt, false);
        assert.equal((await outcome).error, 'RDP_CERTIFICATE_REJECTED');
        assert.equal(endpoint.applicationBytes, 0);
      });
    }),
);

test(
  'FreeRDP smoke: close interrupts a pending certificate prompt with joined cleanup',
  { skip, timeout: 20000 },
  () =>
    withRdpTlsFixture(async (endpoint) => {
      await withSmokeWorker(async (worker) => {
        const prompted = once(worker, 'certificate');
        await worker.connect(configuration(endpoint.port, 'prompt'));
        const [prompt] = await prompted;
        assert.equal(prompt.fingerprint, endpoint.fingerprint);
        const started = Date.now();
        await worker.close();
        assert.equal(worker.state, 'closed');
        assert.ok(Date.now() - started < 5000);
        assert.equal(endpoint.applicationBytes, 0);
      });
    }),
);
