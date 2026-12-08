import type { NormalizeMessageHandler } from './contract.ts';

export const normalize: NormalizeMessageHandler = ({ inputs }) => {
  const words = inputs.request.message.trim().split(/\s+/u);
  const normalizedMessage = words.join(' ');
  const wordCount = words.length;
  return { result: { message: normalizedMessage, words: wordCount } };
};
