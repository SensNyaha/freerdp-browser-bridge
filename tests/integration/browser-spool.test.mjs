import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { mkdtemp, readdir, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createSessionServer } from '../../apps/bridge-api/dist/session-server.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SessionManager,
  NativeSessionWorker,
  WorkerProcess,
} from '../../packages/node-bridge/dist/index.js';
import { cursorState } from '../fixtures/cursor.mjs';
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

test('spool selection refuses missing worker seams before start without host-print fallback', async () => {
  for (const missing of [
    'bindHostPrinterCache',
    'onPrinterJob',
    'fileCommand',
  ]) {
    const worker = new FakeSessionWorker();
    let bound;
    worker.bindHostPrinterCache = (binding) => {
      bound = binding;
    };
    worker.onPrinterJob = () => () => {};
    worker.fileCommand = async () => {
      throw new Error('File command must not run');
    };
    delete worker[missing];
    const manager = new SessionManager({
      browserSpool: policy,
      hostPrinters: {
        allow: [{ name: 'Virtual', queue: 'PRIVATE-HOST', driver: 'Generic' }],
      },
      workerFactory: () => worker,
    });
    try {
      assert.throws(() => manager.create(config, owner, '127.0.0.1'), {
        code: 'RDP_SETTING_NOT_IMPLEMENTED',
      });
      assert.equal(worker.started, 0);
      assert.equal(worker.terminated, 1);
      assert.equal(worker.closed, 0);
      assert.equal(bound, undefined);
    } finally {
      await manager.shutdown();
    }
  }
});

test('synthetic older worker lacking browserSpool extension refuses before prepare or connect and cleans runtime', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-spool-noext-'));
  const workerPath = resolve(
    process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
    'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
  );
  const script = fileURLToPath(
    new URL('../fixtures/printer-cache-worker.mjs', import.meta.url),
  );
  let exit, observed;
  class Peer extends WorkerProcess {
    spawnWorker(cwd, env) {
      const child = spawn(process.execPath, [script, 'no-spool'], {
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
      observed = new Peer(options);
      return observed;
    }
  }
  const manager = new SessionManager({
    browserSpool: policy,
    hostPrinters: {
      allow: [{ name: 'Virtual', queue: 'PRIVATE-HOST', driver: 'Generic' }],
    },
    workerFactory: (limits) =>
      new Adapter(
        { runtimeRoot: root, workerPath, ipcTransport: 'framed-pipes' },
        limits,
      ),
  });
  const notices = [];
  manager.on('event', (event) => {
    if (event.type === 'printer.job.ready') notices.push(event);
  });
  try {
    const created = manager.create(
      {
        ...config,
        auth: { username: 'synthetic', password: 'owned-fixture-only' },
        security: { protocol: 'tls' },
      },
      owner,
      '127.0.0.1',
    );
    await eventually(
      () => manager.get(created.sessionId, owner).state === 'failed',
      8000,
    );
    assert.equal(
      manager.get(created.sessionId, owner).error.code,
      'RDP_SETTING_NOT_IMPLEMENTED',
    );
    assert.equal(observed.build.capabilities.fileService, true);
    assert.equal(observed.build.capabilities.printerCacheControl, true);
    assert.equal(observed.build.capabilities.browserSpool, undefined);
    assert.deepEqual(notices, []);
    await assert.rejects(
      () => manager.downloadPrintJob(created.sessionId, owner, 'a'.repeat(32)),
      { code: 'FILE_NOT_FOUND' },
    );
  } finally {
    await manager.shutdown();
  }
  assert.deepEqual(exit, { code: 0, signal: null });
  assert.deepEqual(await readdir(root), []);
  await rmdir(root);
});

test('blocked control backpressure terminates the slow socket and retains one downloadable job without duplicate notice (fake worker)', async () => {
  const workers = [];
  const root = await mkdtemp(join(tmpdir(), 'bridge-spool-control-'));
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
        const worker = new Printer();
        workers.push(worker);
        return worker;
      },
    },
    allowedOrigins: [origin],
    authenticate: () => owner,
    logDestination: new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  });
  let blocked, fresh;
  try {
    await server.listen({ host: '127.0.0.1', port: 0 });
    const base = 'http://127.0.0.1:' + server.server.address().port;
    const created = await server.inject({
      method: 'POST',
      url: '/v1/sessions',
      payload: config,
    });
    assert.equal(created.statusCode, 202);
    const { sessionId, attach } = created.json();
    await eventually(() => workers[0]?.started === 1);
    const open = (token) => {
      const socket = new WebSocket(
        base.replace('http:', 'ws:') +
          `/v1/sessions/${sessionId}/control?token=${token}`,
        ['freerdp-bridge-v1'],
        { origin },
      );
      socket.on('error', () => {});
      return socket;
    };
    blocked = open(attach.control.token);
    const blockedMessages = [];
    blocked.on('message', (bytes) =>
      blockedMessages.push(JSON.parse(bytes.toString())),
    );
    await once(blocked, 'open');
    blocked._socket.pause();
    let close;
    blocked.once('close', (code) => {
      close = code;
    });
    for (let i = 0; i < 24000 && close === undefined; ++i) {
      workers[0].emit(
        'cursor',
        cursorState({
          revision: BigInt(i + 1),
          x: i % 600,
          y: i % 400,
        }),
      );
      if (i % 512 === 511)
        await new Promise((resolveTurn) => setImmediate(resolveTurn));
    }
    await delay(100);
    if (close === undefined) blocked._socket.resume();
    await eventually(() => close !== undefined, 5000);
    assert.equal(close, 1006);
    assert.equal(
      blockedMessages.some((message) => message.type === 'printer.job.ready'),
      false,
    );
    await delay(100);
    workers[0].emit('job', job);
    const path = `/v1/sessions/${sessionId}`;
    const url = path + '/print-jobs';
    const listed = await server.inject({ url });
    assert.equal(listed.statusCode, 200);
    assert.deepEqual(listed.json(), {
      jobs: [{ jobId: listed.json().jobs[0].jobId, size: body.length }],
    });
    assert.match(listed.json().jobs[0].jobId, /^[a-f0-9]{32}$/);
    const tokenReply = await server.inject({
      method: 'POST',
      url: path + '/attach-token',
      payload: { channel: 'control' },
    });
    assert.equal(tokenReply.statusCode, 200);
    fresh = open(tokenReply.json().token);
    const freshMessages = [];
    fresh.on('message', (bytes) =>
      freshMessages.push(JSON.parse(bytes.toString())),
    );
    await once(fresh, 'open');
    await eventually(
      () =>
        freshMessages.some(
          (message) =>
            message.type === 'session.state' &&
            message.data.state === 'connected',
        ),
      3000,
    );
    await delay(250);
    assert.equal(
      freshMessages.some((message) => message.type === 'printer.job.ready'),
      false,
    );
    assert.deepEqual(workers[0].commands, []);
    const downloaded = await server.inject({
      url: url + '/' + listed.json().jobs[0].jobId,
    });
    assert.equal(downloaded.statusCode, 200);
    assert.deepEqual(downloaded.rawPayload, body);
    assert.deepEqual(workers[0].commands, [
      'open-spool',
      'read',
      'close-download',
    ]);
  } finally {
    blocked?.terminate();
    fresh?.terminate();
    await server.close();
    await rmdir(root);
  }
});
