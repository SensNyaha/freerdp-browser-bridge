import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeSessionWorker } from '../../packages/node-bridge/dist/index.js';

test('native adapter refuses unsupported gateway and proxy routes before starting the child', async () => {
  const config = { target: { host: 'rdp.example.test' }, auth: {} };
  for (const route of [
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
    { gateway: { enabled: false } },
    { proxy: null },
    {},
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
    class Adapter extends NativeSessionWorker {
      createWorkerProcess() {
        return peer;
      }
    }
    const adapter = new Adapter({});
    const started = adapter.start(
      { ...config, ...route },
      new AbortController().signal,
    );
    if (Object.keys(route).length) {
      await assert.rejects(started, (error) => {
        assert.equal(error.code, 'RDP_SETTING_NOT_IMPLEMENTED');
        assert.doesNotMatch(error.message, /example\.test|sentinel/);
        return true;
      });
      assert.deepEqual(calls, []);
    } else {
      await started;
      assert.deepEqual(calls, ['start', 'connect']);
    }
  }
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
      class Adapter extends NativeSessionWorker {
        createWorkerProcess() {
          return peer;
        }
      }
      const proxy = { type, host: 'proxy.example.test', port: 8080 };
      const started = new Adapter({}).start(
        { target: { host: 'rdp.example.test' }, auth: {}, proxy },
        new AbortController().signal,
      );
      if (support) await started;
      else
        await assert.rejects(started, { code: 'RDP_SETTING_NOT_IMPLEMENTED' });
      assert.deepEqual(routes, support ? [proxy] : []);
    }
  }
});
