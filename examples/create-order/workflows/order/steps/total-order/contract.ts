import type { Step } from '@typicalday/owenflow/step-api';
import { delivery } from '../../../../application/artifacts.ts';
import { merchandise, total } from '../../artifacts.ts';

export const totalOrderContract = { id: 'total-order', inputs: { merchandise, delivery }, outputs: { total } };
export type TotalOrder = Step<typeof totalOrderContract.inputs, typeof totalOrderContract.outputs>['run'];
