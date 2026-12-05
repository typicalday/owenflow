# Owenflow execution model

Owenflow and Owenloop compose workflows through named artifacts. The owner binds
each step's input ports to artifact declarations. The consumer declares the
artifact it needs and the graph supplies its producer. A declaration name
identifies a role in the graph. A run-local occurrence identifies the particular
value available for that role during one invocation. [Owenflow graph compilation](../src/core/workflow.ts) · [Owenloop `buildGraph`](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/src/model.ts#L1761-L1825)

## A request graph

Consider an endpoint that accepts credentials and a body. It seeds
`request.credentials` and `request.body`. A verifier produces `actor.verified`
while a parser independently produces `body.parsed`. The permission step
consumes both artifacts and produces `permissions.result`. The body can finish
while verification is still pending. The permission step becomes ready when
both outputs have been published.

The owner can compose this graph with either a session verifier or a token
verifier that satisfies the same `actor.verified` contract. The parser and
permission handler need no changes. Registering both as producers in one
graph fails compilation. This example illustrates composition-time selection.
An application that needs to choose per request can make that choice explicitly
in its adapter or in a single declared producer. The example describes wiring.
The application still supplies the actual credential and permission checks.

## What happens at runtime

**Owenflow** validates and freezes all seeded inputs before it starts handlers.
It schedules each step once per successful invocation as its dependencies
finish. A step publishes its outputs together after validation. A refusal stops
the run, signals running handlers to cancel and skips unstarted steps. Values
are immutable JSON snapshots and each committed occurrence has version 1.
The run owns its state in memory. It waits for every scheduled step to complete
before returning outputs, including steps that do not produce an exported
artifact. [Owenflow `runWorkflow`](../src/core/workflow.ts)

**Owenloop** keeps artifact state and version history in SQLite. Its ordinary
`inputsGreen` firing rule requires green inputs and an output debt. Providing
an input validates it where a schema applies, advances the version and calls
`settle`. Settlement materializes owed outputs and applies decisions to a
fixed point, so a changed input version can re-arm downstream work. An
authorized `reject` records a verdict on a built version and settles again.
Leases and input fingerprints support resumed work and stale-commit checks.
[Owenloop persistence and firing rules](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/docs/design.md#L24-L86) · [`eligibleFirings`](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/src/model.ts#L836-L896) · [`provideInput`](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/src/engine.ts#L1531-L1559) · [`settle`](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/src/engine.ts#L4400-L4433) · [`reject`](https://github.com/typicalday/owenloop/blob/4e0aca71ce59541b91fab7723ccb36da170f5c8a/src/engine.ts#L3653-L3765)

Owenflow's current HTTP adapter awaits the in-request workflow. Continuing work
after a response or on a remote worker would require a defined response
boundary, durable handoff and rules for resuming or retrying work. Those
behaviors are future design work. [Owenflow HTTP adapter](../examples/normalize-message/http.ts)

## Public API

- `@typicalday/owenflow` provides `StepDefinition`, `compileWorkflow`,
  `describeWorkflow`, and `runWorkflow`.
- `@typicalday/owenflow/artifact` provides `ArtifactDefinition` and the JSON
  types used to declare named roles. Use distinct names for distinct
  artifacts, even when their payload type and schema are identical.
- `@typicalday/owenflow/step-api` provides authoring types such as `Step`.
  Delegated handlers can import their contract types without importing the
  runtime.
- `@typicalday/owenflow/verification` provides `planVerification` and types
  for describing the claims a suite checks.

Create an `ArtifactDefinition` for each role and a `StepDefinition` for each
handler as in [create-order](../examples/create-order/workflows/order/workflow.ts). The checked application format keeps
artifact declarations in owner-controlled files. A workflow constructs each
`StepDefinition` with the registered contract and its matching handler.
The engine compiles port names, artifact roles and their schemas before work
begins. Consumers of a reusable step import the same canonical declarations
when composing a second workflow. Two differently named roles with the same
payload shape remain distinct.

## Trace and cancellation

Each run gets an opaque ID. A trace event reports the step ID, status, elapsed
time, wait time, duration when known, and input and output provenance. An
artifact occurrence keeps the same ID between a successful producer's output
and its consumers' input. Trace events use graph identifiers, so declare
those identifiers statically. Values, exception text, and cancellation
reasons stay out of the trace.

Set `onTrace` on the run request to receive the same frozen event objects in
trace order as they are recorded. The callback runs synchronously and adds
its CPU time to request latency. Owenflow ignores observer exceptions and
rejections and does not await observer promises. Live delivery is in process.

Set `signal` on the run request to cancel. Owenflow signals running handlers
with a standard `AbortError`, skips unstarted steps, and discards later
outputs. Running handlers must cooperate with cancellation. The host can
read the run ID and trace on `WorkflowRunError`. Its `cause` may contain
application data and belongs within the host's error policy.

## Artifact validation

Owenflow validates plain JSON values and freezes snapshots at entry and at
each step's output boundary. The TypeScript payload type and JSON Schema
must describe the same values. The Draft 2020-12 profile uses
`@cfworker/json-schema` and supports schema objects and booleans, object and
array constraints, scalar constraints, common applicators, and static
references to definitions and anchors in the same declared schema. Local
reference fragments support URI percent escapes and JSON Pointer escapes
(`~0` and `~1`).

Compilation rejects malformed recognized keywords, unresolved references,
and reference cycles that recurse without descending into the data.
Dynamic references, custom vocabularies, legacy recursive references, remote
schema loading, `unevaluatedProperties`, and `unevaluatedItems` are outside
the profile. Use `additionalProperties` and `items` to constrain extra
properties and elements within the same schema object.

An empty `enum` accepts no values, and duplicate entries leave membership
unchanged. `format` follows the validator's supported checks. Use a dedicated
check when your application relies on a specific format. [Draft 2020-12 enum](https://json-schema.org/draft/2020-12/json-schema-validation#name-enum)

Run `npm run check:schema-conformance -- /path/to/JSON-Schema-Test-Suite`
against a local checkout containing the
[pinned suite revision](https://github.com/json-schema-org/JSON-Schema-Test-Suite/tree/e2a68a15cd490750fd6b95e604e4054d7d978d1f/validation/tests).
It checks 1,013 ordinary Draft 2020-12 cases across 275 groups and exits
nonzero on a discrepancy. Other drafts, tagged format profiles, external
schemas, non-progressing recursion, unsupported keywords, and optional and
proposed cases are outside the selection. The check reads the pinned Git
files locally and runs separately from routine CI.

## Evidence and limits

In the request example, the permission step's input trace carries the same
`actor.verified` occurrence ID as the verifier's committed output. The trace
records producer and port, input availability, status and timing without payload or
exception details. [Trace event schema](../src/core/trace.ts)

The default repository check selects suites by changed files and their registered
owners. An implementation change selects the owner's unit tests and whole-workflow
acceptance for every registered graph that includes the step. A side branch can
refuse or delay the run even when its output never reaches the exported artifact.
A whole-workflow suite declares `{ kind: 'workflow' }`. Existing
`integration` subjects also cover the whole graph for contract and implementation
changes. The planner also accepts direct step, binding, contract, and instance
claims. Unknown dependencies or incompatible inventories require broader coverage.
Deferred suites receive no new verdict. [Verification planner](../src/verification/index.ts)

To inspect a complete small example, open the [normalize-message contract](../examples/normalize-message/steps/normalize-message/contract.ts) and [isolated unit suite](../examples/normalize-message/steps/normalize-message/run.test.ts). The authorized implementation is [run.ts](../examples/normalize-message/steps/normalize-message/run.ts). Its inputs are sufficient to implement it. The [application inventory](../examples/normalize-message/.owenflow-policy.json) ties the implementation to that suite and the real HTTP/CLI acceptance suite. Run the [verification commands](./trusted-pr-scope.md#verify-an-application) from an application checkout with an approved baseline.
