import { WorkflowRunError } from '@typicalday/owenflow';
import { normalizeMessage } from './normalize-message.ts';

async function main(args: string[]): Promise<number> {
  const [body] = args;
  if (args.length !== 1 || body === undefined) {
    console.error('Usage: npm run example -- \'{"message":"some text"}\'');
    return 2;
  }

  let request: unknown;
  try {
    request = JSON.parse(body);
  } catch {
    console.error('Expected a JSON argument.');
    return 2;
  }

  try {
    const result = await normalizeMessage(request);
    console.log(JSON.stringify(result));
    return 0;
  } catch (error) {
    if (error instanceof WorkflowRunError && error.phase === 'input') {
      console.error('Expected a nonblank message of at most 4096 characters.');
      return 2;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
