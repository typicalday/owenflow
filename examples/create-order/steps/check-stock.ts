import type { CheckStock } from '../contract.ts';

export const checkStock: CheckStock = ({ inputs }) => ({
  stock: inputs.request.sku === inputs.offer.sku && inputs.request.quantity <= inputs.offer.available,
});
