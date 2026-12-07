import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { compileWorkflow, defineArtifact, runWorkflow } from '@typicalday/owenflow';
import { createInvocationRecorder } from '@typicalday/owenflow/recording';
import { decodeInvocationRecord } from '@typicalday/owenflow/recording/format';

const input = defineArtifact('message', { type: 'string' });
const workflow = compileWorkflow({ inputs: { message: input }, outputs: { reply: input }, steps: [] });
const recorder = createInvocationRecorder({ workflow, entrypoint: 'cli', workflowName: 'echo', workflowRevision: 'v1' });
await runWorkflow(workflow, { recording: recorder, inputs: { message: 'private-message' } });
const record = recorder.finish({ status: 'succeeded', outputs: [{ port: 'reply', transport: 'stdout' }],
  transport: { kind: 'cli', exitCode: 0 } });
const encoded = JSON.stringify(record);
assert.deepEqual(decodeInvocationRecord(JSON.parse(encoded)), record);
assert.ok(!encoded.includes('private-message'));

const cli = process.argv[2];
if (cli === undefined) {
  await assert.rejects(import('@typicalday/owenflow-inspect/filesystem'), { code: 'ERR_MODULE_NOT_FOUND' });
  await assert.rejects(import('@typicalday/owenflow/adapters/filesystem'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
} else {
  const { fileRecordingSink, loadRecording } = await import('@typicalday/owenflow-inspect/filesystem');
  const directory = 'recordings';
  await fileRecordingSink(directory).write(record);
  assert.deepEqual(await loadRecording(directory, record.invocationId), record);

  const child = spawn(process.execPath, [cli, directory, '--run', record.invocationId], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'close');
  const lines = createInterface({ input: child.stdout });
  const started = new Promise((resolve) => {
    lines.on('line', (line) => {
      if (line.startsWith('http://127.0.0.1:')) resolve(line);
    });
  });
  const deadline = AbortSignal.timeout(5_000);
  try {
    const url = new URL(await Promise.race([
      started,
      exited.then(([code]) => { throw new Error(`Inspector exited during startup: ${code}`); }),
      once(deadline, 'abort').then(() => { throw deadline.reason; }),
    ]));
    assert.equal(url.searchParams.get('run'), record.invocationId);
    const page = await fetch(url, { signal: deadline });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Owenflow Run Inspector/);
    const saved = await fetch(new URL(`/api/recordings/${record.invocationId}`, url), { signal: deadline });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), record);
  } finally {
    lines.close();
    child.kill();
    await exited;
  }
}
