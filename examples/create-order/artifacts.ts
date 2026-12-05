import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type {
  CatalogOffer, OrderItems, OrderReceipt, OrderRequest, OrderShipping,
  PurchaseLimit, Quote, StockAllocation, WarehouseStock,
} from './interfaces.ts';
import {
  allocationSchema, deliverySchema, itemsSchema, merchandiseSchema, offerSchema,
  purchaseLimitSchema, receiptSchema, requestSchema, shippingSchema, stockSchema, totalSchema,
} from './schemas.ts';

export const request = new ArtifactDefinition<OrderRequest>('order.request', requestSchema);
export const items = new ArtifactDefinition<OrderItems>('order.items', itemsSchema);
export const shipping = new ArtifactDefinition<OrderShipping>('order.shipping', shippingSchema);
export const purchaseLimit = new ArtifactDefinition<PurchaseLimit>('order.purchase-limit', purchaseLimitSchema);
export const offer = new ArtifactDefinition<CatalogOffer>('catalog.offer', offerSchema);
export const stock = new ArtifactDefinition<WarehouseStock>('warehouse.stock', stockSchema);
export const merchandise = new ArtifactDefinition<number>('order.merchandise', merchandiseSchema);
export const allocation = new ArtifactDefinition<StockAllocation>('order.allocation', allocationSchema);
export const delivery = new ArtifactDefinition<Quote>('order.delivery', deliverySchema);
export const total = new ArtifactDefinition<Quote>('order.total', totalSchema);
export const receipt = new ArtifactDefinition<OrderReceipt>('order.receipt', receiptSchema);
