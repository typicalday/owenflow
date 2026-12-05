import type { Step } from '@typicalday/owenflow/step-api';
import { baseRate, shipping } from '../../artifacts.ts';

export const calculateBaseRateContract = {
  id: 'calculate-base-rate', inputs: { shipping }, outputs: { baseRate },
};

export type CalculateBaseRate = Step<
  typeof calculateBaseRateContract.inputs, typeof calculateBaseRateContract.outputs
>['run'];
