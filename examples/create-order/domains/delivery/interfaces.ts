export type ShippingDestination = 'metro' | 'regional';
export type ShippingService = 'standard' | 'express';

export interface OrderShipping {
  destination: ShippingDestination;
  service: ShippingService;
}
