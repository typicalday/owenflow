import { ArtifactDefinition } from '@typicalday/owenflow/artifact';

export interface MessageInput {
  message: string;
}

export interface NormalizedMessage {
  message: string;
  words: number;
}

export const messageInput = new ArtifactDefinition<MessageInput>('message.input', {
  type: 'object',
  properties: { message: { type: 'string', pattern: '\\S', maxLength: 4096 } },
  required: ['message'],
  additionalProperties: false,
});

export const normalizedMessage = new ArtifactDefinition<NormalizedMessage>('message.normalized', {
  type: 'object',
  properties: {
    message: { type: 'string', minLength: 1 },
    words: { type: 'integer', minimum: 1 },
  },
  required: ['message', 'words'],
  additionalProperties: false,
});
