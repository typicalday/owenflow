import type { JsonSchema } from '@typicalday/owenflow/artifact';
import {
  deliveryCentsSchema, orderIdSchema, purchaseLimitCentsSchema, unavailableQuoteSchema, warehouseSchema,
} from '../../application/schemas.ts';
import { destinationSchema, serviceSchema } from '../../domains/delivery/schemas.ts';

const sku = { type: 'string', minLength: 1, maxLength: 64 };
const quantity = { type: 'integer', minimum: 1, maximum: 100 };
const unitPrice = { type: 'integer', minimum: 0, maximum: 1_000_000 };
export const merchandiseSchema = { ...unitPrice, maximum: quantity.maximum * unitPrice.maximum };
const totalCents = { ...unitPrice, maximum: merchandiseSchema.maximum + deliveryCentsSchema.maximum };
const warehouseStock = {
  type: 'object',
  properties: { name: warehouseSchema, available: { ...quantity, minimum: 0 } },
  required: ['name', 'available'],
  additionalProperties: false,
};

export const requestSchema: JsonSchema = {
  type: 'object',
  properties: {
    orderId: orderIdSchema, sku, quantity, maxTotalCents: purchaseLimitCentsSchema,
    destination: destinationSchema, service: serviceSchema,
  },
  required: ['orderId', 'sku', 'quantity', 'destination', 'service', 'maxTotalCents'],
  additionalProperties: false,
};

export const itemsSchema: JsonSchema = {
  type: 'object',
  properties: { sku, quantity },
  required: ['sku', 'quantity'],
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
    sku,
    warehouses: { type: 'array', minItems: 1, maxItems: 2, items: warehouseStock },
  },
  required: ['sku', 'warehouses'],
  additionalProperties: false,
};

export const totalSchema: JsonSchema = {
  oneOf: [
    {
      type: 'object', properties: { quoted: { const: true }, cents: totalCents },
      required: ['quoted', 'cents'], additionalProperties: false,
    },
    unavailableQuoteSchema,
  ],
};

export const receiptSchema: JsonSchema = {
  oneOf: [
    {
      type: 'object',
      properties: { accepted: { const: true }, orderId: orderIdSchema, warehouse: warehouseSchema, totalCents },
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
