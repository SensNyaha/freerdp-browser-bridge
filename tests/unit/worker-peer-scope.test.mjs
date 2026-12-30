import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WorkerPeerScope,
  verifiedWorkerScope,
} from '../../packages/node-bridge/dist/worker-peer-scope.js';
const fingerprint = 'sha256:' + '12'.repeat(32);
const config = (host = 'Owned.Example.') => ({
  target: { host },
  auth: { username: 'owned', domain: 'DOMAIN' },
});
function scope(value = config(), patch = {}) {
  const worker = {},
    owner = new WorkerPeerScope(worker);
  owner.configure(value);
  owner.accept({
    port: value.target.port ?? 3389,
    fingerprint,
    untrusted: false,
    hostnameMismatch: false,
    ...patch,
  });
  return { worker, owner, key: verifiedWorkerScope(worker) };
}
test('trusted worker scope / simulated issuer: canonical direct DNS/IP and effective defaults are stable without reading credentials', () => {
  const baseline = scope().key;
  assert.match(baseline, /^[0-9a-f]{64}$/);
  assert.equal(scope(config('owned.example')).key, baseline);
  assert.equal(
    scope({
      ...config(),
      target: { host: 'owned.example', port: 3389 },
      security: {
        protocol: 'auto',
        certificatePolicy: 'strict',
        minimumTls: '1.2',
      },
    }).key,
    baseline,
  );
  assert.equal(
    scope({
      ...config(),
      security: { tlsSecurityLevel: 2 },
    }).key,
    baseline,
  );
  assert.equal(
    scope({ ...config(), gateway: { enabled: false } }).key,
    baseline,
  );
  assert.equal(
    scope({
      ...config(),
      target: { host: 'owned.example', serverName: 'owned.example' },
    }).key,
    baseline,
  );
  assert.equal(
    scope(config('2001:0db8:0:0:0:0:0:1')).key,
    scope(config('2001:db8::1')).key,
  );
  assert.equal(
    scope(config('täst.example')).key,
    scope(config('xn--tst-qla.example')).key,
  );
  let read = 0;
  const value = config();
  for (const key of ['password', 'passwordHash'])
    Object.defineProperty(value.auth, key, {
      get() {
        read++;
        throw new Error('PRIVATE-CREDENTIAL');
      },
    });
  assert.equal(scope(value).key, baseline);
  assert.equal(read, 0);
  assert.equal(
    scope({
      ...config(),
      auth: { ...config().auth, password: 'rotation' },
      display: { width: 1920, height: 1080 },
      quality: { profile: 'balanced' },
      diagnostics: {
        freeRdpLogLevel: 'TRACE',
        freeRdpLogFilters: ['com.freerdp.*:TRACE'],
      },
    }).key,
    baseline,
  );
});
test('trusted worker scope / simulated issuer: account, route, trust and certificate changes partition; unusual hosts never alias DNS', () => {
  const baseline = scope().key;
  const variants = [
    { ...config(), target: { host: 'other.example' } },
    { ...config(), target: { host: 'owned.example', port: 3390 } },
    { ...config(), target: { host: 'owned.example', preferIPv6: false } },
    { ...config(), target: { host: 'owned.example', forceIpVersion: null } },
    { ...config(), target: { host: 'owned.example', forceIpVersion: 4 } },
    { ...config(), auth: { username: 'other', domain: 'DOMAIN' } },
    { ...config(), auth: { username: 'owned', domain: 'OTHER' } },
    { ...config(), auth: { ...config().auth, mode: 'password' } },
    { ...config(), security: { protocol: 'tls' } },
    { ...config(), security: { minimumTls: '1.3' } },
    { ...config(), security: { certificatePolicy: 'prompt' } },
    { ...config(), security: { tlsSecurityLevel: 3 } },
    {
      ...config(),
      auth: { ...config().auth, mode: 'restricted-admin' },
    },
    {
      ...config(),
      target: { host: 'owned.example', serverName: 'other.example' },
    },
  ];
  for (const value of variants) assert.notEqual(scope(value).key, baseline);
  let restrictedReads = 0;
  const restricted = config();
  restricted.auth = {
    ...restricted.auth,
    mode: 'restricted-admin',
  };
  Object.defineProperty(restricted.auth, 'passwordHash', {
    get() {
      restrictedReads++;
      throw new Error('PRIVATE-PASSWORD-HASH');
    },
  });
  assert.notEqual(scope(restricted).key, baseline);
  assert.equal(restrictedReads, 0);
  for (const host of [
    'owned.example/path',
    'owned.example:3389',
    'owned.example#fragment',
    'owned.example?query',
    'user@owned.example',
    'owned.example..',
  ])
    assert.notEqual(scope(config(host)).key, baseline);
  assert.notEqual(
    scope(config('0127.0.0.1')).key,
    scope(config('87.0.0.1')).key,
  );
  assert.notEqual(
    scope(config('fe80::1%alpha')).key,
    scope(config('fe80::1%beta')).key,
  );
  assert.notEqual(
    scope(config(), { fingerprint: 'sha256:' + '34'.repeat(32) }).key,
    baseline,
  );
  const prompt = { ...config(), security: { certificatePolicy: 'prompt' } };
  assert.notEqual(scope(prompt, { untrusted: true }).key, scope(prompt).key);
  assert.notEqual(
    scope(prompt, { hostnameMismatch: true }).key,
    scope(prompt, { untrusted: true }).key,
  );
});
test('trusted worker scope / simulated issuer: object identity, one observation and retirement prevent snapshot/prototype reuse', () => {
  const worker = {},
    owner = new WorkerPeerScope(worker);
  assert.equal(verifiedWorkerScope(worker), undefined);
  owner.configure(config());
  assert.equal(verifiedWorkerScope(worker), undefined);
  owner.accept({
    port: 3389,
    fingerprint,
    untrusted: false,
    hostnameMismatch: false,
  });
  assert.ok(verifiedWorkerScope(worker));
  assert.equal(verifiedWorkerScope({ ...worker }), undefined);
  assert.equal(verifiedWorkerScope(Object.create(worker)), undefined);
  assert.equal(
    verifiedWorkerScope({ verifiedPeer: { port: 3389, fingerprint } }),
    undefined,
  );
  assert.throws(() => new WorkerPeerScope(worker), {
    code: 'HOST_PRINTER_CACHE_REFUSED',
  });
  owner.retire();
  owner.retire();
  assert.equal(verifiedWorkerScope(worker), undefined);
  assert.throws(() => owner.configure(config()), {
    code: 'HOST_PRINTER_CACHE_REFUSED',
  });
  assert.throws(
    () =>
      owner.accept({
        port: 3389,
        fingerprint,
        untrusted: false,
        hostnameMismatch: false,
      }),
    { code: 'HOST_PRINTER_CACHE_REFUSED' },
  );
});
test('trusted worker scope / simulated issuer: invalid metadata/phase is content-free and permanently invalidates admission', () => {
  for (const patch of [
    { port: 3390 },
    { fingerprint: 'PRIVATE-PEER' },
    { untrusted: 1 },
    { hostnameMismatch: 'false' },
    { untrusted: true },
  ]) {
    const worker = {},
      owner = new WorkerPeerScope(worker);
    owner.configure(config());
    assert.throws(
      () =>
        owner.accept({
          port: 3389,
          fingerprint,
          untrusted: false,
          hostnameMismatch: false,
          ...patch,
        }),
      { message: 'HOST_PRINTER_CACHE_REFUSED' },
    );
    assert.equal(verifiedWorkerScope(worker), undefined);
  }
  const duplicate = scope();
  assert.throws(
    () =>
      duplicate.owner.accept({
        port: 3389,
        fingerprint,
        untrusted: false,
        hostnameMismatch: false,
      }),
    { code: 'HOST_PRINTER_CACHE_REFUSED' },
  );
  assert.equal(verifiedWorkerScope(duplicate.worker), undefined);
  for (const value of [
    { ...config(), target: { host: 'owned.example', port: 0 } },
    { ...config(), auth: { username: 'x'.repeat(257) } },
    { ...config(), proxy: null },
    { ...config(), security: { protocol: 'rdp' } },
    { ...config(), security: { tlsSecurityLevel: 6 } },
    { ...config(), target: { host: 'owned.example', serverName: '' } },
    {
      ...config(),
      target: { host: 'owned.example', serverName: 'x'.repeat(254) },
    },
    {
      ...config(),
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
  ]) {
    const worker = {},
      owner = new WorkerPeerScope(worker);
    assert.throws(() => owner.configure(value), {
      message: 'HOST_PRINTER_CACHE_REFUSED',
    });
    assert.equal(verifiedWorkerScope(worker), undefined);
  }
});
