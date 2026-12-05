import type { JsonSchema } from '@typicalday/owenflow/artifact';

export const destinationSchema = { enum: ['metro', 'regional'] } as const;
export const serviceSchema = { enum: ['standard', 'express'] } as const;

export const shippingSchema: JsonSchema = {
  type: 'object',
  properties: { destination: destinationSchema, service: serviceSchema },
  required: ['destination', 'service'],
  additionalProperties: false,
};

export const baseRateSchema: JsonSchema = { type: 'integer', minimum: 0, maximum: 750 };
