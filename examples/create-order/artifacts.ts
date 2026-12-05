import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { CatalogOffer, OrderReceipt, OrderRequest, Quote, StockAllocation, WarehouseStock } from './interfaces.ts';
import {
  allocationSchema, deliverySchema, merchandiseSchema, offerSchema,
  receiptSchema, requestSchema, stockSchema, totalSchema,
} from './schemas.ts';

export const request = new ArtifactDefinition<OrderRequest>('order.request', requestSchema);
export const offer = new ArtifactDefinition<CatalogOffer>('catalog.offer', offerSchema);
export const stock = new ArtifactDefinition<WarehouseStock>('warehouse.stock', stockSchema);
export const merchandise = new ArtifactDefinition<number>('order.merchandise', merchandiseSchema);
export const allocation = new ArtifactDefinition<StockAllocation>('order.allocation', allocationSchema);
export const delivery = new ArtifactDefinition<Quote>('order.delivery', deliverySchema);
export const total = new ArtifactDefinition<Quote>('order.total', totalSchema);
export const receipt = new ArtifactDefinition<OrderReceipt>('order.receipt', receiptSchema);
