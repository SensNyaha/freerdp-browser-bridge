import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeSessionWorker } from '../../packages/node-bridge/dist/index.js';

const base = () => ({
  target: { host: 'rdp.example.test' },
  auth: { username: 'target-user', password: 'target-password-sentinel' },
});

function adapterFor(peer) {
  class Adapter extends NativeSessionWorker {
    createWorkerProcess() {
      return peer;
    }
  }
  return new Adapter({});
}

test('native adapter rejects invalid gateway and proxy routes before starting the child', async () => {
  for (const [route, code] of [
    [
      {
        gateway: { enabled: true, host: 'gateway.example.test' },
      },
      'INVALID_SESSION_CONFIG',
    ],
    [
      {
        gateway: {
          enabled: true,
          host: 'gateway.example.test',
          username: 'gateway-user',
        },
      },
      'INVALID_SESSION_CONFIG',
    ],
    [
      {
        gateway: {
          enabled: true,
          host: 'gateway.example.test',
          useSameCredentials: true,
          password: 'private-gateway-sentinel',
        },
      },
      'INVALID_SESSION_CONFIG',
    ],
    [
      {
        gateway: {
          enabled: true,
          host: 'gateway.example.test',
          useSameCredentials: true,
        },
        proxy: { type: 'http', host: 'proxy.example.test', port: 8080 },
      },
      'INVALID_SESSION_CONFIG',
    ],
    [
      { gateway: { enabled: false, host: 'gateway.example.test' } },
      'INVALID_SESSION_CONFIG',
    ],
    [
      {
        auth: {
          username: 'target-user',
          mode: 'restricted-admin',
          password: 'target-password-sentinel',
        },
      },
      'INVALID_SESSION_CONFIG',
    ],
    [{ proxy: null }, 'RDP_SETTING_NOT_IMPLEMENTED'],
  ]) {
    const calls = [];
    const peer = new EventEmitter();
    peer.start = async () => {
      calls.push('start');
      return { capabilities: { connectCore: true } };
    };
    peer.connect = async () => {
      calls.push('connect');
    };
    await assert.rejects(
      adapterFor(peer).start(
        { ...base(), ...route },
        new AbortController().signal,
      ),
      (error) => {
        assert.equal(error.code, code);
        assert.doesNotMatch(
          error.message,
          /example\.test|sentinel|gateway-user/,
        );
        return true;
      },
    );
    assert.deepEqual(calls, []);
  }
});

test('native adapter sends gateway routes only after capability admission', async () => {
  const routes = [
    {
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: true,
      },
    },
    {
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        useSameCredentials: false,
        username: 'gateway-user',
        password: 'private-gateway-sentinel',
      },
    },
    {
      gateway: {
        enabled: true,
        host: 'gateway.example.test',
        accessToken: 'private-token-sentinel',
      },
    },
    { gateway: { enabled: false } },
    {},
  ];
  for (const route of routes) {
    const gateway = route.gateway?.enabled === true;
    for (const support of gateway ? [false, true] : [false]) {
      const calls = [];
      const routesSeen = [];
      const peer = new EventEmitter();
      peer.start = async () => {
        calls.push('start');
        return {
          capabilities: {
            connectCore: true,
            ...(support ? { rdpGateway: true } : {}),
          },
        };
      };
      peer.connect = async (config) => {
        calls.push('connect');
        routesSeen.push(config.gateway);
      };
      const started = adapterFor(peer).start(
        { ...base(), ...route },
        new AbortController().signal,
      );
      if (support || !gateway) {
        await started;
        assert.deepEqual(calls, ['start', 'connect']);
        assert.deepEqual(routesSeen, [route.gateway]);
      } else {
        await assert.rejects(started, (error) => {
          assert.equal(error.code, 'RDP_SETTING_NOT_IMPLEMENTED');
          assert.doesNotMatch(error.message, /sentinel|example\.test/);
          return true;
        });
        assert.deepEqual(calls, ['start']);
        assert.deepEqual(routesSeen, []);
      }
    }
  }
});

test('native adapter sends restricted-admin routes only after policy and capability admission', async () => {
  const hash = '0123456789abcdef0123456789abcdef';
  const routes = [
    {
      auth: {
        username: 'target-user',
        mode: 'restricted-admin',
        password: 'private-password-sentinel',
      },
    },
    {
      auth: {
        username: 'target-user',
        mode: 'restricted-admin',
        passwordHash: hash,
      },
    },
  ];
  for (const route of routes) {
    for (const [policy, capability, accepted] of [
      [undefined, true, false],
      [{ restrictedAdmin: false }, true, false],
      [{ restrictedAdmin: true }, false, false],
      [{ restrictedAdmin: true }, true, true],
    ]) {
      const calls = [];
      const routesSeen = [];
      const policiesSeen = [];
      const peer = new EventEmitter();
      peer.start = async () => {
        calls.push('start');
        return {
          capabilities: {
            connectCore: true,
            ...(capability ? { rdpRestrictedAdmin: true } : {}),
          },
        };
      };
      peer.connect = async (config, _ports, connectPolicy) => {
        calls.push('connect');
        routesSeen.push(config.auth);
        policiesSeen.push(connectPolicy);
      };
      const started = adapterFor(peer).start(
        { ...base(), ...route },
        new AbortController().signal,
        policy,
      );
      if (accepted) {
        await started;
        assert.deepEqual(calls, ['start', 'connect']);
        assert.equal(routesSeen[0].mode, 'restricted-admin');
        assert.equal(routesSeen[0].passwordHash, route.auth.passwordHash);
        assert.deepEqual(policiesSeen, [policy]);
      } else {
        const admitted = policy?.restrictedAdmin === true;
        await assert.rejects(started, (error) => {
          assert.equal(
            error.code,
            admitted ? 'RDP_SETTING_NOT_IMPLEMENTED' : 'INVALID_SESSION_CONFIG',
          );
          assert.doesNotMatch(
            error.message,
            /sentinel|restricted-user|example/,
          );
          return true;
        });
        assert.deepEqual(calls, admitted ? ['start'] : []);
        assert.deepEqual(routesSeen, []);
      }
    }
  }
});

test('native adapter admits SSH jump only with host policy and authenticated proxy/server-name capabilities', async () => {
  const ssh = { host: 'jump.example.test', username: 'jump-user' };
  const sshJump = {
    allowedTargets: [
      { host: 'jump.example.test', port: 22, username: 'jump-user' },
    ],
    identityFile: '/host/keys/id_ed25519',
    knownHostsFile: '/host/keys/known_hosts',
  };
  const complete = {
    rdpServerName: true,
    rdpProxy: true,
    rdpProxyAuth: true,
  };
  for (const [policy, capabilities, expected] of [
    [undefined, complete, 'INVALID_SESSION_CONFIG'],
    [
      { sshJump: { ...sshJump, allowedTargets: [] } },
      complete,
      'INVALID_SESSION_CONFIG',
    ],
    [{ sshJump }, {}, 'RDP_SETTING_NOT_IMPLEMENTED'],
    [
      { sshJump },
      { ...complete, rdpServerName: false },
      'RDP_SETTING_NOT_IMPLEMENTED',
    ],
    [
      { sshJump },
      { ...complete, rdpProxy: false },
      'RDP_SETTING_NOT_IMPLEMENTED',
    ],
    [
      { sshJump },
      { ...complete, rdpProxyAuth: false },
      'RDP_SETTING_NOT_IMPLEMENTED',
    ],
    [{ sshJump }, complete, undefined],
  ]) {
    const calls = [];
    const seen = [];
    const peer = new EventEmitter();
    peer.start = async () => {
      calls.push('start');
      return {
        capabilities: {
          connectCore: true,
          ...capabilities,
        },
      };
    };
    peer.connect = async (config, _ports, policyValue) => {
      calls.push('connect');
      seen.push({ config, policy: policyValue });
    };
    const started = adapterFor(peer).start(
      { ...base(), ssh },
      new AbortController().signal,
      policy,
    );
    if (expected) {
      await assert.rejects(started, { code: expected });
      assert.deepEqual(
        calls,
        expected === 'RDP_SETTING_NOT_IMPLEMENTED' ? ['start'] : [],
      );
      assert.deepEqual(seen, []);
    } else {
      await started;
      assert.deepEqual(calls, ['start', 'connect']);
      assert.deepEqual(seen[0].config.ssh, ssh);
      assert.deepEqual(seen[0].policy, policy);
    }
  }
});

test('native adapter refuses gateway with a host printer cache binding', async () => {
  const calls = [];
  const peer = new EventEmitter();
  peer.start = async () => {
    calls.push('start');
    return { capabilities: { connectCore: true, rdpGateway: true } };
  };
  peer.connect = async () => {
    calls.push('connect');
  };
  const adapter = adapterFor(peer);
  adapter.bindHostPrinterCache({ attach() {} });
  await assert.rejects(
    adapter.start(
      {
        ...base(),
        gateway: {
          enabled: true,
          host: 'gateway.example.test',
          useSameCredentials: true,
        },
      },
      new AbortController().signal,
    ),
    { code: 'RDP_SETTING_NOT_IMPLEMENTED' },
  );
  assert.deepEqual(calls, []);
});

test('native adapter sends unauthenticated proxy settings only after capability admission', async () => {
  for (const type of ['http', 'socks5']) {
    for (const support of [false, true]) {
      const peer = new EventEmitter();
      const routes = [];
      peer.start = async () => ({
        capabilities: { connectCore: true, rdpProxy: support },
      });
      peer.connect = async (config) => {
        routes.push(config.proxy);
      };
      const proxy = { type, host: 'proxy.example.test', port: 8080 };
      const started = adapterFor(peer).start(
        {
          target: { host: 'rdp.example.test' },
          auth: {},
          proxy,
        },
        new AbortController().signal,
      );
      if (support) await started;
      else
        await assert.rejects(started, { code: 'RDP_SETTING_NOT_IMPLEMENTED' });
      assert.deepEqual(routes, support ? [proxy] : []);
    }
  }
});
