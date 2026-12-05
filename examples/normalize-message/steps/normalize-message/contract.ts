import type { Step } from '@typicalday/owenflow/step-api';
import { messageInput, normalizedMessage } from '../../artifacts.ts';

export const normalizeMessageStep = {
  id: 'normalize-message',
  inputs: { request: messageInput },
  outputs: { result: normalizedMessage },
};

export type NormalizeMessageHandler = Step<
  typeof normalizeMessageStep.inputs,
  typeof normalizeMessageStep.outputs
>['run'];
