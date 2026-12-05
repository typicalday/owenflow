import type { JsonSchema } from '@typicalday/owenflow/artifact';

export const orderIdSchema = { type: 'string', minLength: 1, maxLength: 64 };
export const purchaseLimitCentsSchema = { type: 'integer', minimum: 0, maximum: 100_000_750 };
export const deliveryCentsSchema = { type: 'integer', minimum: 0, maximum: 750 };
export const warehouseSchema = { enum: ['central', 'west'] };

export const purchaseLimitSchema: JsonSchema = {
  type: 'object',
  properties: { orderId: orderIdSchema, maxTotalCents: purchaseLimitCentsSchema },
  required: ['orderId', 'maxTotalCents'],
  additionalProperties: false,
};

export const allocationSchema: JsonSchema = {
  oneOf: [
    {
      type: 'object', properties: { allocated: { const: true }, warehouse: warehouseSchema },
      required: ['allocated', 'warehouse'], additionalProperties: false,
    },
    {
      type: 'object', properties: { allocated: { const: false } },
      required: ['allocated'], additionalProperties: false,
    },
  ],
};

export const unavailableQuoteSchema = {
  type: 'object', properties: { quoted: { const: false } },
  required: ['quoted'], additionalProperties: false,
};

export const deliverySchema: JsonSchema = {
  oneOf: [
    {
      type: 'object', properties: { quoted: { const: true }, cents: deliveryCentsSchema },
      required: ['quoted', 'cents'], additionalProperties: false,
    },
    unavailableQuoteSchema,
  ],
};

export const deliveryBudgetSchema: JsonSchema = {
  type: 'object',
  properties: { baseRateWithinLimit: { type: 'boolean' } },
  required: ['baseRateWithinLimit'],
  additionalProperties: false,
};
