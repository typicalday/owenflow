import { compileWorkflow, StepDefinition } from '@typicalday/owenflow';
import { allocation, delivery, deliveryBudget, purchaseLimit } from '../../application/artifacts.ts';
import { shipping } from '../../domains/delivery/artifacts.ts';
import { calculateBaseRateContract } from '../../domains/delivery/steps/calculate-base-rate/contract.ts';
import { calculateBaseRate } from '../../domains/delivery/steps/calculate-base-rate/run.ts';
import { quoteDeliveryContract } from '../../application/steps/quote-delivery/contract.ts';
import { quoteDelivery } from '../../application/steps/quote-delivery/run.ts';
import { reviewDeliveryBudgetContract } from '../../application/steps/review-delivery-budget/contract.ts';
import { reviewDeliveryBudget } from '../../application/steps/review-delivery-budget/run.ts';

export const deliveryCheckWorkflow = compileWorkflow({
  inputs: { allocation, purchaseLimit, shipping },
  steps: [
    new StepDefinition({ ...calculateBaseRateContract, run: calculateBaseRate }),
    new StepDefinition({ ...quoteDeliveryContract, run: quoteDelivery }),
    new StepDefinition({ ...reviewDeliveryBudgetContract, run: reviewDeliveryBudget }),
  ],
  outputs: { delivery, deliveryBudget },
});
