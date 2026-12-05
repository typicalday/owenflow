import type { PriceOrder } from '../contracts/price-order.ts';

export const priceOrder: PriceOrder = ({ inputs }) => ({
  merchandise: inputs.request.quantity * inputs.offer.unitPriceCents,
});
