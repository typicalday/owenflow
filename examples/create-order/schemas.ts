import type { JsonSchema } from '@typicalday/owenflow/artifact';

const label = { type: 'string', minLength: 1, maxLength: 64 };
const quantity = { type: 'integer', minimum: 1, maximum: 100 };
const unitPrice = { type: 'integer', minimum: 0, maximum: 1_000_000 };
const merchandiseCents = { ...unitPrice, maximum: quantity.maximum * unitPrice.maximum };
const deliveryCents = { ...unitPrice, maximum: 750 };
const totalCents = { ...unitPrice, maximum: merchandiseCents.maximum + deliveryCents.maximum };
const destination = { enum: ['metro', 'regional'] };
const service = { enum: ['standard', 'express'] };
const warehouse = { enum: ['central', 'west'] };
const warehouseStock = {
  type: 'object',
  properties: { name: warehouse, available: { ...quantity, minimum: 0 } },
  required: ['name', 'available'],
  additionalProperties: false,
};

export const requestSchema: JsonSchema = {
  type: 'object',
  properties: {
    orderId: label, sku: label, quantity, maxTotalCents: totalCents,
    destination, service,
  },
  required: ['orderId', 'sku', 'quantity', 'destination', 'service', 'maxTotalCents'],
  additionalProperties: false,
};

export const itemsSchema: JsonSchema = {
  type: 'object',
  properties: { sku: label, quantity },
  required: ['sku', 'quantity'],
  additionalProperties: false,
};

export const shippingSchema: JsonSchema = {
  type: 'object',
  properties: { destination, service },
  required: ['destination', 'service'],
  additionalProperties: false,
};

export const purchaseLimitSchema: JsonSchema = {
  type: 'object',
  properties: { orderId: label, maxTotalCents: totalCents },
  required: ['orderId', 'maxTotalCents'],
  additionalProperties: false,
};

export const offerSchema: JsonSchema = {
  type: 'object',
  properties: { unitPriceCents: unitPrice },
  required: ['unitPriceCents'],
  additionalProperties: false,
};

export const stockSchema: JsonSchema = {
  type: 'object',
  properties: {
    sku: label,
    warehouses: { type: 'array', minItems: 1, maxItems: 2, items: warehouseStock },
  },
  required: ['sku', 'warehouses'],
  additionalProperties: false,
};

export const merchandiseSchema = merchandiseCents;
export const allocationSchema: JsonSchema = {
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
};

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

export const deliverySchema = quoteSchema(deliveryCents);
export const totalSchema = quoteSchema(totalCents);
export const receiptSchema: JsonSchema = {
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
};
