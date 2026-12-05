import { compileWorkflow, StepDefinition } from '@typicalday/owenflow';
import { offer, receipt, request, stock } from './artifacts.ts';
import { readOrderContract } from './steps/read-order/contract.ts';
import { readOrder } from './steps/read-order/run.ts';
import { priceOrderContract } from './steps/price-order/contract.ts';
import { priceOrder } from './steps/price-order/run.ts';
import { allocateStockContract } from './steps/allocate-stock/contract.ts';
import { allocateStock } from './steps/allocate-stock/run.ts';
import { quoteDeliveryContract } from './steps/quote-delivery/contract.ts';
import { quoteDelivery } from './steps/quote-delivery/run.ts';
import { totalOrderContract } from './steps/total-order/contract.ts';
import { totalOrder } from './steps/total-order/run.ts';
import { decideOrderContract } from './steps/decide-order/contract.ts';
import { decideOrder } from './steps/decide-order/run.ts';

export const orderWorkflow = compileWorkflow({
  inputs: { request, offer, stock },
  steps: [
    new StepDefinition({ ...readOrderContract, run: readOrder }),
    new StepDefinition({ ...priceOrderContract, run: priceOrder }),
    new StepDefinition({ ...allocateStockContract, run: allocateStock }),
    new StepDefinition({ ...quoteDeliveryContract, run: quoteDelivery }),
    new StepDefinition({ ...totalOrderContract, run: totalOrder }),
    new StepDefinition({ ...decideOrderContract, run: decideOrder }),
  ],
  outputs: { receipt },
});
