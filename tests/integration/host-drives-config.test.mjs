import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  Kind,
  PacketDecoder,
  decodeBuild,
  encodeConnectionSettings,
  encodePacket,
  helloPayload,
} from '../../packages/protocol/dist/index.js';

const worker = resolve(
  process.env.BRIDGE_TEST_BINARY_DIR ?? 'build/foundation',
  'rdp-worker' + (process.platform === 'win32' ? '.exe' : ''),
);

test('native worker advertises hostDrives through HELLO extension schema 2 only when linked', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bridge-host-drive-capability-'));
  try {
    const capabilities = JSON.parse(
      execFileSync(worker, ['--capabilities'], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000,
      }),
    ).capabilities;
    const result = spawnSync(worker, [], {
      cwd,
      input: encodePacket({
        kind: Kind.Hello,
        requestId: 1n,
        payload: helloPayload(),
      }),
      windowsHide: true,
      timeout: 10000,
      maxBuffer: 65536,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0);
    const decoder = new PacketDecoder();
    const packets = [];
    decoder.push(result.stdout, (packet) => packets.push(packet));
    decoder.finish();
    assert.equal(packets.length, 1);
    assert.equal(packets[0].kind, Kind.HelloAck);
    const hello = decodeBuild(packets[0].payload).capabilities;
    assert.equal(Boolean(hello.hostDrives), Boolean(capabilities.hostDrives));
    if (hello.hostDrives)
      assert.equal(
        Boolean(capabilities.connectCore && capabilities.managedDrives),
        true,
      );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test('native worker refuses missing host-drive path at CONFIGURE without echoing it', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'bridge-host-drive-refusal-'));
  try {
    const capabilities = JSON.parse(
      execFileSync(worker, ['--capabilities'], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 5000,
      }),
    ).capabilities;
    const alias = 'probe-host-drive';
    const path = resolve(cwd, 'missing-host-drive-sentinel');
    const payload = encodeConnectionSettings({
      host: '127.0.0.1',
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
      hostDrives: [{ name: alias, path, readOnly: false }],
    });
    assert.equal(payload[1], 24);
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
    assert.equal(packets.length, 2);
    assert.equal(packets[0].kind, Kind.HelloAck);
    assert.equal(packets[1].kind, Kind.Error);
    assert.equal(packets[1].requestId, 2n);
    assert.equal(packets[1].payload.length, 4);
    assert.equal(
      packets[1].payload.readUInt32BE(0),
      capabilities.connectCore ? 12 : 3,
    );
    assert(!result.stdout.toString('utf8').includes(alias));
    assert(!result.stdout.toString('utf8').includes(path));
    assert(!result.stderr.toString('utf8').includes(alias));
    assert(!result.stderr.toString('utf8').includes(path));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
