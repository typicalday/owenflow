import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from './run.ts';

test('normalizes whitespace and counts words in a validated message', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await normalize({ inputs: { request: { message: 'Three\twords\u00a0here.' } }, signal }),
    { result: { message: 'Three words here.', words: 3 } });
  assert.deepEqual(await normalize({ inputs: { request: { message: '🌊' } }, signal }),
    { result: { message: '🌊', words: 1 } });
});
