import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { withRdpTlsFixture } from '../fixtures/rdp-tls.mjs';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const nativeCapabilities = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], {
    encoding: 'utf8',
    windowsHide: true,
  }),
).capabilities;
const linked = Boolean(nativeCapabilities.connectCore);

test(
  'linked worker: restricted-admin password and NT hash reach TLS peer, reject an untrusted certificate and keep secrets off argv/env/logs',
  {
    skip: !linked || !nativeCapabilities.rdpRestrictedAdmin,
    timeout: 30000,
  },
  async () => {
    await withRdpTlsFixture(
      async (endpoint) => {
        const scenarios = [
          {
            secrets: ['restricted-password-sentinel'],
            auth: {
              username: 'restricted-user',
              domain: 'EXAMPLE',
              mode: 'restricted-admin',
              password: 'restricted-password-sentinel',
            },
          },
          {
            secrets: ['0123456789abcdef0123456789abcdef'],
            auth: {
              username: 'restricted-user',
              domain: 'EXAMPLE',
              mode: 'restricted-admin',
              passwordHash: '0123456789abcdef0123456789abcdef',
            },
          },
        ];
        for (const scenario of scenarios) {
          const before = endpoint.connections;
          const runtimeRoot = await mkdtemp(
            join(tmpdir(), 'bridge-restricted-admin-'),
          );
          const logs = [];
          const environments = [];
          const spawnargs = [];
          class CapturingWorker extends WorkerProcess {
            spawnWorker(directory, env) {
              environments.push(env);
              const child = super.spawnWorker(directory, env);
              spawnargs.push(child.spawnargs);
              return child;
            }
          }
          const worker = new CapturingWorker({
            workerPath,
            runtimeRoot,
            onFreeRdpLog(entry) {
              logs.push(entry);
            },
          });
          const prompts = [];
          const peers = [];
          const states = [];
          let outcome;
          const settled = new Promise((done) => {
            worker.on('rdp-state', (value) => {
              states.push(value.state);
              if (['failed', 'closed'].includes(value.state)) {
                outcome = value;
                done(value);
              }
            });
          });
          worker.on('certificate', (prompt) => prompts.push(prompt));
          worker.on('verified-peer', (peer) => peers.push(peer));
          try {
            await worker.start({ restrictedAdmin: true });
            await worker.connect(
              {
                target: { host: '127.0.0.1', port: endpoint.port },
                auth: scenario.auth,
                security: { protocol: 'auto', certificatePolicy: 'strict' },
                timeouts: { connectMs: 2000 },
                diagnostics: { freeRdpLogLevel: 'TRACE' },
              },
              undefined,
              { restrictedAdmin: true },
            );
            await settled;
            assert.equal(outcome.error, 'RDP_CERTIFICATE_REJECTED');
            assert.equal(prompts.length, 0);
            assert.deepEqual(peers, []);
            assert.equal(worker.verifiedPeer, undefined);
            assert.ok(endpoint.connections > before);
            assert.equal(endpoint.applicationBytes, 0);
            assert.equal(spawnargs.length, 1);
            assert.ok(
              spawnargs[0].every(
                (arg) =>
                  arg === workerPath || /^--ipc-seqpacket-fd=[0-9]+$/.test(arg),
              ),
            );
            if (process.platform === 'win32') {
              assert.equal(environments[0].WINPR_NATIVE_SSPI, '0');
              assert.equal(
                environments[0].OPENSSL_MODULES,
                dirname(workerPath),
              );
            }
            const serialized = JSON.stringify({
              logs,
              environments,
              spawnargs,
              outcome,
              states,
            });
            for (const secret of scenario.secrets)
              assert.equal(serialized.includes(secret), false);
            await worker.ping();
          } finally {
            await worker.close();
            assert.deepEqual(await readdir(runtimeRoot), []);
            await rm(runtimeRoot, {
              recursive: true,
              force: true,
              maxRetries: 3,
            });
          }
        }
      },
      '127.0.0.1',
      0,
      { restrictedAdmin: true },
    );
  },
);
