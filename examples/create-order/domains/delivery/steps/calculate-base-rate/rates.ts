import type { ShippingDestination } from '../../interfaces.ts';

const metroRate = 200;
const regionalRate = 350;

export function baseRateFor(destination: ShippingDestination): number {
  return destination === 'metro' ? metroRate : regionalRate;
}
