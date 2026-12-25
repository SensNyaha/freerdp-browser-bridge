import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import {
  Kind,
  decodeHostPrinterCacheReceipt,
} from '../../packages/protocol/dist/index.js';
import {
  NativeSessionWorker,
  SessionManager,
  WorkerProcess,
} from '../../packages/node-bridge/dist/index.js';
import { ownedPrinterCacheIo } from '../../packages/node-bridge/dist/printer-cache-io.js';
import { eventually } from '../fixtures/session-worker.mjs';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const fixtureRequested = process.env.BRIDGE_TEST_PRINTER_CACHE_FIXTURE === '1';
const capabilities = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  }),
).capabilities;
const cacheAvailable = Boolean(
  capabilities.connectCore &&
    capabilities.verifiedPeer &&
    capabilities.printerCacheControl,
);
if (fixtureRequested)
  assert.equal(
    cacheAvailable,
    true,
    'The explicitly selected test worker must link TLS and a host-printer cache backend',
  );

for (const mode of ['host', 'spool']) checkPrinterSession(mode);
function checkPrinterSession(mode) {
  test(
    `${mode} printer cache session accepts the private seed only after strict TLS identity and refuses the desktop-less peer cleanly`,
    {
      skip:
        cacheAvailable && (mode === 'host' || capabilities.browserSpool)
          ? false
          : 'Requires a worker linked with a host-printer cache backend',
      timeout: 30000,
    },
    async () => {
      if (mode === 'host' && process.platform === 'win32') {
        const broker = await stat(
          join(dirname(workerPath), 'rdp-print-broker.exe'),
        );
        assert(
          broker.isFile(),
          'The linked Windows worker requires its sibling print broker',
        );
      }
      await withRdpTlsFixture(async (endpoint) => {
        const runtimeRoot = await mkdtemp(
          join(tmpdir(), 'bridge-printer-cache-session-'),
        );
        // Managed content recovery on Windows requires a private root, including
        // after the desktop-less TLS peer forces the worker to abort.
        if (mode === 'spool' && process.platform === 'win32') {
          await rmdir(runtimeRoot);
          execFileSync(
            join(dirname(workerPath), 'rdp-runtime-directory.exe'),
            ['--create-private-directory', runtimeRoot],
            { windowsHide: true, timeout: 5000 },
          );
        }
        const principal = { id: 'printer-cache-native-fixture' };
        let native, observedWorker;

        class TrustedWorker extends WorkerProcess {
          timeline = [];
          receivedKinds = [];
          observedEvents = [];
          failures = [];
          childClose = undefined;
          spawnError = undefined;
          workerIpcFailure = false;
          preparePayloadHex = undefined;

          spawnWorker(directory, env) {
            const child = super.spawnWorker(directory, {
              ...env,
              SSL_CERT_FILE: endpoint.certificatePath,
            });
            child.once('error', (error) => {
              this.spawnError = error?.code ?? error?.name;
            });
            child.once('close', (code, signal) => {
              this.childClose = { code, signal };
            });
            let stderrWindow = '';
            child.stderr.on('data', (chunk) => {
              stderrWindow = (stderrWindow + chunk.toString('utf8')).slice(-40);
              if (stderrWindow.includes('Worker IPC failure'))
                this.workerIpcFailure = true;
            });
            return child;
          }

          nativePreparePrinterCache(...args) {
            this.timeline.push('prepare');
            return super.nativePreparePrinterCache(...args);
          }

          connect(config) {
            this.timeline.push('connect');
            return super.connect(config);
          }

          writePrinterCache(packet) {
            if (packet.kind === Kind.PrinterCacheSetup) {
              this.timeline.push('setup-write');
              this.setupPeerFingerprint = this.verifiedPeer?.fingerprint;
              this.setupBytes = packet.payload.length;
            }
            return super.writePrinterCache(packet);
          }

          request(kind, expected, payload, ...rest) {
            if (
              kind === Kind.PrinterCachePrepare ||
              kind === Kind.PrinterSpoolPrepare
            ) {
              this.prepareKind = kind;
              this.preparePayloadHex = Buffer.from(payload).toString('hex');
            }
            return super.request(kind, expected, payload, ...rest);
          }

          receive(packet) {
            this.receivedKinds.push(packet.kind);
            if (packet.kind === Kind.PrinterCacheSetupResult)
              this.setupReceipt = decodeHostPrinterCacheReceipt(packet.payload);
            return super.receive(packet);
          }

          emit(event, ...args) {
            if (
              ['verified-peer', 'state', 'failure', 'certificate'].includes(
                event,
              )
            )
              this.observedEvents.push(event);
            if (event === 'failure')
              this.failures.push(args[0]?.code ?? args[0]?.name ?? 'unknown');
            return super.emit(event, ...args);
          }
        }

        class Adapter extends NativeSessionWorker {
          lifecycle = [];

          createWorkerProcess(options) {
            observedWorker = new TrustedWorker(options);
            return observedWorker;
          }

          bindHostPrinterCache(binding) {
            this.lifecycle.push('bind');
            return super.bindHostPrinterCache(binding);
          }

          async start(...args) {
            this.lifecycle.push('start');
            try {
              return await super.start(...args);
            } catch (error) {
              this.startError = error?.code ?? error?.name;
              throw error;
            }
          }
        }

        const manager = new SessionManager({
          ...(mode === 'spool'
            ? { browserSpool: { name: 'Office', driver: 'Generic' } }
            : {}),
          hostPrinters: {
            allow: [
              {
                name: 'Office',
                queue: 'FIXTURE-QUEUE-NOT-OPENED',
                driver: 'Generic',
              },
            ],
          },
          workerFactory: (limits) => {
            native = new Adapter(
              {
                workerPath,
                runtimeRoot,
                ipcTransport: 'framed-pipes',
                heartbeatIntervalMs: 60000,
              },
              limits,
            );
            return native;
          },
        });

        try {
          const created = manager.create(
            {
              target: {
                host: 'localhost',
                port: endpoint.port,
                forceIpVersion: 4,
              },
              auth: {
                username: 'synthetic',
                password: 'owned-fixture-only',
              },
              security: { protocol: 'tls', certificatePolicy: 'strict' },
              redirection: {
                printers: [{ mode, name: 'Office' }],
              },
              timeouts: { connectMs: 8000 },
            },
            principal,
            '127.0.0.1',
          );

          await eventually(
            () =>
              observedWorker?.setupReceipt !== undefined ||
              manager.get(created.sessionId, principal).state === 'failed',
            15000,
          );
          assert.ok(
            observedWorker.setupReceipt,
            'Cache setup was not answered: ' +
              JSON.stringify({
                session: manager.get(created.sessionId, principal),
                adapterLifecycle: native.lifecycle,
                startError: native.startError,
                workerState: observedWorker.state,
                workerCapabilities: observedWorker.build?.capabilities,
                failures: observedWorker.failures,
                childClose: observedWorker.childClose,
                spawnError: observedWorker.spawnError,
                workerIpcFailure: observedWorker.workerIpcFailure,
                preparePayloadHex: observedWorker.preparePayloadHex,
                timeline: observedWorker.timeline,
                receivedKinds: observedWorker.receivedKinds,
                events: observedWorker.observedEvents,
                peer: observedWorker.verifiedPeer?.fingerprint,
                connections: endpoint.connections,
                applicationBytes: endpoint.applicationBytes,
                cache: ownedPrinterCacheIo(observedWorker)?.stats(),
              }),
          );
          assert.equal(
            observedWorker.prepareKind,
            mode === 'spool'
              ? Kind.PrinterSpoolPrepare
              : Kind.PrinterCachePrepare,
          );
          assert.deepEqual(observedWorker.setupReceipt, {
            status: 0,
            revision: 1n,
          });
          assert.equal(
            observedWorker.setupPeerFingerprint,
            endpoint.fingerprint,
          );
          assert.deepEqual(observedWorker.timeline, [
            'prepare',
            'connect',
            'setup-write',
          ]);
          assert.equal(ownedPrinterCacheIo(observedWorker).stats().ready, true);
          assert(observedWorker.setupBytes > 0);

          await eventually(
            () => manager.get(created.sessionId, principal).state === 'failed',
            12000,
          );
          assert.notEqual(
            manager.get(created.sessionId, principal).error.code,
            'RDP_CERTIFICATE_REJECTED',
          );
        } finally {
          await manager.shutdown();
          assert.deepEqual(await readdir(runtimeRoot), []);
          if (
            !resolve(runtimeRoot).startsWith(
              resolve(tmpdir()) + sep + 'bridge-printer-cache-session-',
            )
          )
            throw new Error('Invalid owned printer-cache test directory');
          await rmdir(runtimeRoot);
        }
      });
    },
  );
}
