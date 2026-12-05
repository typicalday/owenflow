import type { ReadOrder } from './contract.ts';

export const readOrder: ReadOrder = ({ inputs }) => {
  const { orderId, sku, quantity, destination, service, maxTotalCents } = inputs.request;
  return {
    items: { sku, quantity },
    shipping: { destination, service },
    purchaseLimit: { orderId, maxTotalCents },
  };
};
