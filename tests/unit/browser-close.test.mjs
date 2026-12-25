import test from 'node:test';
import assert from 'node:assert/strict';
import { closeOwnedBrowser } from '../fixtures/browser-close.mjs';

test('owned browser cleanup joins later contexts and the browser even when an earlier context refuses', async () => {
  const contextFailure = new Error('owned-context-refused');
  const contextEntered = Promise.withResolvers();
  const contextJoin = Promise.withResolvers();
  const browserEntered = Promise.withResolvers();
  const browserJoin = Promise.withResolvers();
  let browserClosing = false;
  let settled = false;
  const cleanup = closeOwnedBrowser({
    contexts: () => [
      {
        close: async () => {
          throw contextFailure;
        },
      },
      {
        close: async () => {
          contextEntered.resolve();
          await contextJoin.promise;
        },
      },
    ],
    close: async () => {
      browserClosing = true;
      browserEntered.resolve();
      await browserJoin.promise;
    },
  });
  cleanup.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await contextEntered.promise;
  assert.equal(browserClosing, false);
  assert.equal(settled, false);
  contextJoin.resolve();
  await browserEntered.promise;
  assert.equal(settled, false);
  browserJoin.resolve();
  await assert.rejects(cleanup, (error) => error === contextFailure);
  assert.equal(settled, true);
});

test('owned browser cleanup preserves both context enumeration and joined browser failures', async () => {
  const contextFailure = new Error('owned-context-list-refused');
  const browserFailure = new Error('owned-browser-refused');
  let attempted = false;
  await assert.rejects(
    closeOwnedBrowser({
      contexts: () => {
        throw contextFailure;
      },
      close: async () => {
        attempted = true;
        throw browserFailure;
      },
    }),
    (error) =>
      error instanceof AggregateError &&
      error.message === 'Owned browser cleanup failed' &&
      error.errors.length === 2 &&
      error.errors[0] === contextFailure &&
      error.errors[1] === browserFailure,
  );
  assert.equal(attempted, true);
});
