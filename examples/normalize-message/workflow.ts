import { compileWorkflow, StepDefinition } from '@typicalday/owenflow';
import { messageInput, normalizedMessage } from './artifacts.ts';
import { normalizeMessageStep } from './steps/normalize-message/contract.ts';
import { normalize } from './steps/normalize-message/run.ts';

export const normalizeWorkflow = compileWorkflow({
  inputs: { request: messageInput },
  steps: [new StepDefinition({ ...normalizeMessageStep, run: normalize })],
  outputs: { result: normalizedMessage },
});
