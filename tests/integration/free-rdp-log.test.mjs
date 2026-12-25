import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import {
  NativeSessionWorker,
  SessionManager,
  WorkerProcess,
} from '../../packages/node-bridge/dist/index.js';
import { createRdpTlsFixture } from '../fixtures/rdp-tls.mjs';
import { eventually } from '../fixtures/session-worker.mjs';

const workerPath = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);
const fixture = fileURLToPath(
  new URL('../fixtures/free-rdp-log-worker.mjs', import.meta.url),
);
const nativeCapabilities = JSON.parse(
  execFileSync(workerPath, ['--capabilities'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  }),
).capabilities;
const linked = Boolean(nativeCapabilities.connectCore);
if (linked) assert.equal(nativeCapabilities.freeRdpLogging, true);

const connection = (diagnostics) => ({
  target: { host: '127.0.0.1', port: 3389 },
  auth: { username: 'synthetic', password: 'synthetic-LOG-SECRET' },
  security: { protocol: 'tls', certificatePolicy: 'strict' },
  ...(diagnostics === undefined ? {} : { diagnostics }),
});

const expectedLogs = [
  { level: 'INFO', text: 'first line' },
  { level: 'WARN', text: 'x'.repeat(512) },
  { level: 'TRACE', text: 'after overlong' },
  { level: 'INFO', text: 'throw sink' },
  { level: 'INFO', text: 'split across chunks' },
  { level: 'FATAL', text: 'final' },
];

async function withLogWorker(mode, options, body) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-free-rdp-log-'));
  class Fake extends WorkerProcess {
    spawnWorker(directory, env) {
      return spawn(process.execPath, [fixture, mode], {
        cwd: directory,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }
  }
  const worker = new Fake({
    workerPath,
    runtimeRoot,
    ipcTransport: 'framed-pipes',
    ...options,
  });
  try {
    await body(worker);
  } finally {
    await worker.close();
    assert.deepEqual(await readdir(runtimeRoot), []);
    await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
  }
}

test('free RDP worker log option rejects non-function sinks before spawn', () => {
  assert.throws(
    () =>
      new WorkerProcess({
        workerPath,
        runtimeRoot: resolve('build'),
        onFreeRdpLog: 'not-a-function',
      }),
    (error) => error.code === 'INVALID_OPTIONS',
  );
});

test(
  'fake worker: capability-gated schema 20 accepts logging and forwards bounded parsed stderr lines',
  { timeout: 15000 },
  async () => {
    const logs = [];
    const events = [];
    await withLogWorker(
      'logs',
      {
        onFreeRdpLog(entry) {
          logs.push(entry);
          if (entry.text === 'throw sink') throw new Error('sink failure');
        },
      },
      async (worker) => {
        worker.on('free-rdp-log', (entry) => events.push(entry));
        await worker.start();
        assert.equal(worker.build.capabilities.freeRdpLogging, true);
        await worker.connect(
          connection({
            freeRdpLogLevel: 'TRACE',
            freeRdpLogFilters: ['com.freerdp.*:DEBUG'],
          }),
        );
        await eventually(() => logs.length === expectedLogs.length);
        assert.deepEqual(
          logs.map((entry) => ({ level: entry.level, text: entry.text })),
          expectedLogs,
        );
        assert.deepEqual(events, logs);
        assert.ok(logs.every((entry) => Object.isFrozen(entry)));
        assert.ok(!JSON.stringify(logs).includes('SENTINEL'));
        assert.ok(!JSON.stringify(logs).includes('synthetic-LOG-SECRET'));
        await worker.ping();
      },
    );
  },
);

test(
  'fake worker: diagnostics require the freeRdpLogging capability and are omitted when ineffective',
  { timeout: 15000 },
  async () => {
    await withLogWorker('legacy', {}, async (worker) => {
      await worker.start();
      assert.equal(worker.build.capabilities.freeRdpLogging, undefined);
      for (const diagnostics of [
        { freeRdpLogLevel: 'DEBUG' },
        { freeRdpLogLevel: 'OFF' },
        { freeRdpLogFilters: ['*:TRACE'] },
      ])
        await assert.rejects(worker.connect(connection(diagnostics)), {
          code: 'RDP_SETTING_NOT_IMPLEMENTED',
        });
      await worker.ping();
      await worker.connect(connection({ freeRdpLogFilters: [] }));
    });
  },
);

test(
  'session manager: FreeRDP log sink entries are session-tagged, validated and isolated from sink faults',
  { timeout: 15000 },
  async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-log-sink-'));
    const entries = [];
    class Adapter extends NativeSessionWorker {
      createWorkerProcess(options) {
        class Fake extends WorkerProcess {
          spawnWorker(directory, env) {
            return spawn(process.execPath, [fixture, 'logs'], {
              cwd: directory,
              env,
              windowsHide: true,
              stdio: ['pipe', 'pipe', 'pipe'],
            });
          }
        }
        return new Fake(options);
      }
    }
    const manager = new SessionManager({
      onFreeRdpLog(entry) {
        entries.push(entry);
        if (entry.text === 'throw sink') throw new Error('host sink failure');
      },
      workerFactory: () =>
        new Adapter({
          workerPath,
          runtimeRoot,
          ipcTransport: 'framed-pipes',
        }),
    });
    try {
      assert.throws(
        () => new SessionManager({ onFreeRdpLog: 'invalid' }),
        /Invalid FreeRDP log sink/,
      );
      const created = manager.create(
        connection({ freeRdpLogLevel: 'DEBUG' }),
        { id: 'synthetic-owner' },
        '127.0.0.1',
      );
      await eventually(() => entries.length === expectedLogs.length);
      assert.deepEqual(
        entries.map((entry) => ({
          sessionId: entry.sessionId,
          level: entry.level,
          text: entry.text,
        })),
        expectedLogs.map((entry) => ({
          sessionId: created.sessionId,
          ...entry,
        })),
      );
      assert.ok(entries.every((entry) => Object.isFrozen(entry)));
      assert.ok(!entries.some((entry) => entry.sessionId === undefined));
      await eventually(
        () =>
          manager.get(created.sessionId, { id: 'synthetic-owner' }).state ===
          'connected',
      );
    } finally {
      await manager.shutdown();
      assert.deepEqual(await readdir(runtimeRoot), []);
      await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);

async function runTlsAttempt(endpoint, diagnostics, collect) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-live-rdp-log-'));
  const worker = new WorkerProcess({
    workerPath,
    runtimeRoot,
    onFreeRdpLog(entry) {
      collect(entry);
    },
  });
  try {
    await worker.start();
    const prompted = once(worker, 'certificate');
    const terminal = new Promise((done) => {
      const receive = (value) => {
        if (['failed', 'closed'].includes(value.state)) {
          worker.off('rdp-state', receive);
          done(value);
        }
      };
      worker.on('rdp-state', receive);
    });
    await worker.connect({
      target: { host: '127.0.0.1', port: endpoint.port },
      auth: { username: 'synthetic', password: 'synthetic-LIVE-LOG-SECRET' },
      security: { protocol: 'tls', certificatePolicy: 'prompt' },
      timeouts: { connectMs: 3000 },
      ...(diagnostics === undefined ? {} : { diagnostics }),
    });
    const [prompt] = await prompted;
    await worker.decideCertificate(prompt, false);
    const outcome = await terminal;
    assert.equal(outcome.error, 'RDP_CERTIFICATE_REJECTED');
    return outcome;
  } finally {
    await worker.close();
    assert.deepEqual(await readdir(runtimeRoot), []);
    await rm(runtimeRoot, { recursive: true, force: true, maxRetries: 3 });
  }
}

test(
  'linked worker: schema 20 FreeRDP logging, filters, redaction and default-off behavior use actual pinned SDK',
  {
    skip: !linked || !nativeCapabilities.freeRdpLogging,
    timeout: 45000,
  },
  async () => {
    const endpoint = await createRdpTlsFixture();
    try {
      const logs = [];
      await runTlsAttempt(endpoint, { freeRdpLogLevel: 'TRACE' }, (entry) =>
        logs.push(entry),
      );
      assert.ok(logs.length > 0, 'TRACE logging must emit bounded records');
      const serialized = JSON.stringify(logs);
      assert.ok(!serialized.includes('synthetic-LIVE-LOG-SECRET'));
      assert.ok(!serialized.includes('synthetic-PASSWORD'));
      for (const entry of logs) {
        assert.ok(Object.isFrozen(entry));
        assert.ok(
          ['FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'].includes(
            entry.level,
          ),
        );
        assert.ok(entry.text.length <= 512);
        assert.match(entry.text, /^[\x20-\x7e]*$/);
      }

      const filtered = [];
      await runTlsAttempt(
        endpoint,
        { freeRdpLogLevel: 'OFF', freeRdpLogFilters: ['com.freerdp.*:TRACE'] },
        (entry) => filtered.push(entry),
      );
      assert.ok(
        filtered.length > 0,
        'matching filter must enable named loggers',
      );

      const unmatched = [];
      await runTlsAttempt(
        endpoint,
        {
          freeRdpLogLevel: 'OFF',
          freeRdpLogFilters: ['no.such.logger:TRACE'],
        },
        (entry) => unmatched.push(entry),
      );
      assert.deepEqual(unmatched, []);

      const off = [];
      await runTlsAttempt(endpoint, undefined, (entry) => off.push(entry));
      assert.deepEqual(off, []);
    } finally {
      await endpoint.close();
    }
  },
);
