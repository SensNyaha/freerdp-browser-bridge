import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Kind,
  HEADER_BYTES,
  decodeHeader,
} from '../../packages/protocol/dist/index.js';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { HostPrinterClientRegistry } from '../../packages/node-bridge/dist/host-printer-clients.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { ownedPrinterCacheIo } from '../../packages/node-bridge/dist/printer-cache-io.js';
import { eventually } from '../fixtures/session-worker.mjs';
const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const script = fileURLToPath(
  new URL('../fixtures/printer-cache-worker.mjs', import.meta.url),
);
const options = {
  allow: Array.from({ length: 16 }, (_, n) => ({
    name: 'Office' + (n + 1),
    queue: 'PRIVATE-QUEUE' + (n + 1),
    driver: 'Generic',
  })),
};
const config = () => ({
  target: { host: 'synthetic.invalid' },
  auth: { username: 'synthetic', password: 'owned-fixture-only' },
  security: { protocol: 'tls' },
});
const selection = selectHostPrinters(
  {
    ...config(),
    redirection: {
      printers: options.allow.map((p) => ({ mode: 'host', name: p.name })),
    },
  },
  resolveHostPrintersPolicy(options),
);
async function actor(mode, body, holdSetupWrite = false) {
  const root = await mkdtemp(join(tmpdir(), 'bridge-bound-printer-'));
  let actualExit;
  const gate = {
    entered: Promise.withResolvers(),
    release: Promise.withResolvers(),
  };
  class SyntheticPeer extends WorkerProcess {
    spawnWorker(directory, env) {
      const child = spawn(process.execPath, [script, mode], {
        cwd: directory,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      if (holdSetupWrite) {
        const input = child.stdin;
        const held = new Writable({
          write(bytes, _encoding, done) {
            input.write(bytes, (error) => {
              if (
                !error &&
                decodeHeader(bytes.subarray(0, HEADER_BYTES)).kind ===
                  Kind.PrinterCacheSetup
              ) {
                gate.entered.resolve();
                void gate.release.promise.then(() => done());
              } else done(error);
            });
          },
          final(done) {
            input.end(done);
          },
          destroy(_error, done) {
            input.destroy();
            done();
          },
        });
        input.on('error', () => held.destroy());
        input.once('close', () => held.destroy());
        child.stdin = held;
      }
      child.once('close', (code, signal) => {
        actualExit = { code, signal };
      });
      return child;
    }
  }
  const worker = new SyntheticPeer({
    workerPath,
    runtimeRoot: root,
    ipcTransport: 'framed-pipes',
  });
  try {
    await worker.start();
    await worker.connect(config());
    await eventually(
      () => worker.verifiedPeer !== undefined || worker.state === 'failed',
    );
    return await body(worker, () => actualExit, gate);
  } finally {
    gate.release.resolve();
    await worker.close();
    assert.deepEqual(await readdir(root), []);
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
test('bound worker IO / synthetic child: 16 full BLOBs survive actual framed process retirement and a >512 KiB setup without a larger ordinary write budget', async () => {
  const registry = new HostPrinterClientRegistry(options);
  let client;
  try {
    await actor('burst', async (worker, exit) => {
      client = registry.create('owner', worker);
      assert.throws(() => registry.attach(client, 'other', worker, selection), {
        code: 'HOST_PRINTER_CACHE_REFUSED',
      });
      const session = registry.attach(client, 'owner', worker, selection);
      await session.ready;
      await worker.ping();
      assert.equal(registry.inspect(client, 'owner').bytes, 16 * 32768);
      assert.equal(registry.inspect(client, 'owner').active, true);
      await worker.close();
      assert.deepEqual(exit(), { code: 0, signal: null });
      assert.equal(await session.settled, true);
      assert.equal(registry.inspect(client, 'owner').active, false);
      assert.equal(ownedPrinterCacheIo(worker).stats().queuedBytes, 0);
    });
    await actor(
      'verify-seed',
      async (worker, exit, gate) => {
        const session = registry.attach(client, 'owner', worker, selection);
        await Promise.race([
          gate.entered.promise,
          session.ready.then(() =>
            assert.fail('setup borrow must remain held'),
          ),
        ]);
        await assert.rejects(
          worker.request(
            Kind.FileCommand,
            Kind.FileResult,
            Buffer.alloc(65536),
          ),
          { code: 'IPC_QUEUE_FULL' },
        );
        let outcome = 'pending';
        const ping = worker.ping().then(
          () => {
            outcome = 'ok';
          },
          () => {
            outcome = 'refused';
          },
        );
        await delay(15);
        assert.equal(
          outcome,
          'pending',
          'cache bytes must not consume ordinary control admission',
        );
        gate.release.resolve();
        await session.ready;
        await ping;
        assert.equal(outcome, 'ok');
        await worker.close();
        assert.deepEqual(exit(), { code: 0, signal: null });
        assert.equal(await session.settled, true);
      },
      true,
    );
  } finally {
    registry.dispose();
  }
});
test('bound worker IO / synthetic child: missing/failed/late fence, crash and caller abort taint only after actual joined child retirement', async () => {
  for (const mode of [
    'no-fence',
    'wrong-fence',
    'nonzero',
    'crash',
    'after-fence',
    'abort',
  ]) {
    const registry = new HostPrinterClientRegistry(options);
    try {
      await actor(
        mode === 'abort' ? 'verify-seed' : mode,
        async (worker, exit) => {
          const client = registry.create('owner', worker),
            session = registry.attach(client, 'owner', worker, selection);
          if (mode === 'abort') session.abort();
          await session.ready.catch(() => {});
          await worker.close();
          assert.equal(await session.settled, false);
          if (mode === 'nonzero')
            assert.deepEqual(exit(), { code: 2, signal: null });
          assert.equal(registry.inspect(client, 'owner').active, false);
          assert.equal(registry.inspect(client, 'owner').unavailable, true);
          registry.reset(client, 'owner');
        },
      );
    } finally {
      registry.dispose();
    }
  }
});
test('bound worker IO / synthetic child: unsolicited cache records cannot enter the ordinary RPC dispatcher', async () => {
  await actor('unsolicited', async (worker) => {
    await eventually(() => worker.state === 'failed');
    assert.equal(worker.verifiedPeer, undefined);
  });
});
