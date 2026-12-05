export type Warehouse = 'central' | 'west';

export interface OrderItems {
  sku: string;
  quantity: number;
}

export interface OrderShipping {
  destination: 'metro' | 'regional';
  service: 'standard' | 'express';
}

export interface PurchaseLimit {
  orderId: string;
  maxTotalCents: number;
}

export interface OrderRequest extends OrderItems, OrderShipping, PurchaseLimit {}

export interface CatalogOffer {
  unitPriceCents: number;
}

export interface WarehouseStock {
  sku: string;
  warehouses: { name: Warehouse; available: number }[];
}

export type StockAllocation =
  | { allocated: true; warehouse: Warehouse }
  | { allocated: false };

export type Quote =
  | { quoted: true; cents: number }
  | { quoted: false };

export type OrderReceipt =
  | { accepted: true; orderId: string; warehouse: Warehouse; totalCents: number }
  | { accepted: false; reason: 'item-unavailable' | 'delivery-unavailable' | 'price-limit' };
