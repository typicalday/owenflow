import type { DecideOrder } from './contract.ts';

export const decideOrder: DecideOrder = ({ inputs }) => {
  if (!inputs.allocation.allocated) return { receipt: { accepted: false, reason: 'item-unavailable' } };
  if (!inputs.total.quoted) return { receipt: { accepted: false, reason: 'delivery-unavailable' } };
  if (inputs.total.cents > inputs.purchaseLimit.maxTotalCents) return { receipt: { accepted: false, reason: 'price-limit' } };
  return {
    receipt: {
      accepted: true, orderId: inputs.purchaseLimit.orderId,
      warehouse: inputs.allocation.warehouse, totalCents: inputs.total.cents,
    },
  };
};
