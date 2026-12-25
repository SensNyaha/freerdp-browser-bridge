import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSessionServer } from '../../apps/bridge-api/dist/session-server.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SessionManager,
  NativeSessionWorker,
  WorkerProcess,
} from '../../packages/node-bridge/dist/index.js';
import { FakeSessionWorker, eventually } from '../fixtures/session-worker.mjs';
const { WebSocket } = createRequire(
  new URL('../../apps/bridge-api/package.json', import.meta.url),
)('ws');
const policy = {
  name: 'Virtual',
  driver: 'Generic',
  maxJobBytes: 8,
  maxTotalBytes: 12,
};
const config = {
  target: { host: 'synthetic.invalid' },
  auth: {},
  redirection: { printers: [{ mode: 'spool' }] },
};
const owner = { id: 'a' };
const body = Buffer.of(0xff, 0, 1, 7);
class Printer extends FakeSessionWorker {
  commands = [];
  bindHostPrinterCache(binding) {
    assert.equal(binding.spool, true);
  }
  onPrinterJob(listener) {
    this.on('job', listener);
    return () => this.off('job', listener);
  }
  async fileCommand(command) {
    const { operation, id, argument } = command;
    this.commands.push(operation);
    assert.equal(id, 17n);
    const data = operation === 'read' ? Buffer.from(body) : Buffer.alloc(0);
    return {
      operation,
      id,
      argument,
      status: 'ok',
      flags: 0,
      value: BigInt(operation === 'open-spool' ? body.length : data.length),
      data,
    };
  }
}
const job = { sequence: 1, nativeId: 17n, size: body.length };
test('virtual printer deployment configuration rejects untrusted queue overrides and accessors', () => {
  let called = false;
  for (const browserSpool of [
    { ...policy, queue: 'Other' },
    { ...policy, allow: [] },
    {
      ...policy,
      get driver() {
        called = true;
        return 'Other';
      },
    },
    { ...policy, maxTotalBytes: 1 },
  ])
    assert.throws(() => new SessionManager({ browserSpool }));
  assert.equal(called, false);
});
test('spool policy isolates aliases, enforces one transaction and rejects duplicate or oversized events (fake worker)', async () => {
  for (const invalid of [
    { ...job, sequence: 2 },
    { ...job, sequence: 3, nativeId: 18n },
    { ...job, sequence: 2, nativeId: 18n, size: 9 },
  ]) {
    const worker = new Printer();
    const manager = new SessionManager({
      browserSpool: policy,
      workerFactory: () => worker,
    });
    try {
      for (const printers of [
        [{ mode: 'spool', name: 'Other' }],
        [{ mode: 'spool', driver: 'Other' }],
        [{ mode: 'spool' }, { mode: 'spool' }],
      ]) {
        assert.throws(() =>
          manager.create(
            { ...config, redirection: { printers } },
            owner,
            '127.0.0.1',
          ),
        );
      }
      const { sessionId: id } = manager.create(config, owner, '127.0.0.1');
      await eventually(() => manager.get(id, owner).state === 'connected');
      worker.emit('job', job);
      const [{ jobId }] = manager.listPrintJobs(id, owner);
      assert.throws(() => manager.files(id, owner), {
        code: 'FILES_NOT_IMPLEMENTED',
      });
      const download = await manager.downloadPrintJob(id, owner, jobId);
      await assert.rejects(manager.downloadPrintJob(id, owner, jobId), {
        code: 'FILE_BUSY',
      });
      await download.close();
      worker.emit('job', invalid);
      await eventually(() => manager.get(id, owner).state === 'failed');
      await assert.rejects(manager.downloadPrintJob(id, owner, jobId));
    } finally {
      await manager.shutdown();
    }
  }
});
test('control event and authenticated binary download expose only completed session jobs (fake worker)', async () => {
  const workers = [];
  const root = await mkdtemp(join(tmpdir(), 'bridge-print-'));
  const origin = 'https://spool.example.test';
  const server = await createSessionServer({
    worker: {
      runtimeRoot: root,
      workerPath: resolve(
        process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
        'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
      ),
    },
    sessions: {
      browserSpool: policy,
      workerFactory: () => {
        const w = new Printer();
        workers.push(w);
        return w;
      },
    },
    allowedOrigins: [origin],
    authenticate: (req) =>
      req.headers.authorization === 'Bearer b' ? { id: 'b' } : owner,
    logDestination: new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  });
  let ws;
  try {
    await server.listen({ host: '127.0.0.1', port: 0 });
    const create = async () => {
      const reply = await server.inject({
        method: 'POST',
        url: '/v1/sessions',
        payload: config,
      });
      assert.equal(reply.statusCode, 202);
      await eventually(() => workers.at(-1)?.started === 1);
      return reply.json();
    };
    const first = await create();
    const path = '/v1/sessions/' + first.sessionId;
    const url = path + '/print-jobs';
    ws = new WebSocket(
      'ws://127.0.0.1:' +
        server.server.address().port +
        path +
        '/control?token=' +
        first.attach.control.token,
      ['freerdp-bridge-v1'],
      { origin },
    );
    const messages = [];
    ws.on('message', (data) => messages.push(JSON.parse(data)));
    await once(ws, 'open');
    assert.deepEqual((await server.inject(url)).json(), { jobs: [] });
    workers[0].emit('job', job);
    await eventually(() =>
      messages.some((msg) => msg.type === 'printer.job.ready'),
    );
    const item = messages.find((msg) => msg.type === 'printer.job.ready').data;
    assert.match(item.jobId, /^[a-f0-9]{32}$/);
    assert.deepEqual(item, { jobId: item.jobId, size: body.length });
    assert.deepEqual((await server.inject(url)).json(), { jobs: [item] });
    const link = url + '/' + item.jobId;
    const second = await create();
    assert.equal(
      (await server.inject(link.replace(first.sessionId, second.sessionId)))
        .statusCode,
      404,
    );
    assert.equal(
      (
        await server.inject({
          url: link,
          headers: { authorization: 'Bearer b' },
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (await server.inject({ url: link, headers: { range: 'bytes=0-1' } }))
        .statusCode,
      400,
    );
    assert.equal(
      (await server.inject({ method: 'HEAD', url: link })).statusCode,
      404,
    );
    assert.deepEqual(workers[0].commands, []);
    const reply = await server.inject(link);
    assert.equal(reply.statusCode, 200);
    assert.equal(reply.headers['cache-control'], 'no-store');
    assert.equal(reply.headers['x-content-type-options'], 'nosniff');
    assert.match(
      reply.headers['content-disposition'],
      /attachment.*print\.prn/,
    );
    assert.deepEqual(reply.rawPayload, body);
    assert.deepEqual(workers[0].commands, [
      'open-spool',
      'read',
      'close-download',
    ]);
    await server.inject({ method: 'DELETE', url: path });
    assert.notEqual((await server.inject(link)).statusCode, 200);
  } finally {
    ws?.terminate();
    await server.close();
    await rmdir(root);
  }
});

test('framed spool IPC joins preparation, verified setup, notice, download and drain (synthetic child)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-spool-child-'));
  const workerPath = resolve(
    process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
    'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
  );
  const script = fileURLToPath(
    new URL('../fixtures/printer-cache-worker.mjs', import.meta.url),
  );
  let exit;
  class Peer extends WorkerProcess {
    spawnWorker(cwd, env) {
      const child = spawn(process.execPath, [script, 'spool'], {
        cwd,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      child.once('close', (code, signal) => {
        exit = { code, signal };
      });
      return child;
    }
  }
  class Adapter extends NativeSessionWorker {
    createWorkerProcess(options) {
      return new Peer(options);
    }
  }
  const manager = new SessionManager({
    browserSpool: policy,
    workerFactory: (limits) =>
      new Adapter(
        { runtimeRoot: root, workerPath, ipcTransport: 'framed-pipes' },
        limits,
      ),
  });
  let notice;
  manager.on('event', (event) => {
    if (event.type === 'printer.job.ready') notice = event.printJob;
  });
  try {
    const { sessionId: id } = manager.create(
      {
        ...config,
        auth: { username: 'synthetic', password: 'owned-fixture-only' },
        security: { protocol: 'tls' },
      },
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => notice !== undefined || manager.get(id, owner).state === 'failed',
    );
    assert.equal(manager.get(id, owner).state, 'connected');
    assert.deepEqual(manager.listPrintJobs(id, owner), [notice]);
    const download = await manager.downloadPrintJob(id, owner, notice.jobId);
    try {
      assert.deepEqual(await download.read(), body);
    } finally {
      await download.close();
    }
  } finally {
    await manager.shutdown();
    await rmdir(root);
  }
  assert.deepEqual(exit, { code: 0, signal: null });
});
