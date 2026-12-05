import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { Quote } from '../../application/interfaces.ts';
import type { CatalogOffer, OrderItems, OrderReceipt, OrderRequest, WarehouseStock } from './interfaces.ts';
import { itemsSchema, merchandiseSchema, offerSchema, receiptSchema, requestSchema, stockSchema, totalSchema } from './schemas.ts';

export const request = new ArtifactDefinition<OrderRequest>('order.request', requestSchema);
export const items = new ArtifactDefinition<OrderItems>('order.items', itemsSchema);
export const offer = new ArtifactDefinition<CatalogOffer>('catalog.offer', offerSchema);
export const stock = new ArtifactDefinition<WarehouseStock>('warehouse.stock', stockSchema);
export const merchandise = new ArtifactDefinition<number>('order.merchandise', merchandiseSchema);
export const total = new ArtifactDefinition<Quote>('order.total', totalSchema);
export const receipt = new ArtifactDefinition<OrderReceipt>('order.receipt', receiptSchema);
