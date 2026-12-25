import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRdpTlsFixture } from '../fixtures/rdp-tls.mjs';
import {
  Kind,
  PacketDecoder,
  decodeBuild,
  decodeHostPortActivity,
  decodeConnectionState,
  encodePacket,
  encodeConnectionSettings,
  helloPayload,
} from '../../packages/protocol/dist/index.js';

const worker = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);

test('native lifecycle: workers refuse unavailable port capability or admission before CONFIGURE_ACK', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bridge-ports-'));
  try {
    const report = JSON.parse(
      execFileSync(worker, ['--capabilities'], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000,
      }),
    ).capabilities;
    for (const ports of [
      { serial: [{ name: 'COM1', path: '/synthetic/tty' }] },
      { parallel: [{ name: 'LPT1', path: '/synthetic/parallel' }] },
      { parallel: [{ name: 'LPT1', path: '/dev/null' }] },
      { parallel: [{ name: 'LPT1', path: '/dev/parport00' }] },
      {
        serial: [{ name: 'COM1', path: '/synthetic/tty' }],
        parallel: [{ name: 'com1', path: '/dev/parport0' }],
      },
    ]) {
      const payload = encodeConnectionSettings({
        host: 'synthetic.invalid',
        username: 'synthetic',
        domain: '',
        port: 3389,
        width: 1024,
        height: 768,
        colorDepth: 32,
        security: 2,
        certificatePolicy: 0,
        minimumTls: 2,
        connectMs: 1000,
        tcpAckMs: 1000,
        ...ports,
      });
      const result = spawnSync(worker, [], {
        cwd,
        input: Buffer.concat([
          encodePacket({
            kind: Kind.Hello,
            requestId: 1n,
            payload: helloPayload(),
          }),
          encodePacket({ kind: Kind.Configure, requestId: 2n, payload }),
        ]),
        windowsHide: true,
        timeout: 10000,
        maxBuffer: 65536,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 2);
      const decoder = new PacketDecoder();
      const packets = [];
      decoder.push(result.stdout, (packet) => packets.push(packet));
      decoder.finish();
      assert.equal(packets[0].kind, Kind.HelloAck);
      const { capabilities } = decodeBuild(packets[0].payload);
      assert.equal(report.hostPorts, capabilities.hostPorts);
      assert.equal(report.hostParallel, capabilities.hostParallel);
      assert.equal(report.hostPortActivity, capabilities.hostPortActivity);
      assert.equal(report.hostPortActivityV2, capabilities.hostPortActivityV2);
      assert.equal(
        capabilities.hostPorts,
        capabilities.managedDrives ? true : undefined,
      );
      assert.equal(
        capabilities.hostParallel,
        process.platform === 'linux' ? capabilities.hostPorts : undefined,
      );
      assert.deepEqual(
        packets.slice(1).map((packet) => packet.kind),
        [Kind.Error],
      );
      assert.equal(packets[1].requestId, 2n);
      assert.equal(packets[1].payload.length, 4);
      assert.equal(
        packets[1].payload.readUInt32BE(0),
        capabilities.connectCore ? 12 : 3,
      );
      assert(!result.stderr.includes('/synthetic/'));
    }
  } finally {
    await rmdir(cwd);
  }
});

const pythonPty =
  process.platform === 'linux' &&
  spawnSync('python3', ['-I', '--version'], { stdio: 'ignore' }).status === 0;

test(
  'native lifecycle: Linux serial PTY exclusivity, strict TLS refusal and reacquisition',
  { skip: !pythonPty, timeout: 20000 },
  async (t) => {
    const helper = spawn(
      'python3',
      [
        '-I',
        '-c',
        'import os, pty, time\nm, s = pty.openpty()\nprint(os.ttyname(s), flush=True)\ntime.sleep(30)\n',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
    );
    const cwd = await mkdtemp(join(tmpdir(), 'bridge-worker-ports-'));
    let child, endpoint;
    try {
      const [first] = await once(helper.stdout, 'data');
      const path = first.toString().trim().split('\n')[0];
      assert.match(path, /^\/dev\/pts\/[0-9]+$/);
      child = spawn(worker, [], {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stderr = '';
      let exited = false;
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      const decoder = new PacketDecoder();
      const packets = [];
      const waiters = [];
      child.on('close', () => {
        exited = true;
        for (const resolve of waiters.splice(0)) resolve(undefined);
      });
      child.stdout.on('data', (chunk) => {
        decoder.push(chunk, (packet) => {
          const waiter = waiters.shift();
          if (waiter) waiter(packet);
          else packets.push(packet);
        });
      });
      const next = () => {
        if (packets.length) return Promise.resolve(packets.shift());
        if (exited) return Promise.resolve(undefined);
        return new Promise((resolve) => waiters.push(resolve));
      };
      child.stdin.write(
        encodePacket({
          kind: Kind.Hello,
          requestId: 1n,
          payload: helloPayload(),
        }),
      );
      const hello = await next();
      assert.equal(hello?.kind, Kind.HelloAck);
      const { capabilities } = decodeBuild(hello.payload);
      if (!capabilities.connectCore) {
        child.stdin.end();
        await once(child, 'close');
        t.skip('unlinked Linux worker does not advertise hostPorts');
        return;
      }
      assert.equal(capabilities.hostPorts, true);
      assert.equal(capabilities.hostParallel, true);
      assert.equal(capabilities.hostPortActivity, true);
      assert.equal(capabilities.hostPortActivityV2, true);
      endpoint = await createRdpTlsFixture();
      const payload = encodeConnectionSettings({
        host: '127.0.0.1',
        username: 'synthetic',
        domain: '',
        port: endpoint.port,
        width: 1024,
        height: 768,
        colorDepth: 32,
        security: 2,
        certificatePolicy: 0,
        minimumTls: 2,
        connectMs: 5000,
        tcpAckMs: 1000,
        serial: [{ name: 'COM1', path }],
      });
      const configure = encodePacket({
        kind: Kind.Configure,
        requestId: 2n,
        payload,
      });
      child.stdin.write(configure);
      const reply = await next();
      assert.equal(reply?.kind, Kind.ConfigureAck);
      assert.equal(reply?.requestId, 2n);
      const checkSecondWorker = (busy) => {
        const result = spawnSync(worker, [], {
          cwd,
          input: Buffer.concat([
            encodePacket({
              kind: Kind.Hello,
              requestId: 1n,
              payload: helloPayload(),
            }),
            configure,
          ]),
          windowsHide: true,
          timeout: 5000,
          maxBuffer: 65536,
        });
        assert.ifError(result.error);
        assert.equal(result.status, busy ? 2 : 0);
        assert(!result.stderr.includes(path));
        assert(!result.stdout.includes(path));
        const parser = new PacketDecoder();
        const packets = [];
        parser.push(result.stdout, (packet) => packets.push(packet));
        parser.finish();
        assert.deepEqual(
          packets.map((packet) => packet.kind),
          busy
            ? [Kind.HelloAck, Kind.Error]
            : [Kind.HelloAck, Kind.ConfigureAck],
        );
        if (busy) {
          assert.equal(packets[1].requestId, 2n);
          assert.equal(packets[1].payload.length, 4);
          assert.equal(packets[1].payload.readUInt32BE(0), 12);
        }
      };
      checkSecondWorker(true);
      const secret = Buffer.from('synthetic-IPC-sentinel');
      try {
        child.stdin.write(
          encodePacket({ kind: Kind.Secret, requestId: 3n, payload: secret }),
        );
        assert.equal((await next())?.kind, Kind.SecretAck);
      } finally {
        secret.fill(0);
      }
      child.stdin.write(
        encodePacket({
          kind: Kind.ConnectWithPortAuditV2,
          requestId: 4n,
          payload: Buffer.alloc(0),
        }),
      );
      let accepted = false,
        refused = false,
        audited = false;
      for (let n = 0; n < 16 && !(accepted && refused); ++n) {
        const packet = await next();
        assert.ok(packet);
        if (packet.kind === Kind.ConnectAck) {
          assert.equal(packet.requestId, 4n);
          accepted = true;
        } else if (packet.kind === Kind.HostPortActivityV2) {
          assert.equal(audited, false);
          assert.deepEqual(packet.payload, Buffer.alloc(40));
          assert.equal(
            decodeHostPortActivity(packet.payload, 2).serial.cancelledIo,
            0,
          );
          audited = true;
        } else {
          assert.equal(packet.kind, Kind.State);
          const state = decodeConnectionState(packet.payload);
          if (state.state === 'failed') {
            assert.equal(state.error, 'RDP_CERTIFICATE_REJECTED');
            refused = true;
          } else assert.equal(state.state, 'connecting');
        }
      }
      assert(accepted && refused && audited);
      assert(endpoint.connections > 0);
      assert.equal(endpoint.applicationBytes, 0);
      // The failed session must release the device while IPC is still live.
      checkSecondWorker(false);
      child.stdin.write(
        encodePacket({
          kind: Kind.Heartbeat,
          requestId: 5n,
          payload: Buffer.alloc(0),
        }),
      );
      assert.equal((await next())?.kind, Kind.HeartbeatAck);
      child.stdin.end();
      const [code] = await once(child, 'close');
      assert.equal(code, 0);
      decoder.finish();
      assert(!stderr.includes(path));
      child = undefined;
      checkSecondWorker(false);
    } finally {
      if (child && child.exitCode === null) child.kill('SIGKILL');
      helper.kill('SIGKILL');
      await endpoint?.close();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

test(
  'native adapter: refused host port selection maps to RDP_SETTING_NOT_IMPLEMENTED',
  { timeout: 20000 },
  async (t) => {
    const { WorkerProcess } = await import(
      '../../packages/node-bridge/dist/index.js'
    );
    const runtimeRoot = await mkdtemp(join(tmpdir(), 'bridge-port-refusal-'));
    const workerProcess = new WorkerProcess({
      workerPath: worker,
      runtimeRoot,
    });
    try {
      const build = await workerProcess.start();
      if (!build.capabilities.connectCore || !build.capabilities.hostPorts) {
        t.skip('linked worker with host port backend required');
        return;
      }
      assert.equal(build.capabilities.hostPorts, true);
      await assert.rejects(
        workerProcess.connect(
          { target: { host: 'synthetic.invalid' }, auth: {} },
          { serial: [{ name: 'COM1', path: '/synthetic/tty' }] },
        ),
        (error) => error?.code === 'RDP_SETTING_NOT_IMPLEMENTED',
      );
    } finally {
      await workerProcess.close().catch(() => {});
      await rm(runtimeRoot, { recursive: true, force: true });
    }
  },
);
