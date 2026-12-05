import type { Step } from '@typicalday/owenflow/step-api';
import { deliveryBudget, purchaseLimit } from '../../artifacts.ts';
import { baseRate } from '../../../domains/delivery/artifacts.ts';

export const reviewDeliveryBudgetContract = {
  id: 'review-delivery-budget', inputs: { baseRate, purchaseLimit }, outputs: { deliveryBudget },
};

export type ReviewDeliveryBudget = Step<
  typeof reviewDeliveryBudgetContract.inputs, typeof reviewDeliveryBudgetContract.outputs
>['run'];
