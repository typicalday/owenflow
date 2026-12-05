export type Warehouse = 'central' | 'west';

export interface PurchaseLimit {
  orderId: string;
  maxTotalCents: number;
}

export type StockAllocation =
  | { allocated: true; warehouse: Warehouse }
  | { allocated: false };

export type Quote =
  | { quoted: true; cents: number }
  | { quoted: false };

export interface DeliveryBudget {
  baseRateWithinLimit: boolean;
}
