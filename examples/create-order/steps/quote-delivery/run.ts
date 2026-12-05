import type { QuoteDelivery } from './contract.ts';

export const quoteDelivery: QuoteDelivery = ({ inputs }) => {
  const { allocation, shipping } = inputs;
  if (!allocation.allocated) return { delivery: { quoted: false } };
  const regional = shipping.destination === 'regional';
  const express = shipping.service === 'express';
  const fromWest = allocation.warehouse === 'west';
  if (regional && express && fromWest) return { delivery: { quoted: false } };
  const cents = 200 + (regional ? 150 : 0) + (express ? 300 : 0) + (fromWest ? 100 : 0);
  return { delivery: { quoted: true, cents } };
};
