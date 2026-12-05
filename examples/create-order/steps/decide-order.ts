import type { DecideOrder } from '../contracts/decide-order.ts';

export const decideOrder: DecideOrder = ({ inputs }) => {
  if (!inputs.allocation.allocated) return { receipt: { accepted: false, reason: 'item-unavailable' } };
  if (!inputs.total.quoted) return { receipt: { accepted: false, reason: 'delivery-unavailable' } };
  if (inputs.total.cents > inputs.request.maxTotalCents) return { receipt: { accepted: false, reason: 'price-limit' } };
  return {
    receipt: {
      accepted: true, orderId: inputs.request.orderId,
      warehouse: inputs.allocation.warehouse, totalCents: inputs.total.cents,
    },
  };
};
