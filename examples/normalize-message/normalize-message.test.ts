import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { messageInput, normalizedMessage } from './artifacts.ts';
import app from './http.ts';
import { normalizeMessage } from './normalize-message.ts';
import { normalizeMessageStep } from './steps/normalize-message/contract.ts';
import type { NormalizeMessageHandler } from './steps/normalize-message/contract.ts';
import { compileWorkflow, defineStep, runWorkflow, WorkflowRunError } from '@typicalday/owenflow';

function post(body: string) {
  return app.request('/normalize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

function cli(body: string) {
  return spawnSync(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    '--experimental-strip-types',
    fileURLToPath(new URL('./cli.ts', import.meta.url)),
    body,
  ], { encoding: 'utf8' });
}

test('Hono, the programmatic entry point, and the CLI normalize the same workflow input', async () => {
  const request = { message: '  hello\n Owenflow\tworld  ' };
  const expected = { message: 'hello Owenflow world', words: 3 };

  const response = await post(JSON.stringify(request));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), expected);
  assert.deepEqual(await normalizeMessage(request), expected);

  const command = cli(JSON.stringify(request));
  assert.equal(command.status, 0, command.stderr);
  assert.deepEqual(JSON.parse(command.stdout), expected);
});

test('the HTTP and CLI adapters reject malformed JSON and preserve the workflow input boundary', async () => {
  const malformed = await post('{oops');
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: 'Expected a JSON request body.' });
  const failedCli = cli('{oops');
  assert.equal(failedCli.status, 2);
  assert.equal(failedCli.stdout, '');
  assert.match(failedCli.stderr, /Expected a JSON argument/u);

  for (const invalid of [null, { message: ' ' }, { message: 'a', words: 4 }, { message: 'x'.repeat(4097) }]) {
    const response = await post(JSON.stringify(invalid));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Expected a nonblank message of at most 4096 characters.' });
    await assert.rejects(normalizeMessage(invalid), (error) =>
      error instanceof WorkflowRunError && error.phase === 'input');
  }
  const invalidCli = cli('{"message":" "}');
  assert.equal(invalidCli.status, 2);
  assert.equal(invalidCli.stdout, '');
  assert.match(invalidCli.stderr, /Expected a nonblank message/u);
});

test('the trusted contract rejects schema-invalid output from a type-compatible handler', async () => {
  const invalidHandler: NormalizeMessageHandler = ({ inputs }) => ({
    result: { message: inputs.request.message, words: 0 },
  });
  const workflow = compileWorkflow({
    inputs: { request: messageInput },
    steps: [defineStep({ ...normalizeMessageStep, run: invalidHandler })],
    outputs: { result: normalizedMessage },
  });

  await assert.rejects(runWorkflow(workflow, { inputs: { request: { message: 'hello Owenflow' } } }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, 'step');
    assert.deepEqual(error.trace.map(({ stepId, status }) => ({ stepId, status })), [
      { stepId: 'normalize-message', status: 'started' },
      { stepId: 'normalize-message', status: 'failed' },
    ]);
    return true;
  });
});
