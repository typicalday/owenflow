import type { CreateReceipt } from '../contract.ts';

export const createReceipt: CreateReceipt = ({ inputs }) => {
  if (!inputs.stock) return { receipt: { accepted: false, reason: 'item-unavailable' } };
  if (inputs.quote > inputs.request.maxTotalCents) return { receipt: { accepted: false, reason: 'price-limit' } };
  return { receipt: { accepted: true, orderId: inputs.request.orderId, totalCents: inputs.quote } };
};
