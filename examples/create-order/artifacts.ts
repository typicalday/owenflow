import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { JsonSchema } from '@typicalday/owenflow/artifact';

type Warehouse = 'central' | 'west';
type OrderRequest = {
  orderId: string;
  sku: string;
  quantity: number;
  destination: 'metro' | 'regional';
  service: 'standard' | 'express';
  maxTotalCents: number;
};
type Stock = { sku: string; warehouses: { name: Warehouse; available: number }[] };
type Allocation = { allocated: true; warehouse: Warehouse } | { allocated: false };
type Quote = { quoted: true; cents: number } | { quoted: false };
type Receipt =
  | { accepted: true; orderId: string; warehouse: Warehouse; totalCents: number }
  | { accepted: false; reason: 'item-unavailable' | 'delivery-unavailable' | 'price-limit' };

const label = { type: 'string', minLength: 1, maxLength: 64 };
const quantity = { type: 'integer', minimum: 1, maximum: 100 };
const unitPrice = { type: 'integer', minimum: 0, maximum: 1_000_000 };
const merchandiseCents = { ...unitPrice, maximum: quantity.maximum * unitPrice.maximum };
const deliveryCents = { ...unitPrice, maximum: 750 };
const totalCents = { ...unitPrice, maximum: merchandiseCents.maximum + deliveryCents.maximum };
const warehouse = { enum: ['central', 'west'] };
const warehouseStock = {
  type: 'object',
  properties: { name: warehouse, available: { ...quantity, minimum: 0 } },
  required: ['name', 'available'],
  additionalProperties: false,
};

export const request = new ArtifactDefinition<OrderRequest>('order.request', {
  type: 'object',
  properties: {
    orderId: label, sku: label, quantity, maxTotalCents: totalCents,
    destination: { enum: ['metro', 'regional'] }, service: { enum: ['standard', 'express'] },
  },
  required: ['orderId', 'sku', 'quantity', 'destination', 'service', 'maxTotalCents'],
  additionalProperties: false,
});

export const offer = new ArtifactDefinition<{ unitPriceCents: number }>('catalog.offer', {
  type: 'object',
  properties: { unitPriceCents: unitPrice },
  required: ['unitPriceCents'],
  additionalProperties: false,
});

export const stock = new ArtifactDefinition<Stock>('warehouse.stock', {
  type: 'object',
  properties: {
    sku: label,
    warehouses: { type: 'array', minItems: 1, maxItems: 2, items: warehouseStock },
  },
  required: ['sku', 'warehouses'],
  additionalProperties: false,
});

export const merchandise = new ArtifactDefinition<number>('order.merchandise', merchandiseCents);
export const allocation = new ArtifactDefinition<Allocation>('order.allocation', {
  oneOf: [
    {
      type: 'object', properties: { allocated: { const: true }, warehouse },
      required: ['allocated', 'warehouse'], additionalProperties: false,
    },
    {
      type: 'object', properties: { allocated: { const: false } },
      required: ['allocated'], additionalProperties: false,
    },
  ],
});

function quoteSchema(cents: typeof totalCents): JsonSchema {
  const quoted = {
    type: 'object', properties: { quoted: { const: true }, cents },
    required: ['quoted', 'cents'], additionalProperties: false,
  };
  const unavailable = {
    type: 'object', properties: { quoted: { const: false } },
    required: ['quoted'], additionalProperties: false,
  };
  return { oneOf: [quoted, unavailable] };
}

export const delivery = new ArtifactDefinition<Quote>('order.delivery', quoteSchema(deliveryCents));
export const total = new ArtifactDefinition<Quote>('order.total', quoteSchema(totalCents));
export const receipt = new ArtifactDefinition<Receipt>('order.receipt', {
  oneOf: [
    {
      type: 'object',
      properties: { accepted: { const: true }, orderId: label, warehouse, totalCents },
      required: ['accepted', 'orderId', 'warehouse', 'totalCents'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { accepted: { const: false }, reason: { enum: ['item-unavailable', 'delivery-unavailable', 'price-limit'] } },
      required: ['accepted', 'reason'],
      additionalProperties: false,
    },
  ],
});
