import { readFileSync } from 'node:fs';

const { steps } = JSON.parse(readFileSync(new URL('./.owenflow-policy.json', import.meta.url), 'utf8'));
export const stepIds = steps.map(({ path }) => {
  const match = /^steps\/([a-z][a-z0-9-]*)\/run\.ts$/u.exec(path);
  if (!match) throw new Error(`Unexpected order module path ${JSON.stringify(path)}`);
  return match[1];
});

export const suites = [
  ...stepIds.map((step) => ({
    id: `${step}-unit`,
    file: `steps/${step}/run.test.ts`,
    subjects: [{ kind: 'step', step }],
  })),
  {
    id: 'order-acceptance',
    file: 'order.test.mjs',
    subjects: [{ kind: 'integration', step: 'decide-order' }],
  },
];
