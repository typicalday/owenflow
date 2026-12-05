import type { CalculateBaseRate } from './contract.ts';
import { baseRateFor } from './rates.ts';

export const calculateBaseRate: CalculateBaseRate = ({ inputs }) => ({
  baseRate: baseRateFor(inputs.shipping.destination),
});
