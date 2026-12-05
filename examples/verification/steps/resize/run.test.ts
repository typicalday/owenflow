import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resizeImage } from './run.ts';

test('resizes a portrait proportionally within the requested maximum', async () => {
  const signal = new AbortController().signal;
  const image = { width: 600, height: 1200 };
  assert.deepEqual(await resizeImage({ inputs: { image, maxEdge: 320 }, signal }),
    { plan: { width: 160, height: 320, orientation: 'portrait' } });
  assert.deepEqual(await resizeImage({ inputs: { image, maxEdge: 640 }, signal }),
    { plan: { width: 320, height: 640, orientation: 'portrait' } });
});

test('preserves original orientation when rounded sides would be equal', async () => {
  const signal = new AbortController().signal;
  const image = { width: 1001, height: 1000 };
  assert.deepEqual(await resizeImage({ inputs: { image, maxEdge: 320 }, signal }),
    { plan: { width: 320, height: 319, orientation: 'landscape' } });
});
