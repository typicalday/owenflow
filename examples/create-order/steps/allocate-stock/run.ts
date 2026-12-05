import type { AllocateStock } from './contract.ts';

export const allocateStock: AllocateStock = ({ inputs }) => {
  if (inputs.items.sku !== inputs.stock.sku) return { allocation: { allocated: false } };
  const warehouse = inputs.stock.warehouses.find(({ available }) => available >= inputs.items.quantity);
  return { allocation: warehouse ? { allocated: true, warehouse: warehouse.name } : { allocated: false } };
};
