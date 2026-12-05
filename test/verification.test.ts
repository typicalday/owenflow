import assert from 'node:assert/strict';
import test from 'node:test';
import { compileWorkflow, defineArtifact, defineStep, runWorkflow } from '../src/core/index.ts';
import type { JsonSchema } from '../src/core/index.ts';
import { planVerification } from '../src/verification/index.ts';
import type { VerificationChanges, VerificationSuite } from '../src/verification/index.ts';

const input = defineArtifact<number>('input', { type: 'number' });
const normalized = defineArtifact<number>('normalized', { type: 'number' });
const right = defineArtifact<number>('right', { type: 'number' });
const result = defineArtifact<number>('result', { type: 'number' });
const unrelated = defineArtifact<number>('unrelated', { type: 'number' });
function diamond(leftSchema: JsonSchema = { type: 'number' }, withLeftBinding = true) {
  const left = defineArtifact<number>('left', leftSchema);
  return compileWorkflow({
    inputs: { payload: input },
    steps: [
      withLeftBinding ? defineStep({
        id: 'join', inputs: { alpha: left, beta: right }, outputs: { result },
        run: ({ inputs }) => ({ result: inputs.alpha + inputs.beta }),
      }) : defineStep({
        id: 'join', inputs: { beta: right }, outputs: { result },
        run: ({ inputs }) => ({ result: inputs.beta }),
      }),
      defineStep({
        id: 'left', inputs: { normalized }, outputs: { left },
        run: ({ inputs }) => ({ left: inputs.normalized + 1 }),
      }),
      defineStep({
        id: 'right', inputs: { normalized }, outputs: { right },
        run: ({ inputs }) => ({ right: inputs.normalized * 2 }),
      }),
      defineStep({
        id: 'normalize', inputs: { input }, outputs: { normalized },
        run: ({ inputs }) => ({ normalized: Math.abs(inputs.input) }),
      }),
      defineStep({
        id: 'unrelated', inputs: { input }, outputs: { unrelated },
        run: ({ inputs }) => ({ unrelated: -inputs.input }),
      }),
    ],
    outputs: { result, unrelated },
  });
}
const workflow = diamond();

const suites = [
  { id: 'left-contract', subjects: [{ kind: 'contract', artifact: 'left' }] },
  { id: 'left-unit', subjects: [{ kind: 'step', step: 'left' }] },
  { id: 'right-unit', subjects: [{ kind: 'step', step: 'right' }] },
  { id: 'join-unit', subjects: [{ kind: 'step', step: 'join' }] },
  { id: 'join-left-binding', subjects: [{ kind: 'binding', step: 'join', artifact: 'left' }] },
  { id: 'join-right-binding', subjects: [{ kind: 'binding', step: 'join', artifact: 'right' }] },
  { id: 'join-integration', subjects: [{ kind: 'integration', step: 'join' }] },
  { id: 'unrelated-integration', subjects: [{ kind: 'integration', step: 'unrelated' }] },
  { id: 'workflow-acceptance', subjects: [{ kind: 'workflow' }] },
  { id: 'left-instance', subjects: [{ kind: 'instance', artifact: 'left' }] },
] as const satisfies readonly VerificationSuite[];
const baseline = { workflow, suites };

function selected(manifest: VerificationChanges) {
  return planVerification(workflow, suites, { baseline, ...manifest }).selected.map(({ id }) => id);
}

test('plans a contract change at producer, consumer, binding, and integration claims', () => {
  const plan = planVerification(diamond({ type: 'number', minimum: 0 }), suites, {
    baseline, complete: true, changes: [],
  });
  assert.equal(plan.mode, 'selective');
  assert.deepEqual(plan.selected.map(({ id }) => id), [
    'left-contract', 'left-unit', 'join-unit', 'join-left-binding', 'join-integration', 'unrelated-integration', 'workflow-acceptance', 'left-instance',
  ]);
  assert.deepEqual(plan.deferred, ['right-unit', 'join-right-binding']);
  assert.deepEqual(plan.selected.find(({ id }) => id === 'join-left-binding')?.reasons, [
    'Contract left changed the input binding of join',
  ]);
});

test('ignores schema object-key ordering when the actual contract is unchanged', () => {
  const original = diamond({ type: 'number', allOf: [{ minimum: 0, maximum: 20 }] });
  const reordered = diamond({ allOf: [{ maximum: 20, minimum: 0 }], type: 'number' });
  const plan = planVerification(reordered, suites, {
    baseline: { workflow: original, suites }, complete: true, changes: [],
  });
  assert.equal(plan.mode, 'selective');
  assert.deepEqual(plan.selected, []);
  assert.deepEqual(plan.deferred, suites.map(({ id }) => id));
});

test('falls back across graph and suite drift even with an otherwise complete inventory', () => {
  const withoutBinding = diamond(undefined, false);
  const unboundSuites = suites.filter(({ id }) => id !== 'join-left-binding');
  for (const plan of [
    planVerification(withoutBinding, suites, { baseline, complete: true, changes: [] }),
    planVerification(workflow, suites, {
      baseline: { workflow: withoutBinding, suites: unboundSuites }, complete: true, changes: [],
    }),
  ]) {
    assert.equal(plan.mode, 'full');
    assert(plan.fallbackReasons.includes('Workflow wiring changed'));
    assert.deepEqual(plan.selected.map(({ id }) => id), suites.map(({ id }) => id));
  }
  const suiteDrift = planVerification(workflow, unboundSuites, { baseline, complete: true, changes: [] });
  assert.equal(suiteDrift.mode, 'full');
  assert.deepEqual(suiteDrift.fallbackReasons, ['Verification suite declarations changed']);
});

test('selects whole workflow and legacy integration claims for any registered implementation change', () => {
  assert.deepEqual(selected({
    complete: true, changes: [{ kind: 'implementation', step: 'normalize' }],
  }), ['join-integration', 'unrelated-integration', 'workflow-acceptance']);
  assert.deepEqual(selected({
    complete: true, changes: [{ kind: 'implementation', step: 'left' }],
  }), ['left-unit', 'join-left-binding', 'join-integration', 'unrelated-integration', 'workflow-acceptance']);
});

test('distinguishes an artifact instance from its unchanged contract', () => {
  assert.deepEqual(selected({
    complete: true, changes: [{ kind: 'instance', artifact: 'left' }],
  }), ['left-instance']);
  assert.deepEqual(selected({
    complete: true, changes: [{ kind: 'instance', artifact: 'right' }],
  }), []);
});

test('unions affected claims and preserves distinct reasons in declaration order', () => {
  const plan = planVerification(workflow, suites, {
    baseline,
    complete: true,
    changes: [
      { kind: 'implementation', step: 'left' },
      { kind: 'contract', artifact: 'left' },
      { kind: 'implementation', step: 'left' },
    ],
  });
  assert.deepEqual(plan.selected.find(({ id }) => id === 'left-unit')?.reasons, [
    'Implementation of left changed',
    'Contract left changed an input or output of left',
  ]);
  assert.deepEqual(plan.fallbackReasons, []);
});

test('falls back to the full suite for missing classification, unknown IDs, or uncovered changes', () => {
  const requests = [
    { complete: false, changes: [{ kind: 'contract', artifact: 'left' }] },
    { complete: true, changes: [{ kind: 'unknown', description: 'Toolchain upgraded' }] },
    { complete: true, changes: [{ kind: 'contract', artifact: 'renamed' }] },
    { complete: true, changes: [{ kind: 'implementation', step: 'renamed' }] },
    { complete: true, changes: [null as never] },
  ] as const satisfies readonly VerificationChanges[];
  for (const request of requests) {
    const plan = planVerification(workflow, suites, { baseline, ...request });
    assert.equal(plan.mode, 'full');
    assert.deepEqual(plan.selected.map(({ id }) => id), suites.map(({ id }) => id));
    assert(plan.selected.every(({ reasons }) => reasons.length > 0));
    assert.deepEqual(plan.deferred, []);
    assert(plan.fallbackReasons.length > 0);
  }
  const partialSuites = suites.slice(0, 3);
  const plan = planVerification(workflow, partialSuites, {
    baseline: { workflow, suites: partialSuites },
    complete: true, changes: [{ kind: 'implementation', step: 'join' }],
  });
  assert.equal(plan.mode, 'full');
  assert.match(plan.selected[0]!.reasons[0]!, /No verification claim covers implementation join/);
  const noBaseline = planVerification(workflow, suites, {
    complete: true, changes: [{ kind: 'instance', artifact: 'left' }],
  });
  assert.equal(noBaseline.mode, 'full');
  assert.match(noBaseline.fallbackReasons[0]!, /No baseline/);
  const counterfeit = planVerification(workflow, suites, {
    baseline: { workflow: {} as never, suites }, complete: true, changes: [],
  });
  assert.equal(counterfeit.mode, 'full');
  assert.deepEqual(counterfeit.fallbackReasons, ['The baseline workflow was not admitted by Owenflow']);
});

test('rejects duplicate suite IDs and unrecognized declared evidence subjects', () => {
  const changes = { complete: false, changes: [] };
  assert.throws(() => planVerification(workflow, [suites[0], suites[0]], changes), /duplicate.*left-contract/i);
  for (const [subject, error] of [
    [{ kind: 'contract', artifact: 'typo' }, /Unknown artifact typo/],
    [{ kind: 'step', step: 'typo' }, /Unknown step typo/],
    [{ kind: 'binding', step: 'join', artifact: 'normalized' }, /Unknown input binding/],
  ] as const) {
    assert.throws(() => planVerification(workflow, [{ id: 'bad', subjects: [subject] }], changes), error);
  }
});

test('an unexported side branch can fail the receipt workflow and selects its acceptance suite', { timeout: 3000 }, async () => {
  let recordReceipt!: () => void;
  const receiptPublished = new Promise<void>((resolve) => { recordReceipt = resolve; });
  const graph = compileWorkflow({
    inputs: { input },
    steps: [
      defineStep({
        id: 'receipt', inputs: { input }, outputs: { result },
        run: ({ inputs }) => ({ result: inputs.input }),
      }),
      defineStep({
        id: 'review', inputs: { input }, outputs: { unrelated },
        run: async () => {
          await receiptPublished;
          throw new Error('review unavailable');
        },
      }),
    ],
    outputs: { result },
  });
  const claims = [
    { id: 'receipt-unit', subjects: [{ kind: 'step', step: 'receipt' }] },
    { id: 'review-unit', subjects: [{ kind: 'step', step: 'review' }] },
    { id: 'order-acceptance', subjects: [{ kind: 'workflow' }] },
    { id: 'existing-order-acceptance', subjects: [{ kind: 'integration', step: 'receipt' }] },
  ] as const;
  const plan = planVerification(graph, claims, {
    baseline: { workflow: graph, suites: claims }, complete: true,
    changes: [{ kind: 'implementation', step: 'review' }],
  });
  assert.deepEqual(plan.selected.map(({ id }) => id), ['review-unit', 'order-acceptance', 'existing-order-acceptance']);
  assert.deepEqual(plan.deferred, ['receipt-unit']);
  await assert.rejects(runWorkflow(graph, {
    inputs: { input: 42 },
    onTrace(event) {
      if (event.stepId === 'receipt' && event.status === 'succeeded') recordReceipt();
    },
  }), /step review failed/i);
});
