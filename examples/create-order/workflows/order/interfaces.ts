import type { PurchaseLimit, Warehouse } from '../../application/interfaces.ts';
import type { OrderShipping } from '../../domains/delivery/interfaces.ts';

export interface OrderItems {
  sku: string;
  quantity: number;
}

export interface OrderRequest extends OrderItems, OrderShipping, PurchaseLimit {}

export interface CatalogOffer {
  unitPriceCents: number;
}

export interface WarehouseStock {
  sku: string;
  warehouses: { name: Warehouse; available: number }[];
}

export type OrderReceipt =
  | { accepted: true; orderId: string; warehouse: Warehouse; totalCents: number }
  | { accepted: false; reason: 'item-unavailable' | 'delivery-unavailable' | 'price-limit' };
