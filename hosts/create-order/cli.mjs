import { createOrder, startInvocation, workflowFailure } from './invocation.mjs';

export async function runOrderCli(args, { policy, save, stdout, stderr }) {
  const recorder = startInvocation('createOrder CLI', policy);
  stderr(`Invocation ${recorder.invocationId}`);

  async function finish(exitCode, outcome) {
    await save(recorder.finish({ ...outcome, transport: { kind: 'cli', exitCode } }));
    return exitCode;
  }

  let request;
  try {
    if (args.length !== 1) {
      stderr('Pass one JSON order request.');
      return finish(2, { status: 'failed', phase: 'decode' });
    }
    request = JSON.parse(args[0]);
  } catch {
    stderr('Expected a JSON order request.');
    return finish(2, { status: 'failed', phase: 'decode' });
  }

  let receipt;
  try {
    receipt = await createOrder(request, { recording: recorder });
  } catch (error) {
    const { message, cli, status, phase } = workflowFailure(error);
    stderr(message);
    return finish(cli, { status, phase });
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
