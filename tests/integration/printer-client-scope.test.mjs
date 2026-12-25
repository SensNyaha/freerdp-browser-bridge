import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { HostPrinterClientRegistry } from '../../packages/node-bridge/dist/host-printer-clients.js';
import { verifiedWorkerScope } from '../../packages/node-bridge/dist/worker-peer-scope.js';
import {
  resolveHostPrintersPolicy,
  selectHostPrinters,
} from '../../packages/node-bridge/dist/host-printers.js';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';
import { eventually } from '../fixtures/session-worker.mjs';
import {
  Kind,
  decodeHostPrinterCacheSetup,
  decodeHostPrinterCacheReceipt,
  encodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import { printerCacheEvent } from '../fixtures/host-printer-cache.mjs';
const actualExits = new WeakMap();
const directory = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
);
const workerPath = join(
  directory,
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
if (linked) assert.equal(capabilities.verifiedPeer, true);
const packet =
  process.platform === 'linux' && existsSync(join(directory, 'rdp-ipc.node'));
if (process.env.BRIDGE_TEST_PRINTER_CLIENT_RWS1 === '1')
  assert.ok(
    linked && packet,
    'Explicit scope acceptance requires the linked worker and actual Linux IPC addon',
  );
const options = () => ({
  allow: [{ name: 'Office', queue: 'PRIVATE-NOT-OPENED', driver: 'Generic' }],
});
const selection = () =>
  selectHostPrinters(
    {
      target: { host: 'unused.invalid' },
      auth: {},
      redirection: { printers: [{ mode: 'host', name: 'Office' }] },
    },
    resolveHostPrintersPolicy(options()),
  );
// Scope/retirement integration only. No cache setup, SDK printing or OS job is
// sent to these TLS workers; the production printer handshake is still gated.
const noIo = {
  read: async () => assert.fail('cache IO is intentionally not started'),
  write: async () => assert.fail('cache IO is intentionally not started'),
};
const unavailable = { code: 'HOST_PRINTER_CACHE_UNAVAILABLE' },
  refused = { code: 'HOST_PRINTER_CACHE_REFUSED' };
async function actor(endpoint, carrier, patch, body, mutate = false) {
  const root = await mkdtemp(join(tmpdir(), 'bridge-printer-scope-'));
  class TestTrust extends WorkerProcess {
    spawnWorker(directory, env) {
      const child = super.spawnWorker(directory, {
        ...env,
        SSL_CERT_FILE: endpoint.certificatePath,
      });
      child.once('close', (code, signal) =>
        actualExits.set(this, { code, signal }),
      );
      return child;
    }
    writePrinterCache(packet) {
      if (packet.kind === Kind.PrinterCacheSetup)
        this.cacheSetupWriteBytes = packet.payload.length;
      return super.writePrinterCache(packet);
    }
    receive(packet) {
      if (packet.kind === Kind.PrinterCacheSetupResult)
        this.cacheSetupReceipt = decodeHostPrinterCacheReceipt(packet.payload);
      return super.receive(packet);
    }
  }
  const worker = new TestTrust({
    workerPath,
    runtimeRoot: root,
    ipcTransport: carrier,
  });
  try {
    await worker.start();
    assert.equal(verifiedWorkerScope(worker), undefined);
    const config = {
      target: { host: 'localhost', port: endpoint.port, forceIpVersion: 4 },
      auth: {
        username: 'synthetic',
        domain: 'DOMAIN',
        password: 'owned-fixture-only',
      },
      security: { protocol: 'tls', certificatePolicy: 'strict' },
      timeouts: { connectMs: 5000 },
      ...patch,
    };
    const connected = worker.connect(config);
    if (mutate) {
      config.target.host = 'caller-mutated.invalid';
      config.auth.username = 'caller-mutated';
      config.auth.password = 'changed-after-call';
    }
    await connected;
    await eventually(() => verifiedWorkerScope(worker) !== undefined);
    assert.equal(worker.verifiedPeer.fingerprint, endpoint.fingerprint);
    return await body(worker);
  } finally {
    await worker.close();
    assert.equal(verifiedWorkerScope(worker), undefined);
    assert.equal(worker.verifiedPeer, undefined);
    assert.deepEqual(await readdir(root), []);
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
for (const carrier of ['framed-pipes', 'unix-seqpacket-rws1']) {
  const profile = {
    skip: !linked
      ? 'Actual linked TLS worker required; simulated issuers do not prove native provenance'
      : carrier === 'unix-seqpacket-rws1' && !packet
        ? 'Actual Linux packet addon required; framed pipes are not RWS1 acceptance'
        : false,
    timeout: 30000,
  };
  test(
    'bound cache / actual owned TLS and native unavailable reply, synthetic cache priming: full seed crosses the owned carrier and joins failure / ' +
      carrier,
    profile,
    async () => {
      const policyOptions = {
        allow: Array.from({ length: 16 }, (_, n) => ({
          name: 'Office' + (n + 1),
          queue: 'PRIVATE-NOT-OPENED' + n,
          driver: 'Generic',
        })),
      };
      const selected = selectHostPrinters(
        {
          target: { host: 'unused.invalid' },
          auth: {},
          redirection: {
            printers: policyOptions.allow.map((p) => ({
              mode: 'host',
              name: p.name,
            })),
          },
        },
        resolveHostPrintersPolicy(policyOptions),
      );
      const registry = new HostPrinterClientRegistry(policyOptions);
      let client, priming;
      try {
        await withRdpTlsFixture(async (endpoint) => {
          await actor(endpoint, carrier, {}, async (worker) => {
            client = registry.create('owner', worker);
            const queue = [];
            let revision;
            // Synthetic cache-protocol seeding, not native SDK/OS printing. Its
            // IO is synchronous and the real worker is joined before exited().
            priming = registry.begin(client, 'owner', worker, selected, 1n, {
              read: async () => {
                assert(queue.length);
                return queue.shift();
              },
              write: async (packet) => {
                if (packet.kind === Kind.PrinterCacheSetup) {
                  revision = decodeHostPrinterCacheSetup(packet.payload).seed
                    .revision;
                  queue.push({
                    kind: Kind.PrinterCacheSetupResult,
                    requestId: packet.requestId,
                    payload: encodeHostPrinterCacheReceipt(0, revision),
                  });
                } else {
                  const receipt = decodeHostPrinterCacheReceipt(
                    packet.payload,
                    1,
                  );
                  assert.equal(receipt.status, 0);
                  assert.equal(receipt.revision, revision + 1n);
                  revision = receipt.revision;
                }
              },
            });
            await priming.start();
            for (let n = 0; n < 16; n++) {
              queue.push({
                kind: Kind.PrinterCacheEvent,
                requestId: BigInt(n + 1),
                payload: printerCacheEvent('update', {
                  name: 'Office' + (n + 1),
                  config: Buffer.alloc(32768, n + 1),
                }),
              });
              await priming.next();
            }
            queue.push({
              kind: Kind.PrinterCacheFence,
              requestId: 16n,
              payload: encodeHostPrinterCacheReceipt(0, revision),
            });
            await priming.next();
            await worker.close();
            assert.deepEqual(actualExits.get(worker), {
              code: 0,
              signal: null,
            });
            assert.equal(priming.exited(0), true);
          });
          await actor(endpoint, carrier, {}, async (worker) => {
            const session = registry.attach(client, 'owner', worker, selected);
            await assert.rejects(session.ready, {
              code: 'HOST_PRINTER_CACHE_UNAVAILABLE',
            });
            await worker.close();
            assert.equal(await session.settled, false);
            assert(worker.cacheSetupWriteBytes > 524288);
            // This actual native reply proves the full frame was received and
            // decoded; a local writer refusal cannot satisfy this assertion.
            assert.deepEqual(worker.cacheSetupReceipt, {
              status: 1,
              revision: 0n,
            });
            const stats = registry.inspect(client, 'owner');
            assert.equal(stats.active, false);
            assert.equal(stats.seedBytes, 0);
            assert.equal(stats.unavailable, true);
          });
        });
      } finally {
        priming?.abort();
        registry.dispose();
      }
    },
  );
  test(
    'printer client scope / actual owned TLS, cache IO not started: same applied route/account survives a distinct worker and caller mutation / ' +
      carrier,
    profile,
    async () => {
      const registry = new HostPrinterClientRegistry(options());
      let client, old, session;
      try {
        assert.throws(() => registry.create('owner', {}), unavailable);
        await withRdpTlsFixture(async (endpoint) => {
          await actor(
            endpoint,
            carrier,
            {},
            async (worker) => {
              old = worker;
              client = registry.create('owner', worker);
            },
            true,
          );
          assert.throws(
            () => registry.begin(client, 'owner', old, selection(), 1n, noIo),
            unavailable,
          );
          await actor(
            endpoint,
            carrier,
            {
              target: {
                host: 'LOCALHOST',
                port: endpoint.port,
                forceIpVersion: 4,
              },
              auth: {
                username: 'synthetic',
                domain: 'DOMAIN',
                password: 'rotated-owned-fixture',
              },
            },
            async (worker) => {
              session = registry.begin(
                client,
                'owner',
                worker,
                selection(),
                1n,
                noIo,
              );
              assert.equal(registry.inspect(client, 'owner').active, true);
              session.abort();
              assert.throws(() => registry.reset(client, 'owner'), {
                code: 'HOST_PRINTER_CACHE_BUSY',
              });
              await worker.close();
              session.exited(-1);
              registry.reset(client, 'owner');
              assert.equal(
                registry.inspect(client, 'owner').unavailable,
                false,
              );
            },
          );
        });
      } finally {
        session?.abort();
        session?.exited(-1);
        registry.dispose();
      }
    },
  );
  test(
    'printer client scope / actual owned TLS, cache IO not started: configured account/trust and worker identity cannot be substituted / ' +
      carrier,
    profile,
    async () => {
      const registry = new HostPrinterClientRegistry(options());
      let client;
      try {
        await withRdpTlsFixture(async (endpoint) => {
          await actor(endpoint, carrier, {}, async (worker) => {
            client = registry.create('owner', worker);
          });
          const variants = [
            {
              auth: {
                username: 'foreign',
                domain: 'DOMAIN',
                password: 'owned-fixture-only',
              },
            },
            {
              auth: {
                username: 'synthetic',
                domain: 'FOREIGN',
                password: 'owned-fixture-only',
              },
            },
            { security: { protocol: 'tls', certificatePolicy: 'prompt' } },
          ];
          for (const patch of variants)
            await actor(endpoint, carrier, patch, async (worker) => {
              assert.throws(
                () =>
                  registry.begin(
                    client,
                    'owner',
                    worker,
                    selection(),
                    1n,
                    noIo,
                  ),
                refused,
              );
              assert.throws(
                () =>
                  registry.begin(
                    client,
                    'foreign-owner',
                    worker,
                    selection(),
                    1n,
                    noIo,
                  ),
                refused,
              );
              assert.throws(
                () =>
                  registry.begin(
                    client,
                    'owner',
                    Object.create(worker),
                    selection(),
                    1n,
                    noIo,
                  ),
                unavailable,
              );
              assert.equal(registry.inspect(client, 'owner').bytes, 0);
              assert.equal(registry.inspect(client, 'owner').active, false);
            });
        });
      } finally {
        registry.dispose();
      }
    },
  );
  test(
    'printer client scope / actual owned TLS, cache IO not started: certificate rotation on the same port cannot reuse or reset into an old scope / ' +
      carrier,
    profile,
    async () => {
      const registry = new HostPrinterClientRegistry(options());
      let client, port, fingerprint;
      try {
        await withRdpTlsFixture(async (endpoint) => {
          port = endpoint.port;
          fingerprint = endpoint.fingerprint;
          await actor(endpoint, carrier, {}, async (worker) => {
            client = registry.create('owner', worker);
          });
        });
        await withRdpTlsFixture(
          async (endpoint) => {
            assert.equal(endpoint.port, port);
            assert.notEqual(endpoint.fingerprint, fingerprint);
            await actor(endpoint, carrier, {}, async (worker) => {
              assert.throws(
                () =>
                  registry.begin(
                    client,
                    'owner',
                    worker,
                    selection(),
                    1n,
                    noIo,
                  ),
                refused,
              );
              registry.reset(client, 'owner');
              assert.throws(
                () =>
                  registry.begin(
                    client,
                    'owner',
                    worker,
                    selection(),
                    1n,
                    noIo,
                  ),
                refused,
              );
              const independent = registry.create('owner', worker);
              assert.notEqual(independent, client);
              registry.close(independent, 'owner');
            });
          },
          '127.0.0.1',
          port,
        );
      } finally {
        registry.dispose();
      }
    },
  );
}
