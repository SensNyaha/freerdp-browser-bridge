import { closeOwnedBrowser } from '../fixtures/browser-close.mjs';
import { listenBrowserHttp } from '../fixtures/browser-port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import {
  encodePcmAudioRecords,
  encodePcmAudioStateRecord,
} from '../../packages/protocol/dist/index.js';

async function pcmServer() {
  const names = ['pcm-playback.js', 'pcm-worklet.js', 'pcm-queue.js'];
  const files = new Map(
    await Promise.all(
      names.map(async (name) => [
        '/' + name,
        await readFile('apps/reference-harness/' + name),
      ]),
    ),
  );
  const server = createServer((request, response) => {
    response.setHeader(
      'Content-Type',
      files.has(request.url) ? 'text/javascript' : 'text/html',
    );
    response.end(
      files.get(request.url) ?? '<button id="start">Start audio</button>',
    );
  });
  await listenBrowserHttp(server);
  return server;
}

test(
  'Edge PCM record credit: actual Worklet admission grants each wire ACK; Close resets before ACK and context loss grants none',
  { skip: process.platform !== 'win32', timeout: 45000 },
  async () => {
    const server = await pcmServer();
    let browser, page;
    try {
      browser = await chromium.launch({
        channel: 'msedge',
        headless: true,
        timeout: 5000,
      });
      page = await browser.newPage();
      page.setDefaultTimeout(3000);
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.evaluate(() => {
        document.querySelector('#start').onclick = () => {
          window.audio = new AudioContext({ sampleRate: 48000 });
          window.resumed = window.audio.resume();
        };
      });
      await page.click('#start');
      await page.evaluate(async () => {
        await window.resumed;
        const { createPcmPlayback } = await import('/pcm-playback.js');
        window.acks = [];
        window.failures = [];
        window.sender = await createPcmPlayback(window.audio, {
          sourceStatus: true,
          recordCredit: true,
          onRecordAck: (sequence) => window.acks.push(sequence),
          onFailure: (reason) => window.failures.push(reason),
        });
      });
      const cfg = {
        epoch: 1n,
        codec: 'pcm',
        sampleRate: 48000,
        channels: 2,
        sampleFormat: 's16le',
        packetFrames: 960,
      };
      const records = [
        encodePcmAudioStateRecord(
          {
            enabled: true,
            availability: 'ready',
            revision: 1n,
            epoch: 1n,
            timestampUs: 5000000n,
          },
          0,
        ),
        ...encodePcmAudioRecords(
          cfg,
          {
            epoch: 1n,
            timestampUs: 0n,
            frames: 960,
            silenceFrames: 0,
            discontinuity: true,
            pcm: Buffer.alloc(3840),
          },
          1,
          true,
        ),
        encodePcmAudioStateRecord(
          {
            enabled: true,
            availability: 'closed',
            revision: 2n,
            epoch: 1n,
            timestampUs: 5000001n,
          },
          3,
        ),
      ];
      for (let i = 0; i < records.length; i++) {
        const immediate = await page.evaluate(
          (bytes) => ({
            accepted: window.sender.record(new Uint8Array(bytes).buffer),
            acks: [...window.acks],
            snapshot: window.sender.snapshot(),
          }),
          Array.from(records[i]),
        );
        assert.equal(immediate.accepted, true);
        assert.deepEqual(
          immediate.acks,
          Array.from({ length: i }, (_, n) => n),
        );
        assert.equal(immediate.snapshot.recordInFlight, 1);
        await page.waitForFunction(
          (count) => window.acks.length === count,
          i + 1,
        );
      }
      await page.evaluate(() => window.sender.requestStats());
      await page.waitForFunction(
        () =>
          window.sender.snapshot().remote && !window.sender.snapshot().inFlight,
      );
      const stopped = await page.evaluate(() => ({
        acks: window.acks,
        snapshot: window.sender.snapshot(),
      }));
      assert.deepEqual(stopped.acks, [0, 1, 2, 3]);
      assert.equal(stopped.snapshot.remote.queuedFrames, 0);
      assert.equal(stopped.snapshot.remote.packets, 1);
      assert.equal(stopped.snapshot.remote.invalidCalls, 0);
      assert.equal(stopped.snapshot.source.availability, 'closed');
      await page.evaluate(() => window.audio.suspend());
      await page.waitForFunction(() => window.sender.snapshot().closed);
      const retired = await page.evaluate(async () => {
        await window.sender.close();
        return {
          acks: window.acks,
          failures: window.failures,
          state: window.audio.state,
        };
      });
      assert.deepEqual(retired.acks, [0, 1, 2, 3]);
      assert.deepEqual(retired.failures, ['context']);
      assert.equal(retired.state, 'closed');
    } finally {
      await page?.close();
      server.closeAllConnections();
      await closeOwnedBrowser(browser);
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

test(
  'Edge PCM port owner: actual RWB1 burst credit, epoch reset and context-loss cleanup',
  { skip: process.platform !== 'win32', timeout: 45000 },
  async () => {
    const server = await pcmServer();
    let browser, page;
    try {
      browser = await chromium.launch({
        channel: 'msedge',
        headless: true,
        timeout: 5000,
      });
      page = await browser.newPage();
      page.setDefaultTimeout(3000);
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.evaluate(() => {
        document.querySelector('#start').onclick = () => {
          window.audio = new AudioContext({ sampleRate: 48000 });
          window.resumed = window.audio.resume();
        };
      });
      await page.click('#start');
      await page.evaluate(async () => {
        await window.resumed;
        const { createPcmPlayback } = await import('/pcm-playback.js');
        window.failures = [];
        window.sender = await createPcmPlayback(window.audio, {
          onFailure: (reason) => window.failures.push(reason),
        });
      });
      const configuration = {
        epoch: 1n,
        codec: 'pcm',
        sampleRate: 48000,
        channels: 2,
        sampleFormat: 's16le',
        packetFrames: 960,
      };
      const frame = (index, epoch = 1n) => ({
        epoch,
        timestampUs: BigInt(index) * 20000n,
        frames: 960,
        silenceFrames: 0,
        discontinuity: index === 0 || epoch === 2n,
        pcm: Buffer.alloc(3840),
      });
      const records = encodePcmAudioRecords(configuration, frame(0), 0, true);
      for (let index = 1; index < 100; index++)
        records.push(
          ...encodePcmAudioRecords(
            configuration,
            frame(index),
            index + 1,
            false,
          ),
        );
      const burst = await page.evaluate(
        (records) => {
          const accepted = records.every((bytes) =>
            window.sender.record(new Uint8Array(bytes).buffer),
          );
          return { accepted, snapshot: window.sender.snapshot() };
        },
        records.map((record) => Array.from(record)),
      );
      assert.equal(burst.accepted, true);
      assert.equal(burst.snapshot.inFlight, 1);
      assert.equal(burst.snapshot.pendingPacketBytes, 3840);
      assert.equal(burst.snapshot.replacedPackets, 99);
      await page.waitForFunction(() => window.sender.snapshot().inFlight === 0);
      await page.evaluate(() => window.sender.requestStats());
      await page.waitForFunction(
        () => window.sender.snapshot().remote !== undefined,
      );
      const first = await page.evaluate(() => window.sender.snapshot());
      assert.equal(first.remote.packets, 1);
      assert.equal(first.remote.queuedFrames, 960);
      assert.equal(first.inFlight, 0);
      const next = encodePcmAudioRecords(
        { ...configuration, epoch: 2n },
        frame(100, 2n),
        101,
        true,
      );
      await page.evaluate(
        (records) => {
          for (const bytes of records) {
            if (!window.sender.record(new Uint8Array(bytes).buffer))
              throw new Error('Epoch refused');
          }
        },
        next.map((record) => Array.from(record)),
      );
      await page.waitForFunction(() => window.sender.snapshot().inFlight === 0);
      await page.evaluate(() => window.sender.requestStats());
      await page.waitForFunction(
        () => window.sender.snapshot().remote?.configurations === 2,
      );
      const second = await page.evaluate(() => window.sender.snapshot());
      assert.equal(second.remote.packets, 2);
      assert.equal(second.remote.queuedFrames, 960);
      assert.equal(second.remote.resetDiscardedFrames, 960);
      await page.evaluate(() => window.audio.suspend());
      await page.waitForFunction(() => window.sender.snapshot().closed);
      const closed = await page.evaluate(async () => {
        await window.sender.close();
        return {
          state: window.audio.state,
          snapshot: window.sender.snapshot(),
          failures: window.failures,
        };
      });
      assert.equal(closed.state, 'closed');
      assert.equal(closed.snapshot.closed, true);
      assert.equal(closed.snapshot.pendingPacketBytes, 0);
      assert.equal(closed.snapshot.inFlight, 0);
      assert.deepEqual(closed.failures, ['context']);
    } finally {
      await page?.close();
      server.closeAllConnections();
      await closeOwnedBrowser(browser);
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

test(
  'Edge PCM source status: actual worklet flushes Close without samples and recovers the reserved epoch',
  { skip: process.platform !== 'win32', timeout: 45000 },
  async () => {
    const server = await pcmServer();
    let browser, page;
    try {
      browser = await chromium.launch({
        channel: 'msedge',
        headless: true,
        timeout: 5000,
      });
      page = await browser.newPage();
      page.setDefaultTimeout(3000);
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.evaluate(() => {
        document.querySelector('#start').onclick = () => {
          window.audio = new AudioContext({ sampleRate: 48000 });
          window.resumed = window.audio.resume();
        };
      });
      await page.click('#start');
      await page.evaluate(async () => {
        await window.resumed;
        const { createPcmPlayback } = await import('/pcm-playback.js');
        window.failures = [];
        window.sender = await createPcmPlayback(window.audio, {
          sourceStatus: true,
          onFailure: (reason) => window.failures.push(reason),
        });
      });
      const source = (sequence, availability, revision, epoch, timestampUs) =>
        encodePcmAudioStateRecord(
          { enabled: true, availability, revision, epoch, timestampUs },
          sequence,
        );
      const audio = (sequence, index, epoch) =>
        encodePcmAudioRecords(
          {
            epoch,
            codec: 'pcm',
            sampleRate: 48000,
            channels: 2,
            sampleFormat: 's16le',
            packetFrames: 960,
          },
          {
            epoch,
            timestampUs: BigInt(index) * 20000n,
            frames: 960,
            silenceFrames: 0,
            discontinuity: true,
            pcm: Buffer.alloc(3840, index + 1),
          },
          sequence,
          true,
        );
      const submit = async (records) => {
        assert.equal(
          await page.evaluate(
            (records) =>
              records.every((bytes) =>
                window.sender.record(new Uint8Array(bytes).buffer),
              ),
            records.map((record) => Array.from(record)),
          ),
          true,
        );
        await page.waitForFunction(
          () => window.sender.snapshot().inFlight === 0,
        );
      };
      const snapshot = async () => {
        assert.equal(
          await page.evaluate(() => window.sender.requestStats()),
          true,
        );
        await page.waitForFunction(
          () => window.sender.snapshot().inFlight === 0,
        );
        return page.evaluate(() => window.sender.snapshot());
      };
      await submit([source(0, 'ready', 1n, 1n, 0n), ...audio(1, 0, 1n)]);
      const first = await snapshot();
      assert.equal(first.remote.queuedFrames, 960);
      assert.equal(first.remote.packets, 1);
      assert.equal(first.source.awaitingConfig, false);
      await submit([source(3, 'closed', 2n, 2n, 1000n)]); // No new config/sample arrives.
      const closed = await snapshot();
      assert.equal(closed.remote.queuedFrames, 0);
      assert.equal(closed.remote.resetDiscardedFrames, 960);
      assert.equal(closed.remote.playedFrames, 0);
      assert.equal(closed.source.availability, 'closed');
      assert.equal(closed.source.awaitingConfig, true);
      assert.equal(closed.closed, false);
      await submit([
        source(4, 'suspended', 3n, 2n, 2000n),
        source(5, 'waiting', 4n, 2n, 3000n),
        source(6, 'ready', 5n, 2n, 50000n),
        ...audio(7, 1, 2n), // PCM capture precedes status observation, as in native ownership.
      ]);
      const recovered = await snapshot();
      assert.equal(recovered.source.epoch, '2');
      assert.equal(recovered.remote.configurations, 2);
      assert.equal(recovered.remote.packets, 2);
      assert.equal(recovered.remote.queuedFrames, 960);
      assert.equal(recovered.remote.invalidCalls, 0);
      assert.equal(recovered.remote.resetDiscardedFrames, 960);
      assert.equal(recovered.pendingPacketBytes, 0);
      assert.equal(
        await page.evaluate(
          (bytes) => window.sender.record(new Uint8Array(bytes).buffer),
          Array.from(source(9, 'ready', 5n, 2n, 60000n)),
        ),
        false,
      ); // Revision replay retires ownership.
      const retired = await page.evaluate(async () => {
        await window.sender.close();
        return {
          state: window.audio.state,
          failures: window.failures,
          snapshot: window.sender.snapshot(),
        };
      });
      assert.equal(retired.state, 'closed');
      assert.equal(retired.snapshot.pendingPacketBytes, 0);
      assert.equal(retired.snapshot.inFlight, 0);
      assert.deepEqual(retired.failures, ['protocol']);
    } finally {
      await page?.close();
      server.closeAllConnections();
      await closeOwnedBrowser(browser);
      await new Promise((resolve) => server.close(resolve));
    }
  },
);
