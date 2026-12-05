import type { TotalOrder } from '../contracts/total-order.ts';

export const totalOrder: TotalOrder = ({ inputs }) => ({
  total: inputs.delivery.quoted
    ? { quoted: true, cents: inputs.merchandise + inputs.delivery.cents }
    : { quoted: false },
});
