import type { ResizeImage } from './contract.ts';

export const resizeImage: ResizeImage = ({ inputs }) => {
  const { image: source, maxEdge } = inputs;
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  if (source.width < source.height) return { plan: { width: Math.min(width, height - 1), height, orientation: 'portrait' } };
  if (source.width > source.height) return { plan: { width, height: Math.min(height, width - 1), orientation: 'landscape' } };
  return { plan: { width, height, orientation: 'square' } };
};
