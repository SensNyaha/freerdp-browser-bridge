import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { ownedCupsServer } from '../fixtures/owned-cups-server.mjs';

const root = process.env.BRIDGE_TEST_BINARY_DIR;
const skip = process.platform !== 'linux' || !root;
const status = { ok: 0, invalid: 1, io: 5, uncertain: 6 };
async function probe(socket, mode, milliseconds) {
  return new Promise((done, reject) => {
    const child = spawn(
      resolve(root, 'fixture-cups-print'),
      [socket, mode, String(milliseconds)],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '',
      stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('OWNED_CUPS_PROBE_DEADLINE'));
    }, 10000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdout.on('data', (block) => {
      stdout += block;
      if (stdout.length > 4096) child.kill('SIGKILL');
    });
    child.stderr.on('data', (block) => {
      stderr += block;
      if (stderr.length > 4096) child.kill('SIGKILL');
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        assert.equal(code, 0, stderr);
        assert.equal(stderr, '');
        done(JSON.parse(stdout));
      } catch (error) {
        reject(error);
      }
    });
  });
}
for (const profile of [
  'normal',
  'content-length',
  'backpressure',
  'http-conflicting',
  'http-chunk-overflow',
  'ipp-duplicate-job',
  'wrong-mime',
  'abort',
  'slots',
  'shutdown-deadline',
  'cancel-ack-only',
  'create-rejected',
  'create-drop',
  'wrong-id',
  'oversize',
  'finish-rejected',
  'finish-drop',
  'foreign-identity',
  'moved-printer',
  'missing',
  'no-continue',
  'deadline',
  'wrong-uid',
  'stopped',
  'interrupt',
]) {
  test(
    `CUPS actual native Unix/IPP / owned synthetic scheduler: ${profile}`,
    { skip, timeout: 15000 },
    async () => {
      await ownedCupsServer(profile, async ({ socket, seen }) => {
        const mode = ['slots', 'shutdown-deadline'].includes(profile)
          ? 'slots'
          : [
                'abort',
                'cancel-ack-only',
                'foreign-identity',
                'moved-printer',
                'missing',
              ].includes(profile)
            ? 'abort'
            : ['wrong-uid', 'stopped', 'interrupt', 'backpressure'].includes(
                  profile,
                )
              ? profile
              : 'normal';
        const result = await probe(
          socket,
          mode,
          profile === 'interrupt' ? 1000 : 250,
        );
        assert(result.elapsedMs < 3000);
        if (profile === 'wrong-uid' || profile === 'stopped') {
          assert.equal(result.open, status.io);
          assert.equal(seen.requests, 0);
          assert.equal(result.active, 0);
          return;
        }
        if (profile === 'slots' || profile === 'shutdown-deadline') {
          assert.equal(result.open, status.ok);
          assert.equal(seen.creates, 16);
          assert.equal(seen.bytes, 0);
          assert.equal(result.active, profile === 'slots' ? 0 : 16);
          assert.equal(seen.cancels, profile === 'slots' ? 16 : 0);
          assert.equal(
            result.shutdown,
            profile === 'slots' ? status.ok : status.uncertain,
          );
          return;
        }
        assert.equal(
          seen.creates,
          1,
          'A possibly delivered create must never be replayed',
        );
        if (profile === 'normal' || profile === 'content-length') {
          assert.equal(result.open, status.ok);
          assert.equal(result.write, status.ok);
          assert.equal(result.finish, status.ok);
          assert.equal(seen.bytes, 65536);
          assert.equal(seen.cancels, 0);
        } else if (profile === 'backpressure') {
          assert.equal(result.open, status.ok);
          assert.equal(result.write, status.uncertain);
          assert.equal(result.active, 0);
          assert.equal(seen.cancels, 1);
          assert(result.charged >= 65536 && result.charged <= 1048576);
        } else if (profile === 'create-rejected') {
          assert.equal(result.open, status.io);
          assert.equal(seen.bytes, 0);
          assert.equal(result.active, 0);
        } else if (
          [
            'create-drop',
            'wrong-id',
            'oversize',
            'deadline',
            'interrupt',
            'http-conflicting',
            'http-chunk-overflow',
            'ipp-duplicate-job',
            'wrong-mime',
          ].includes(profile)
        ) {
          assert.equal(result.open, status.uncertain);
          assert.equal(result.active, 1);
          assert.equal(seen.bytes, 0);
          assert.equal(seen.cancels, 0);
        } else if (
          profile === 'foreign-identity' ||
          profile === 'moved-printer'
        ) {
          assert.equal(result.open, status.ok);
          assert.equal(result.active, 1);
          assert.equal(seen.cancels, 0);
        } else if (profile === 'cancel-ack-only') {
          assert.equal(result.open, status.ok);
          assert.equal(result.cancel, status.uncertain);
          assert.equal(result.active, 1);
          assert(seen.cancels >= 1 && seen.cancels <= 2);
        } else if (profile === 'missing') {
          assert.equal(result.open, status.ok);
          assert.equal(result.active, 0);
          assert.equal(seen.cancels, 0);
        } else if (profile === 'no-continue') {
          assert.equal(result.open, status.uncertain);
          assert.equal(result.active, 0);
          assert.equal(seen.bytes, 0);
          assert.equal(seen.cancels, 1);
        } else if (profile === 'abort') {
          assert.equal(result.open, status.ok);
          assert.equal(result.cancel, status.ok);
          assert.equal(seen.bytes, 0);
          assert.equal(seen.cancels, 1);
        } else {
          assert.equal(result.open, status.ok);
          assert.equal(result.write, status.ok);
          assert.equal(
            result.finish,
            profile === 'finish-rejected' ? status.io : status.uncertain,
          );
          assert.equal(result.active, 0);
          assert.equal(seen.cancels, 1);
        }
        if (result.active === 0) assert.equal(result.shutdown, status.ok);
        else {
          assert.equal(result.shutdown, status.uncertain);
          assert.equal(result.retained, 1);
        }
      });
    },
  );
}
