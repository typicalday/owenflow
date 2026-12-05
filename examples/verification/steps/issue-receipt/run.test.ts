import assert from 'node:assert/strict';
import { test } from 'node:test';
import { issueReceipt } from './run.ts';

test('issues a receipt for the supplied upload identifier', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await issueReceipt({ inputs: { uploadId: 'upload-42' }, signal }),
    { receipt: 'accepted:upload-42' });
});
