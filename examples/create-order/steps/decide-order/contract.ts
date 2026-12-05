import type { Step } from '@typicalday/owenflow/step-api';
import { allocation, receipt, purchaseLimit, total } from '../../artifacts.ts';

export const decideOrderContract = { id: 'decide-order', inputs: { allocation, total, purchaseLimit }, outputs: { receipt } };
export type DecideOrder = Step<typeof decideOrderContract.inputs, typeof decideOrderContract.outputs>['run'];
