import type { Step } from '@typicalday/owenflow/step-api';
import { receipt, uploadId } from '../../artifacts.ts';

export const receiptStep = { id: 'issue-receipt', inputs: { uploadId }, outputs: { receipt } };
export type IssueReceipt = Step<typeof receiptStep.inputs, typeof receiptStep.outputs>['run'];
