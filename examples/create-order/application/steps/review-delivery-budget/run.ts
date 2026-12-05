import type { ReviewDeliveryBudget } from './contract.ts';

export const reviewDeliveryBudget: ReviewDeliveryBudget = ({ inputs }) => ({
  deliveryBudget: { baseRateWithinLimit: inputs.baseRate <= inputs.purchaseLimit.maxTotalCents },
});
