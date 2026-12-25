import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { userInfo } from 'node:os';

const binaries = process.env.BRIDGE_TEST_BINARY_DIR;
const enabled =
  process.platform === 'linux' &&
  binaries &&
  process.env.BRIDGE_ACTUAL_CUPSD_TEST === '1';

// Keep timeout failure pending until the child has actually been reaped.
async function probe(command, args) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '',
      stderr = '',
      failure;
    const timer = setTimeout(() => {
      failure = new Error('OWNED_CUPSD_PROBE_DEADLINE');
      child.kill('SIGKILL');
    }, 10000);
    child.on('error', (error) => {
      failure = error;
    });
    for (const [stream, append] of [
      [
        child.stdout,
        (block) => {
          stdout += block;
          return stdout.length;
        },
      ],
      [
        child.stderr,
        (block) => {
          stderr += block;
          return stderr.length;
        },
      ],
    ])
      stream.on('data', (block) => {
        if (append(block) > 4096) {
          failure = new Error('OWNED_CUPSD_PROBE_OUTPUT_LIMIT');
          stream.removeAllListeners('data');
          stream.resume();
          child.kill('SIGKILL');
        }
      });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else done({ code, stdout, stderr });
    });
  });
}

test(
  'CUPS actual private scheduler captures an exact owned document',
  {
    skip:
      !enabled &&
      'requires Linux, native fixtures and BRIDGE_ACTUAL_CUPSD_TEST=1',
    timeout: 40000,
  },
  async (t) => {
    assert.notEqual(process.getuid(), 0, 'unprivileged scheduler required');
    const username = userInfo().username;
    assert.match(username, /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/);
    const group = spawnSync('/usr/bin/id', ['-gn'], {
      encoding: 'utf8',
      timeout: 2000,
      maxBuffer: 1024,
    });
    assert.equal(group.status, 0);
    const groupname = group.stdout.trim();
    assert.match(groupname, /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/);
    const binaryRoot = realpathSync(resolve(binaries));
    const daemonPath = realpathSync(
      process.env.BRIDGE_CUPSD_EXECUTABLE || '/usr/sbin/cupsd',
    );
    const execHelper = realpathSync(
      process.env.BRIDGE_CUPS_EXEC_HELPER || '/usr/lib/cups/daemon/cups-exec',
    );
    const dataDir = realpathSync(
      process.env.BRIDGE_CUPS_DATA_DIR || '/usr/share/cups',
    );
    // Config directives are line-oriented. These are trusted local tool paths only.
    for (const path of [binaryRoot, daemonPath, execHelper, dataDir])
      assert.match(path, /^\/[a-zA-Z0-9_./-]+$/);
    const root = '/tmp/bridge-cups-owned-' + randomBytes(6).toString('hex');
    mkdirSync(root, { mode: 0o700 });
    let buildRoot,
      daemon,
      closed = false,
      daemonCode,
      passed = false,
      log;
    t.after(async () => {
      let forced = false;
      if (daemon && !closed) {
        daemon.kill('SIGTERM');
        for (let n = 0; n < 100 && !closed; n++) await sleep(25);
        if (!closed) {
          forced = true;
          daemon.kill('SIGKILL');
        }
        for (let n = 0; n < 100 && !closed; n++) await sleep(25);
      }
      if (log !== undefined) closeSync(log);
      if (!passed || forced || (daemon && (!closed || daemonCode !== 0))) {
        t.diagnostic(
          `Owned CUPS diagnostics retained: ${root}; ${buildRoot || 'no executable directory'}`,
        );
      } else {
        // Delete only the two exact directories created by this test, never binaryRoot.
        assert.match(root, /^\/tmp\/bridge-cups-owned-[a-f0-9]{12}$/);
        assert.equal(dirname(buildRoot), binaryRoot);
        assert.equal(lstatSync(root).isDirectory(), true);
        assert.equal(lstatSync(buildRoot).isDirectory(), true);
        rmSync(root, { recursive: true });
        rmSync(buildRoot, { recursive: true });
      }
      if (daemon) {
        assert.equal(forced, false, 'CUPS needed forced termination');
        assert.equal(closed, true, 'CUPS child not joined');
        assert.equal(daemonCode, 0, 'CUPS did not exit normally');
      }
    });
    buildRoot = mkdtempSync(join(binaryRoot, 'owned-cups-exec-'));
    chmodSync(buildRoot, 0o700);
    for (const name of ['backend', 'daemon'])
      mkdirSync(join(buildRoot, name), { mode: 0o700 });
    copyFileSync(
      join(binaryRoot, 'fixture-cups-capture'),
      join(buildRoot, 'backend/bridgecapture'),
    );
    chmodSync(join(buildRoot, 'backend/bridgecapture'), 0o700);
    symlinkSync(execHelper, join(buildRoot, 'daemon/cups-exec'));
    for (const name of ['etc', 'state', 'cache', 'spool', 'tmp', 'ssl'])
      mkdirSync(join(root, name), { mode: 0o700 });
    const files = `User ${username}
Group ${groupname}
SystemGroup ${groupname}
ServerRoot ${root}/etc
StateDir ${root}/state
CacheDir ${root}/cache
RequestRoot ${root}/spool
TempDir ${root}/tmp
ServerBin ${buildRoot}
DataDir ${dataDir}
DocumentRoot ${dataDir}
ServerKeychain ${root}/ssl
AccessLog ${root}/access.log
ErrorLog ${root}/error.log
PageLog ${root}/page.log
CreateSelfSignedCerts No
FileDevice No
ConfigFilePerm 0600
LogFilePerm 0600
FatalErrors config listen permissions
`;
    const config = `ServerName localhost
ServerAlias localhost
Listen ${root}/cups.sock
Browsing No
WebInterface No
DefaultEncryption Never
DefaultShared No
LogLevel debug
MaxLogSize 1048576
PreserveJobHistory Yes
PreserveJobFiles No
MaxJobs 32
MaxJobsPerUser 32
MaxActiveJobs 16
JobKillDelay 1
<Location />
Order deny,allow
Allow all
</Location>
<Policy default>
<Limit All>
Order deny,allow
Allow all
</Limit>
</Policy>
`;
    const printer = `<Printer BridgeOwned>
PrinterId 1
Info Owned file capture only
DeviceURI bridgecapture:${root}/capture.bin
State Idle
Accepting Yes
Shared No
JobSheets none none
OpPolicy default
ErrorPolicy abort-job
</Printer>
`;
    for (const [name, text] of [
      ['cups-files.conf', files],
      ['cupsd.conf', config],
      ['etc/printers.conf', printer],
    ])
      writeFileSync(join(root, name), text, { flag: 'wx', mode: 0o600 });
    const args = [
      '-c',
      join(root, 'cupsd.conf'),
      '-s',
      join(root, 'cups-files.conf'),
    ];
    const syntax = spawnSync(daemonPath, ['-t', ...args], {
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 65536,
    });
    assert.equal(syntax.status, 0, syntax.stderr);
    log = openSync(join(root, 'console.log'), 'wx', 0o600);
    daemon = spawn(daemonPath, ['-f', ...args], {
      stdio: ['ignore', log, log],
    });
    let spawnError;
    daemon.on('error', (error) => {
      spawnError = error;
    });
    daemon.on('close', (code) => {
      closed = true;
      daemonCode = code;
    });
    for (
      let n = 0;
      n < 100 && !existsSync(join(root, 'cups.sock')) && !closed;
      n++
    )
      await sleep(25);
    assert.ifError(spawnError);
    assert.equal(closed, false, 'private scheduler failed to start');
    assert.equal(existsSync(join(root, 'cups.sock')), true);
    chmodSync(join(root, 'cups.sock'), 0o600);
    const canceled = await probe(join(binaryRoot, 'fixture-cups-print'), [
      join(root, 'cups.sock'),
      'abort',
      '1000',
    ]);
    assert.equal(canceled.code, 0, canceled.stderr);
    assert.equal(canceled.stderr, '');
    const canceledValues = JSON.parse(canceled.stdout);
    for (const key of [
      'open',
      'cancel',
      'shutdown',
      'active',
      'retained',
      'charged',
    ])
      assert.equal(canceledValues[key], 0, `abort ${key}: ${canceled.stdout}`);
    assert.equal(
      existsSync(join(root, 'capture.bin')),
      false,
      'canceled job reached capture',
    );
    const result = await probe(join(binaryRoot, 'fixture-cups-print'), [
      join(root, 'cups.sock'),
      'normal',
      '1000',
    ]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stderr, '');
    const values = JSON.parse(result.stdout);
    for (const key of [
      'open',
      'write',
      'finish',
      'shutdown',
      'active',
      'retained',
    ])
      assert.equal(values[key], 0, `${key}: ${result.stdout}`);
    assert.equal(values.charged, 65536);
    for (
      let n = 0;
      n < 200 && !existsSync(join(root, 'capture.done')) && !closed;
      n++
    )
      await sleep(25);
    assert.equal(
      existsSync(join(root, 'capture.done')),
      true,
      'owned capture not complete',
    );
    const actual = readFileSync(join(root, 'capture.bin'));
    const expected = Buffer.from(
      Array.from({ length: 65536 }, (_, i) => (i * 31 + 17) & 255),
    );
    try {
      assert.deepEqual(actual, expected);
      t.diagnostic(
        JSON.stringify({
          actualCupsd: true,
          capturedBytes: actual.length,
          sha256: createHash('sha256').update(actual).digest('hex'),
          cupsdSha256: createHash('sha256')
            .update(readFileSync(daemonPath))
            .digest('hex'),
          physicalPrinter: false,
        }),
      );
    } finally {
      actual.fill(0);
      expected.fill(0);
    }
    passed = true;
  },
);
