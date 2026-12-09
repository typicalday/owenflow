import type { NormalizeMessageHandler } from './contract.ts';

export const normalize: NormalizeMessageHandler = ({ inputs }) => {
  const messageWords = inputs.request.message.trim().split(/\s+/u);
  return { result: { message: messageWords.join(' '), words: messageWords.length } };
};
