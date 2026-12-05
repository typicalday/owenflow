import type { NormalizeMessageHandler } from './contract.ts';

export const normalize: NormalizeMessageHandler = ({ inputs }) => {
  const words = inputs.request.message.trim().split(/\s+/u);
  return { result: { message: words.join(' '), words: words.length } };
};
