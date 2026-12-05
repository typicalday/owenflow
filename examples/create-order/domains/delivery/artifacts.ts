import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { OrderShipping } from './interfaces.ts';
import { baseRateSchema, shippingSchema } from './schemas.ts';

export const shipping = new ArtifactDefinition<OrderShipping>('delivery.shipping', shippingSchema);
export const baseRate = new ArtifactDefinition<number>('delivery.base-rate', baseRateSchema);
