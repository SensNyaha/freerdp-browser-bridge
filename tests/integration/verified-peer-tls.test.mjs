import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { WorkerProcess } from '../../packages/node-bridge/dist/index.js';
import { createRdpTlsFixture } from '../fixtures/rdp-tls.mjs';
import { eventually } from '../fixtures/session-worker.mjs';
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
if (linked)
  assert.equal(
    capabilities.verifiedPeer,
    true,
    'Linked profile must implement the verified-peer observation',
  );
const packetAvailable =
  process.platform === 'linux' && existsSync(join(directory, 'rdp-ipc.node'));
if (process.env.BRIDGE_TEST_VERIFIED_PEER_RWS1 === '1')
  assert.ok(
    linked && packetAvailable,
    'Explicit RWS1 acceptance requires the linked worker and actual IPC addon',
  );
for (const carrier of ['framed-pipes', 'unix-seqpacket-rws1']) {
  for (const mode of ['strict-refusal', 'session-approval', 'strict-pki']) {
    test(
      'actual native TLS peer / owned local endpoint: ' +
        mode +
        ' / ' +
        carrier,
      {
        skip: !linked
          ? 'Linked FreeRDP worker required; foundation/fake peers are not TLS acceptance'
          : carrier === 'unix-seqpacket-rws1' && !packetAvailable
            ? 'Actual Linux IPC addon required; framed pipes do not prove RWS1 acceptance'
            : false,
        timeout: 20000,
      },
      async () => {
        const endpoint = await createRdpTlsFixture();
        const root = await mkdtemp(join(tmpdir(), 'bridge-verified-tls-'));
        // This owned child alone trusts a public temporary fixture CA. No system
        // trust changes, private-key forwarding or disabled certificate validation.
        class FixtureTrustWorker extends WorkerProcess {
          spawnWorker(directory, env) {
            return super.spawnWorker(directory, {
              ...env,
              SSL_CERT_FILE: endpoint.certificatePath,
            });
          }
        }
        const Type = mode === 'strict-pki' ? FixtureTrustWorker : WorkerProcess;
        const worker = new Type({
          workerPath,
          runtimeRoot: root,
          ipcTransport: carrier,
        });
        const peers = [],
          snapshots = [],
          prompts = [],
          terminal = [];
        worker.on('verified-peer', (peer) => {
          peers.push(peer);
          snapshots.push(worker.verifiedPeer);
        });
        worker.on('certificate', (prompt) => prompts.push(prompt));
        worker.on('rdp-state', (state) => {
          if (['failed', 'closed'].includes(state.state)) terminal.push(state);
        });
        try {
          await worker.start();
          assert.equal(worker.verifiedPeer, undefined);
          await worker.connect({
            target: {
              host: mode === 'strict-pki' ? 'localhost' : '127.0.0.1',
              port: endpoint.port,
              ...(mode === 'strict-pki' ? { forceIpVersion: 4 } : {}),
            },
            auth: { username: 'synthetic', password: 'owned-fixture-only' },
            security: {
              protocol: 'tls',
              certificatePolicy:
                mode === 'session-approval' ? 'prompt' : 'strict',
            },
            timeouts: { connectMs: 1500 },
          });
          if (mode === 'session-approval') {
            await eventually(() => prompts.length === 1);
            assert.equal(worker.verifiedPeer, undefined);
            assert.equal(prompts[0].fingerprint, endpoint.fingerprint);
            await worker.decideCertificate(prompts[0], true);
          }
          await eventually(() => terminal.length === 1);
          assert.equal(worker.verifiedPeer, undefined);
          if (mode === 'strict-refusal') {
            assert.equal(terminal[0].error, 'RDP_CERTIFICATE_REJECTED');
            assert.deepEqual(peers, []);
            assert.deepEqual(prompts, []);
            assert.equal(endpoint.applicationBytes, 0);
          } else {
            assert.equal(terminal[0].error, 'RDP_CONNECT_TIMEOUT');
            const expected = {
              port: endpoint.port,
              fingerprint: endpoint.fingerprint,
              untrusted: mode === 'session-approval',
              hostnameMismatch: mode === 'session-approval',
            };
            assert.deepEqual(peers, [expected]);
            assert.deepEqual(snapshots, [expected]);
            assert.ok(Object.isFrozen(peers[0]));
            assert.equal(prompts.length, mode === 'session-approval' ? 1 : 0);
            assert.ok(endpoint.applicationBytes > 0);
          }
          await worker.ping();
        } finally {
          await worker.close();
          assert.equal(worker.verifiedPeer, undefined);
          assert.deepEqual(await readdir(root), []);
          await rm(root, { recursive: true, force: true, maxRetries: 3 });
          await endpoint.close();
        }
      },
    );
  }
}
