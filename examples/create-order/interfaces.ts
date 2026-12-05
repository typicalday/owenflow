export type Warehouse = 'central' | 'west';

export interface OrderRequest {
  orderId: string;
  sku: string;
  quantity: number;
  destination: 'metro' | 'regional';
  service: 'standard' | 'express';
  maxTotalCents: number;
}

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
