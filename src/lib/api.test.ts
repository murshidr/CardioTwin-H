import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { getMlStatusApi, isMlBridgeUnavailableError } from './api.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('ML bridge HTTP 503 is surfaced as a typed API error', async () => {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        error: 'The ML service is unavailable.',
        code: 'ML_BRIDGE_UNAVAILABLE',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  await assert.rejects(getMlStatusApi(), (error: unknown) => {
    assert.equal(isMlBridgeUnavailableError(error), true);
    assert.equal(error instanceof Error ? error.message : '', 'The ML service is unavailable.');
    return true;
  });
});
