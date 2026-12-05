import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { DeliveryBudget, PurchaseLimit, Quote, StockAllocation } from './interfaces.ts';
import { allocationSchema, deliveryBudgetSchema, deliverySchema, purchaseLimitSchema } from './schemas.ts';

export const purchaseLimit = new ArtifactDefinition<PurchaseLimit>('order.purchase-limit', purchaseLimitSchema);
export const allocation = new ArtifactDefinition<StockAllocation>('order.allocation', allocationSchema);
export const delivery = new ArtifactDefinition<Quote>('order.delivery', deliverySchema);
export const deliveryBudget = new ArtifactDefinition<DeliveryBudget>('order.delivery-budget', deliveryBudgetSchema);
