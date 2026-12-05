import { compileWorkflow, StepDefinition } from '@typicalday/owenflow';
import { offer, receipt, request, stock } from './artifacts.ts';
import { priceOrderContract } from './contracts/price-order.ts';
import { priceOrder } from './steps/price-order.ts';
import { allocateStockContract } from './contracts/allocate-stock.ts';
import { allocateStock } from './steps/allocate-stock.ts';
import { quoteDeliveryContract } from './contracts/quote-delivery.ts';
import { quoteDelivery } from './steps/quote-delivery.ts';
import { totalOrderContract } from './contracts/total-order.ts';
import { totalOrder } from './steps/total-order.ts';
import { decideOrderContract } from './contracts/decide-order.ts';
import { decideOrder } from './steps/decide-order.ts';

export const orderWorkflow = compileWorkflow({
  inputs: { request, offer, stock },
  steps: [
    new StepDefinition({ ...priceOrderContract, run: priceOrder }),
    new StepDefinition({ ...allocateStockContract, run: allocateStock }),
    new StepDefinition({ ...quoteDeliveryContract, run: quoteDelivery }),
    new StepDefinition({ ...totalOrderContract, run: totalOrder }),
    new StepDefinition({ ...decideOrderContract, run: decideOrder }),
  ],
  outputs: { receipt },
});
