import { WorkflowRunError } from '@typicalday/owenflow';
import { createOrder } from './workflow.ts';

async function main(args: string[]): Promise<number> {
  const [order] = args;
  if (args.length !== 1 || order === undefined) {
    console.error('Pass one JSON order request.');
    return 2;
  }

  let request: unknown;
  try {
    request = JSON.parse(order);
  } catch {
    console.error('Expected a JSON order request.');
    return 2;
  }

  try {
    const { outputs } = await createOrder(request);
    console.log(JSON.stringify(outputs.receipt));
    return outputs.receipt.accepted ? 0 : 3;
  } catch (error) {
    if (error instanceof WorkflowRunError && error.phase === 'input') {
      console.error('Invalid order request.');
      return 2;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
