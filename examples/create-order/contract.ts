import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { Step } from '@typicalday/owenflow/step-api';

interface OrderRequest {
  orderId: string;
  sku: string;
  quantity: number;
  maxTotalCents: number;
}

interface Offer {
  sku: string;
  unitPriceCents: number;
  available: number;
}

type OrderResult =
  | { accepted: true; orderId: string; totalCents: number }
  | { accepted: false; reason: 'item-unavailable' | 'price-limit' };

const label = { type: 'string', minLength: 1, maxLength: 64 };
const units = { type: 'integer', minimum: 1, maximum: 100 };
const cents = { type: 'integer', minimum: 0, maximum: 1_000_000 };

export const request = new ArtifactDefinition<OrderRequest>('order.request', {
  type: 'object',
  properties: { orderId: label, sku: label, quantity: units, maxTotalCents: cents },
  required: ['orderId', 'sku', 'quantity', 'maxTotalCents'],
  additionalProperties: false,
});

export const offer = new ArtifactDefinition<Offer>('catalog.offer', {
  type: 'object',
  properties: { sku: label, unitPriceCents: cents, available: { ...units, minimum: 0 } },
  required: ['sku', 'unitPriceCents', 'available'],
  additionalProperties: false,
});

const quote = new ArtifactDefinition<number>('order.quote', { type: 'integer', minimum: 0, maximum: 100_000_000 });
const stock = new ArtifactDefinition<boolean>('order.stock', { type: 'boolean' });
export const receipt = new ArtifactDefinition<OrderResult>('order.receipt', {
  oneOf: [
    {
      type: 'object',
      properties: { accepted: { const: true }, orderId: label, totalCents: cents },
      required: ['accepted', 'orderId', 'totalCents'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { accepted: { const: false }, reason: { enum: ['item-unavailable', 'price-limit'] } },
      required: ['accepted', 'reason'],
      additionalProperties: false,
    },
  ],
});

export const quoteStep = { id: 'quote-order', inputs: { request, offer }, outputs: { quote } };
export const stockStep = { id: 'check-stock', inputs: { request, offer }, outputs: { stock } };
export const receiptStep = { id: 'create-receipt', inputs: { request, quote, stock }, outputs: { receipt } };

export type QuoteOrder = Step<typeof quoteStep.inputs, typeof quoteStep.outputs>['run'];
export type CheckStock = Step<typeof stockStep.inputs, typeof stockStep.outputs>['run'];
export type CreateReceipt = Step<typeof receiptStep.inputs, typeof receiptStep.outputs>['run'];
