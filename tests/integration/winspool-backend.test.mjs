import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const binaryRoot = process.env.BRIDGE_TEST_BINARY_DIR;
const skip = process.platform !== 'win32' || !binaryRoot;
const status = { ok: 0, invalid: 1, io: 5, uncertain: 6 };
function run(executable, args, ready = false, expectedCode = 0) {
  const child = spawn(resolve(binaryRoot, executable + '.exe'), args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '',
    stderr = '',
    failure,
    firstResolve,
    firstReject;
  const first = ready
    ? new Promise((done, reject) => {
        firstResolve = done;
        firstReject = reject;
      })
    : undefined;
  let timer;
  const done = new Promise((complete, reject) => {
    timer = setTimeout(() => {
      failure = new Error('OWNED_SPOOL_PROBE_DEADLINE');
      child.kill();
    }, 12000);
    child.on('error', (error) => {
      failure = error;
    });
    child.stdout.on('data', (block) => {
      stdout += block;
      if (stdout.length > 4096) {
        failure = new Error('OWNED_SPOOL_OUTPUT_LIMIT');
        child.kill();
        return;
      }
      if (firstResolve && stdout.includes('\n')) {
        try {
          firstResolve(JSON.parse(stdout.slice(0, stdout.indexOf('\n'))));
        } catch (error) {
          firstReject(error);
        }
        firstResolve = undefined;
      }
    });
    child.stderr.on('data', (block) => {
      stderr += block;
      if (stderr.length > 4096) {
        failure = new Error('OWNED_SPOOL_OUTPUT_LIMIT');
        child.kill();
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        if (failure) throw failure;
        assert.equal(code, expectedCode, stderr);
        assert.equal(stderr, '');
        const lines = stdout
          .trim()
          .split(/\r?\n/)
          .map((line) => JSON.parse(line));
        if (firstResolve) {
          firstReject(new Error('OWNED_SPOOL_READY_MISSING'));
          firstResolve = undefined;
        }
        complete(lines);
      } catch (error) {
        if (firstResolve) firstReject(error);
        reject(error);
      }
    });
  });
  void done.catch(() => {});
  if (first) void first.catch(() => {});
  return { child, first, done };
}
async function probe(mode, helper = 'fixture-spool-helper') {
  const child = run('fixture-winspool', [
    resolve(binaryRoot, helper + '.exe'),
    mode,
  ]);
  const lines = await child.done;
  assert.equal(lines.length, 1);
  assert(lines[0].elapsedMs < 3000);
  return lines[0];
}
for (const mode of [
  'normal',
  'caps',
  'memory-cap',
  'child-cap',
  'partial',
  'false-write',
  'finish-fail',
  'close-fail',
  'foreign',
  'ack-only',
  'hang-open',
  'hang-write',
  'hang-cancel',
  'crash-open',
  'bad-reply',
  'wrong-job',
  'wrong-token',
  'wrong-serial',
  'impossible-count',
  'interrupt',
  'slots',
  'stopped',
  'invalid-metadata',
  'shutdown-deadline',
  'slow-cleanup',
  'start-fail',
]) {
  test(
    `Winspool actual private pipe/job process / fake print API: ${mode}`,
    { skip, timeout: 15000 },
    async () => {
      const result = await probe(mode);
      if (mode === 'stopped') {
        assert.equal(result.open, status.io);
        assert.equal(result.started, false);
        assert.equal(result.active, 0);
        assert.equal(result.closed, true);
        assert.equal(result.resourceSampleValid, true);
        assert.equal(result.helperWorkingSetBytes, 0);
        assert.equal(result.helperCpuMicros, 0);
        assert.equal(result.uncertainJobs, 0);
        assert.equal(result.resourceError, 0);
        assert.equal(result.activeResourceSampleValid, true);
        assert.equal(result.activeHelperWorkingSetBytes, 0);
        return;
      }
      assert.equal(result.started, true);
      assert.equal(result.joined, true);
      assert.equal(result.resourceSampleValid, true);
      assert.equal(result.resourceError, 0);
      assert.equal(result.helperWorkingSetBytes, 0);
      assert(
        Number.isSafeInteger(result.helperCpuMicros) &&
          result.helperCpuMicros >= 0,
      );
      assert.equal(result.activeResourceSampleValid, true);
      assert(
        Number.isSafeInteger(result.activeHelperCpuMicros) &&
          result.activeHelperCpuMicros >= 0,
      );
      assert(result.helperCpuMicros >= result.activeHelperCpuMicros);
      if (mode === 'start-fail') {
        assert.equal(result.open, status.uncertain);
        assert.equal(result.cancel, status.uncertain);
        assert.equal(result.shutdown, status.uncertain);
        assert.equal(result.active, 1);
        assert.equal(result.retained, 1);
        assert.equal(result.charged, 0);
        assert.equal(result.closed, false);
        assert.equal(result.retired, true);
        assert.equal(result.forced, false);
        assert.equal(result.uncertainJobs, 1);
        return;
      }
      if (mode === 'slow-cleanup') {
        assert.equal(result.admitted, 16);
        assert(result.active > 0 && result.active < 16);
        assert.equal(result.retained, result.active);
        assert.equal(result.shutdown, status.uncertain);
        assert.equal(result.closed, false);
        assert.equal(result.forced, true);
        assert(result.shutdownMs < 1200);
        return;
      }
      if (mode === 'shutdown-deadline') {
        assert.equal(result.admitted, 16);
        assert.equal(result.active, 16);
        assert.equal(result.retained, 16);
        assert.equal(result.shutdown, status.uncertain);
        assert.equal(result.closed, false);
        assert.equal(result.retired, true);
        assert.equal(result.forced, true);
        assert.equal(result.uncertainJobs, 16);
        return;
      }
      if (
        [
          'hang-open',
          'crash-open',
          'hang-write',
          'hang-cancel',
          'bad-reply',
          'wrong-job',
          'wrong-token',
          'wrong-serial',
          'impossible-count',
          'interrupt',
        ].includes(mode)
      ) {
        assert.equal(
          result.open,
          ['hang-open', 'crash-open'].includes(mode)
            ? status.uncertain
            : status.ok,
        );
        assert.equal(result.active, 1);
        assert.equal(result.retained, 1);
        assert.equal(result.shutdown, status.uncertain);
        assert.equal(result.closed, false);
        assert.equal(result.retired, true);
        assert.equal(result.uncertainJobs, 1);
        // EOF can precede the process becoming signalled during ExitProcess.
        // Retiring a still-live process is valid; joining it remains mandatory.
        assert.equal(result.cancel, status.uncertain);
        if (!['hang-open', 'crash-open', 'hang-cancel'].includes(mode))
          assert.equal(result.write, status.uncertain);
        if (mode !== 'crash-open') assert.equal(result.forced, true);
        return;
      }
      assert.equal(result.open, status.ok);
      if (['close-fail', 'foreign', 'ack-only'].includes(mode)) {
        assert.equal(result.cancel, status.uncertain);
        assert.equal(result.shutdown, status.uncertain);
        assert.equal(result.active, 1);
        assert.equal(result.retained, 1);
        assert.equal(result.closed, false);
        assert.equal(result.forced, false);
        return;
      }
      assert.equal(result.active, 0);
      assert.equal(result.retained, 0);
      assert.equal(result.shutdown, status.ok);
      assert.equal(result.closed, true);
      assert.equal(result.forced, false);
      if (mode === 'slots') {
        assert.equal(result.admitted, 16);
        assert.equal(result.charged, 0);
        return;
      }
      assert.equal(result.charged, 65536);
      if (['partial', 'false-write'].includes(mode)) {
        assert.equal(result.write, status.io);
        assert.equal(result.finish, status.invalid);
        assert.equal(result.cancel, status.ok);
      } else if (mode === 'finish-fail') {
        assert.equal(result.write, status.ok);
        assert.equal(result.finish, status.uncertain);
        assert.equal(result.cancel, status.ok);
      } else {
        assert.equal(result.write, status.ok);
        assert.equal(result.finish, status.ok);
      }
    },
  );
}
test(
  'Winspool actual private helper: stalled startup is joined without a print request replay',
  { skip, timeout: 15000 },
  async () => {
    const result = await probe('hello-hang', 'fixture-spool-hello-hang');
    assert.equal(result.open, status.io);
    assert.equal(result.active, 0);
    assert.equal(result.retained, 0);
    assert.equal(result.started, true);
    assert.equal(result.retired, true);
    assert.equal(result.joined, true);
    assert.equal(result.forced, true);
    assert.equal(result.closed, false);
  },
);
test(
  'Winspool actual OS API: a fresh nonexistent local queue refuses without a job',
  { skip, timeout: 15000 },
  async () => {
    const result = await probe('actual-missing', 'rdp-print-broker');
    assert.equal(result.open, status.io);
    assert.equal(result.active, 0);
    assert.equal(result.retained, 0);
    assert.equal(result.started, true);
    assert.equal(result.joined, true);
    assert.equal(result.forced, false);
    assert.equal(result.closed, true);
  },
);
test(
  'Winspool actual job object kills a blocked synthetic helper after abrupt parent death',
  { skip, timeout: 15000 },
  async (t) => {
    const parent = run(
      'fixture-winspool',
      [resolve(binaryRoot, 'fixture-spool-helper.exe'), 'parent-death'],
      true,
    );
    t.after(async () => {
      if (parent.child.exitCode === null) parent.child.kill();
      await Promise.allSettled([parent.done]);
    });
    const receipt = await parent.first;
    assert.equal(receipt.entered, true);
    assert(Number.isInteger(receipt.helperPid) && receipt.helperPid > 0);
    assert.equal(receipt.resourceSampleValid, true);
    assert.equal(receipt.resourceError, 0);
    assert(receipt.helperWorkingSetBytes > 0);
    assert(
      Number.isSafeInteger(receipt.helperCpuMicros) &&
        receipt.helperCpuMicros >= 0,
    );
    assert.equal(receipt.uncertainJobs, 0);
    const watcher = run(
      'fixture-spool-watch',
      [String(receipt.helperPid)],
      true,
    );
    t.after(async () => {
      if (watcher.child.exitCode === null) watcher.child.kill();
      await Promise.allSettled([watcher.done]);
    });
    const ready = await watcher.first;
    assert.deepEqual(ready, { ready: true, pid: receipt.helperPid });
    // The watcher now holds the exact process instance; no PID-only polling race.
    parent.child.stdin.end('X');
    const [parentLines, watcherLines] = await Promise.all([
      parent.done,
      watcher.done,
    ]);
    assert.deepEqual(parentLines, [receipt]);
    assert.deepEqual(watcherLines, [ready, { joined: true }]);
  },
);
test(
  'Winspool stalled launcher fails its owner closed and reaps the unadopted suspended child',
  { skip, timeout: 15000 },
  async (t) => {
    const parent = run(
      'fixture-spool-launch-stall',
      [resolve(binaryRoot, 'fixture-spool-helper.exe')],
      true,
      205,
    );
    t.after(async () => {
      if (parent.child.exitCode === null) parent.child.kill();
      await Promise.allSettled([parent.done]);
    });
    const receipt = await parent.first;
    assert.equal(receipt.createdSuspended, true);
    assert(Number.isInteger(receipt.helperPid) && receipt.helperPid > 0);
    const watcher = run(
      'fixture-spool-watch',
      [String(receipt.helperPid)],
      true,
    );
    t.after(async () => {
      if (watcher.child.exitCode === null) watcher.child.kill();
      await Promise.allSettled([watcher.done]);
    });
    const ready = await watcher.first;
    assert.deepEqual(ready, { ready: true, pid: receipt.helperPid });
    const [parentLines, watcherLines] = await Promise.all([
      parent.done,
      watcher.done,
    ]);
    assert.deepEqual(parentLines, [receipt]);
    assert.deepEqual(watcherLines, [ready, { joined: true }]);
  },
);
