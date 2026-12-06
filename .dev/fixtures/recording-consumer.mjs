import assert from 'node:assert/strict';
import { compileWorkflow, defineArtifact, runWorkflow } from '@typicalday/owenflow';
import { createInvocationRecorder } from '@typicalday/owenflow/recording';
import { decodeInvocationRecord } from '@typicalday/owenflow/recording/format';
import { fileRecordingSink, loadRecording } from '@typicalday/owenflow/adapters/filesystem';

const input = defineArtifact('message', { type: 'string' });
const workflow = compileWorkflow({ inputs: { message: input }, outputs: { reply: input }, steps: [] });
const recorder = createInvocationRecorder({ workflow, entrypoint: 'cli', workflowName: 'echo', workflowRevision: 'v1' });
await runWorkflow(workflow, { recording: recorder, inputs: { message: 'private-message' } });
const record = recorder.finish({ status: 'succeeded', outputs: [{ port: 'reply', transport: 'stdout' }],
  transport: { kind: 'cli', exitCode: 0 } });
await fileRecordingSink('recordings').write(record);
const saved = await loadRecording('recordings', record.invocationId);
assert.deepEqual(decodeInvocationRecord(saved), record);
assert.ok(!JSON.stringify(saved).includes('private-message'));
