import type { Dimensions, ResizeImage, ResizePlan } from '../contract.ts';

function fitWithin(source: Dimensions, maxEdge: number): ResizePlan {
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  if (source.width < source.height) return { width: Math.min(width, height - 1), height, orientation: 'portrait' };
  if (source.width > source.height) return { width, height: Math.min(height, width - 1), orientation: 'landscape' };
  return { width, height, orientation: 'square' };
}

export const resizeTo = (maxEdge: number): ResizeImage => ({ inputs }) => ({
  plan: fitWithin(inputs.image, maxEdge),
});
