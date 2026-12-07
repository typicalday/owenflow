import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { WorkflowRunError } from '@typicalday/owenflow';
import type { InvocationOutcome } from '@typicalday/owenflow/recording';
import { createOrder } from '../create-order.ts';
import { startInvocation } from './recording.ts';
import type { RecordingOptions } from './recording.ts';

interface OrderCliOptions {
  readonly recording?: RecordingOptions;
  readonly stdout?: (line: string) => void;
  readonly stderr?: (line: string) => void;
}

export async function runOrderCli(
  args: readonly string[],
  { recording, stdout = console.log, stderr = console.error }: OrderCliOptions = {},
): Promise<number> {
  const recorder = recording && startInvocation('createOrder CLI', recording.policy);
  if (recorder) stderr(`Invocation ${recorder.invocationId}`);

  async function finish(exitCode: number, outcome: InvocationOutcome): Promise<number> {
    if (recorder) {
      await recording.save(recorder.finish({ ...outcome, transport: { kind: 'cli', exitCode } }));
    }
    return exitCode;
  }

  const [order] = args;
  if (args.length !== 1 || order === undefined) {
    stderr('Pass one JSON order request.');
    return finish(2, { status: 'failed', phase: 'decode' });
  }
  let request: unknown;
  try {
    request = JSON.parse(order);
  } catch {
    stderr('Expected a JSON order request.');
    return finish(2, { status: 'failed', phase: 'decode' });
  }

  let receipt;
  try {
    receipt = await createOrder(request, recorder && { recording: recorder });
  } catch (error) {
    const phase = error instanceof WorkflowRunError ? error.phase : 'runtime';
    if (phase === 'input') {
      stderr('Invalid order request.');
      return finish(2, { status: 'failed', phase });
    }
    if (phase === 'aborted') {
      stderr('Order request cancelled.');
      return finish(1, { status: 'cancelled', phase });
    }
    stderr('Order workflow failed.');
    return finish(1, { status: 'failed', phase });
  }

  try {
    stdout(JSON.stringify(receipt));
  } catch {
    stderr('Could not encode order receipt.');
    return finish(1, { status: 'failed', phase: 'encode' });
  }
  return finish(receipt.accepted ? 0 : 3, {
    status: 'succeeded', outputs: [{ port: 'receipt', transport: 'stdout' }],
  });
}

function isMainScript(entrypoint: string | undefined): boolean {
  if (entrypoint === undefined) return false;
  const modulePath = fileURLToPath(import.meta.url);
  if (entrypoint === modulePath) return true;
  try {
    return realpathSync(entrypoint) === modulePath;
  } catch {
    return false;
  }
}

if (isMainScript(process.argv[1])) {
  process.exitCode = await runOrderCli(process.argv.slice(2));
}
