# Owenflow

Owenflow is a TypeScript framework for code-first backend workflows. The application owner declares a graph of typed JSON artifacts and steps. Owenflow validates the graph before execution, schedules independent work as soon as its inputs are ready, and records a trace for each invocation.

The execution model describes graph compilation, artifact readiness, and the lifetime of a run. [Execution model](docs/execution-model.md)

## In 0.1.0-rc.3

The candidate is configured for public npm distribution on the `next` channel. The [release procedure](docs/release-artifact.md) explains how an authorized publisher verifies the tested tarball.

## In 0.1.0-rc.2

- Added `owenflow-policy` for checking one delegated step in a separate application against its owner-approved Git baseline.
- Added a three-step order example that joins independent quote and stock results and exposes the same operation through Hono and a CLI.
- Corrected empty and duplicate `enum` handling and added a pinned audit of the supported JSON Schema profile.
- Added an optional per-run live trace observer and kept private host error causes out of sibling step signals. The observer delivers events in process and has no hosted console exporter.

## Run the checkout

Use Node.js 22.13 or later. From this checkout, install the locked dependencies and run the message-normalization example.

```sh
npm ci --ignore-scripts
npm run example -- '{"message":"  Hello    Owenflow  "}'
```

The CLI prints `{"message":"Hello Owenflow","words":2}`. The same workflow runs through the Hono adapter. This calls its HTTP entry point in-process.

```sh
node --disable-warning=ExperimentalWarning --experimental-strip-types --input-type=module <<'JS'
import { app } from './examples/normalize-message/http.ts';

const response = await app.request('/normalize', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ message: '  Hello    Owenflow  ' }),
});
console.log(response.status, await response.json());
JS
```

The adapter returns HTTP 200 with the normalized message and word count. A blank message or invalid JSON returns HTTP 400. Run `npm run check` for the checkout's type, boundary, integration, and build checks.

## Use the packaged framework

The [create-order example](examples/create-order/README.md) runs a shared Hono
and CLI workflow from an installed tarball, with independent quote and stock
steps feeding a receipt.

Pack from the Owenflow checkout and install the tarball in an application project. The commands below make a temporary project for trying the example.

```sh
owenflow_demo=$(mktemp -d)
npm pack --pack-destination "$owenflow_demo"
mkdir "$owenflow_demo/app"
cd "$owenflow_demo/app"
npm init -y
npm install "../typicalday-owenflow-0.1.0-rc.3.tgz"
npm install --save-dev typescript@5.9.3
```

The package provides `@typicalday/owenflow` for workflow compilation and execution, `@typicalday/owenflow/artifact` for artifact declarations, `@typicalday/owenflow/step-api` for step authoring types, and `@typicalday/owenflow/verification` for verification planning. Hono is an example development dependency. From the Owenflow checkout, `npm run check:package` packs and tests the public JavaScript modules and TypeScript declarations in a separate project.

Run `npm run bench:request` to sample in-process latency for the normalizer behind Hono, with a direct handler as the baseline. It checks response equality and reports p50 and p95 in microseconds for each sample. The benchmark excludes network and startup time.

Create the following files in the temporary application. The owner declares the original and revised quote roles with one payload type and schema, then composes a step instance from the contract and its separately authored handler. The handler consumes its typed input and returns its output without changing shared state.

`contracts.mts`

```typescript
import { ArtifactDefinition } from '@typicalday/owenflow/artifact';
import type { Step } from '@typicalday/owenflow/step-api';

type Quote = { text: string };
const quoteSchema = {
  type: 'object',
  properties: { text: { type: 'string', minLength: 1 } },
  required: ['text'],
  additionalProperties: false,
} as const;

class OriginalQuote extends ArtifactDefinition<Quote> {
  constructor() { super('quote.original', quoteSchema); }
}

class RevisedQuote extends ArtifactDefinition<Quote> {
  constructor() { super('quote.revised', quoteSchema); }
}

const original = new OriginalQuote();
const revised = new RevisedQuote();
export const reviseStep = { id: 'revise', inputs: { original }, outputs: { revised } };
export type ReviseHandler = Step<typeof reviseStep.inputs, typeof reviseStep.outputs>['run'];
```

`revise.mts`

```typescript
import type { ReviseHandler } from './contracts.mjs';

export const revise: ReviseHandler = ({ inputs }) => ({
  revised: { text: inputs.original.text.trim() },
});
```

`main.mts`

```typescript
import { compileWorkflow, runWorkflow, StepDefinition } from '@typicalday/owenflow';
import { planVerification } from '@typicalday/owenflow/verification';
import type { VerificationSuite } from '@typicalday/owenflow/verification';
import { reviseStep } from './contracts.mjs';
import { revise } from './revise.mjs';

const compile = (run: typeof revise) => compileWorkflow({
  inputs: reviseStep.inputs,
  steps: [new StepDefinition({ ...reviseStep, run })],
  outputs: reviseStep.outputs,
});
const workflow = compile(revise);
const { runId, outputs, trace } = await runWorkflow(workflow, {
  inputs: { original: { text: '  Owenflow  ' } },
  onTrace({ stepId, status }) { console.log(stepId, status); },
});
console.log(JSON.stringify({ runId, outputs, trace }, null, 2));

const suites: readonly VerificationSuite[] = [
  { id: 'revise-step', subjects: [{ kind: 'step', step: 'revise' }] },
  { id: 'quote-schema', subjects: [{ kind: 'contract', artifact: 'quote.original' }] },
];

const priorWorkflow = compile(({ inputs }) => ({ revised: { text: inputs.original.text } }));
const baseline = { workflow: priorWorkflow, suites };
const changes = [{ kind: 'implementation', step: 'revise' }] as const;
const plan = planVerification(workflow, suites, { baseline, complete: true, changes });
const fallback = planVerification(workflow, suites, { baseline, complete: false, changes });
console.log(plan.mode, plan.selected.map(({ id }) => id), plan.deferred);
console.log(fallback.mode, fallback.selected.map(({ id }) => id), fallback.fallbackReasons);
```

```sh
./node_modules/.bin/tsc --module NodeNext --target ES2023 --strict --outDir dist main.mts
node dist/main.mjs
```

The workflow returns `{ revised: { text: 'Owenflow' } }`. Its trace identifies both roles by their declared names. Declaration instances and their own schema or port containers are frozen. Named subclasses can set their role name or step options through the base constructor. Keep invocation state in the delegated handler and its JSON payloads. Plain declarations and the `defineArtifact` and `defineStep` factories also work.

The planner selects `revise-step` for the classified handler change and defers `quote-schema`. The incomplete change manifest selects both suites. Registered suites can make claims about a step, an input binding, a contract, an artifact instance, or an integration with upstream dependencies. A new instance can require evidence about that instance without changing its contract. The planner reports selections and reasons for a test runner to act on. Supply the approved baseline graph and suite inventory. The planner detects schema changes between graphs. It falls back to all registered suites when the baseline, classification, or relevant implementation or contract coverage is missing, or when graph wiring or suite declarations change.

## Selective verification walkthrough

Run the [image dimension example](examples/verification/workflow.ts) from this checkout after `npm ci`:

```sh
node --experimental-strip-types examples/verification/run.ts
```

The example calculates resize dimensions and orientation using JSON metadata. It does not read or modify image pixels. Lowering the maximum edge from 640 to 320 selects the resize check and the preview binding check. The preview uses the resulting dimensions and orientation. The receipt depends only on the upload ID, so the walkthrough defers its check and CI still runs it. The runner prints the reasons and executes the selected checks with Node’s test runner.

A second run swaps the width and height of a portrait while keeping the same schema. The resulting landscape plan passes schema validation. The resize step’s own test catches the rotation.

## Run traces and artifact validation

Each run gets an opaque ID. Trace events include the step ID, status, elapsed time relative to run start, wait time, and duration when the step started and ended. Artifact references identify seeded input or the step that produced it. They carry a run-local occurrence ID and version 1 for this single-attempt runtime. The occurrence ID stays the same when a downstream step reads that output. Only succeeded steps list committed outputs.

Trace records carry graph identifiers and timing without artifact values, exception text, or cancellation reasons. Use static identifiers in graph declarations. Failures expose a summary message, the run ID, and the trace through `WorkflowRunError`. Input validation details, handler exceptions, and cancellation reasons are available through its cause. Handle the cause within the host's error policy because it can contain application data.

Set `onTrace` on the run request to receive live events in trace order. The callback receives the same frozen objects as the final trace, including failure and skip events. It runs synchronously when each event is recorded, so time spent in the callback adds to request latency. Owenflow ignores callback exceptions and does not await returned promises. Delivery is in-process and lasts only for the invocation.

Pass an `AbortSignal` with `runWorkflow(workflow, { inputs, signal })` to cancel. Owenflow signals running handlers with a standard `AbortError`, skips unstarted steps, and discards later outputs. The host can read the original reason from `WorkflowRunError.cause`. A handler must cooperate with its signal to stop its own work. Execution state and traces are in memory for one invocation.

Artifact schemas use a Draft 2020-12 profile backed by `@cfworker/json-schema`. It supports JSON Schema objects and booleans, object and array constraints, scalar constraints, common applicators such as `allOf` and `if`, and static references to definitions and anchors in the same declared schema. Local reference fragments accept URI percent escapes and JSON Pointer escapes (`~0` and `~1`). Compilation rejects malformed recognized keywords, unresolved references, and reference cycles that recurse without descending into the data. Dynamic references, custom vocabularies, legacy recursive references, remote schema loading, `unevaluatedProperties`, and `unevaluatedItems` are outside the profile. Use `additionalProperties` and `items` to constrain extra properties and array elements within the same schema object. Owenflow validates plain JSON values and freezes their snapshots at entry and at each step's output boundary. The TypeScript payload type and JSON Schema must describe the same values.

An empty `enum` accepts no values, and repeated entries leave membership unchanged. Draft 2020-12 recommends nonempty, unique entries. `format` follows the underlying validator's supported checks, so applications should use a dedicated check when they rely on a specific format. [Draft 2020-12 enum](https://json-schema.org/draft/2020-12/json-schema-validation#name-enum)

Run the optional profile check against a local Git checkout containing the pinned [JSON Schema Test Suite revision](https://github.com/json-schema-org/JSON-Schema-Test-Suite/tree/e2a68a15cd490750fd6b95e604e4054d7d978d1f/validation/tests):

```sh
npm run check:schema-conformance -- /path/to/JSON-Schema-Test-Suite
```

The command reads 275 schema groups and runs their 1,013 ordinary Draft 2020-12 cases through workflow compilation and execution. It reports discrepancies by fixture and exits nonzero for any mismatch. It excludes other drafts, tagged format profiles, external schemas, non-progressing recursion cases, and the unsupported keywords above, including their use inside subschemas. Optional and proposed cases are outside the selection. The check reads the pinned Git files locally without fetching anything and runs separately from routine CI.

## Step ownership

The normalization pilot separates the approved contract and graph from the implementation, acceptance tests, and transport. Run the scope checker from trusted policy against the owner-approved base and candidate. Static checks catch prohibited dependencies and out-of-scope edits. Owners control task scope, fixtures, and acceptance. Treat handler code as trusted code in the same process. [Step contribution rules](AGENTS.md) · [Engineering charter](docs/charter.md)

### Use the step policy in your app

The package includes the optional `owenflow-policy` command. Install the pinned package and TypeScript `5.9.3` in a separate trusted tooling directory as development dependencies. The runtime and its dependency graph do not load TypeScript.

At the root of the approved app commit, add `.owenflow-policy.json`. List each delegable implementation and its owner-controlled contract by repository-relative `.ts` path.

```json
{
  "steps": [{ "path": "steps/quote-order.ts", "contract": "contract.ts" }]
}
```

The file-scope guard reads that inventory from the approved commit. Supply the full base SHA and the one exact path authorized for the task. Run the installed command from the trusted tools directory against a separate candidate checkout.

```sh
./node_modules/.bin/owenflow-policy "$candidate_checkout" "$approved_base_sha" steps/quote-order.ts
```

The command compares committed, staged, unstaged, and untracked changes. It excludes untracked files in the checkout's root `node_modules/` and `dist/`. The handler may use named type-only imports from its declared contract and `@typicalday/owenflow/step-api`. Keep the graph, schema, fixtures, adapters, and policy inventory outside the delegated file. Run your app's trusted typecheck and acceptance tests separately. Use a reviewer-controlled checkout, Git setup, and tool installation, with the base and exact task path selected independently of the candidate. The command is a static check. Runtime isolation and hosted merge enforcement require their own controls.

Business fields such as `reason` may be defined in an output object or read from an explicit input path such as `inputs.request.reason`. Keep those reads rooted in the handler's validated inputs. A step uses `signal.aborted` for cancellation and does not read `signal.reason`.
