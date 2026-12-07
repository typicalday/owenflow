# Recording a workflow invocation

For a runnable HTTP and CLI walkthrough, see [Inspect a recorded order](../examples/create-order/README.md#inspect-a-recorded-order).

## Recording contract

The engine publishes validated artifact occurrences. The optional recorder projects those events into a versioned document. A host creates one recorder per invocation, passes it to the workflow, and finishes it with the transport result. A sink receives the finished document. The core package contains the portable recorder and R2 adapter. The optional `@typicalday/owenflow-inspect` package contains the filesystem sink, Node CLI and browser viewer.

The order example has one HTTP route. The plain application uses `app` from the [order HTTP host](../examples/create-order/hosts/http.ts). To record the same route, supply a capture policy and a destination:

```js
const app = createOrderApp({
  recording: {
    policy: { mode: 'selected', artifacts: [{ name: 'order.receipt', fields: ['accepted', 'reason'] }] },
    save: (record) => sink.write(record),
  },
});
```

For another transport, import `createInvocationRecorder` from `@typicalday/owenflow/recording`. Supply the compiled workflow, a stable entrypoint label and a revision identifying the deployed workflow. Finish each exit path, including decode failures before any workflow starts. The [CLI host](../examples/create-order/hosts/cli.ts) shows how to correlate a workflow output with stdout.

Metadata capture is the default. Both value modes require an explicit list of approved artifacts. Listing fields keeps just those top-level fields, including the entire value of any selected field. Omitting `fields` authorizes the entire named artifact. Select only values appropriate for the storage destination. The default cumulative value budget is 64 KiB and the maximum is 1 MiB. The budget covers captured JSON values. Graph and event metadata are additional. A field projection also lists the exact keys it retained. A value that exceeds the byte budget or nests more than 512 levels receives the capture status `limit`. The artifact occurrence stays visible, and the workflow continues with its validated value.

The engine records validated seeds and publishes each step's outputs as a batch. Invocation and run IDs are UUIDs. Treat artifact occurrence IDs as opaque strings and follow references by equality. A committed occurrence becomes available to later consumers. Sequence numbers describe the order observed within an invocation. Artifact bindings describe causal dependencies between steps. Elapsed times use the host clock. Several events can have identical times, particularly in a Cloudflare Worker. Inspect sequence numbers and artifact IDs in that case. [Cloudflare Worker timers](https://developers.cloudflare.com/workers/runtime-apis/performance/)

## Storage adapters

| Adapter | Contract |
| --- | --- |
| `fileRecordingSink(directory)` from `@typicalday/owenflow-inspect/filesystem` | Writes one private, create-only JSON file per invocation. Point `owenflow-inspect <directory>` at that directory. The local UI is read-only and intended for a single-user machine. |
| `r2RecordingSink(env.RECORDINGS)` from `@typicalday/owenflow/adapters/r2` | Uses the Worker's private R2 bucket binding. A conditional put creates `runs/<invocationId>.json` and rejects a duplicate without replacing the first recording. Download a record to a private directory using its invocation ID as its filename to open it locally. |
| An application-owned adapter | Implement `RecordingSink.write(record): Promise<void>`. Receive a finished v1 document. Choose how the host handles delivery errors. An awaited write confirms storage before responding. A host using `ctx.waitUntil` for best-effort delivery should observe failures and account for its bounded lifetime. |

The recorder works in memory until the host finishes it. A terminated process can lose an unfinished recording. Retention, access control, delivery retries, and storage quotas belong to the host and its storage provider. The published [JSON Schema](../src/recording/invocation-record.schema.json) and `decodeInvocationRecord` from `@typicalday/owenflow/recording/format` give other viewers the same read contract. The decoder checks internal consistency. Use storage access controls to establish who can supply a recording. [Cloudflare execution context](https://developers.cloudflare.com/workers/runtime-apis/context/)

## Ownership and verification

| Owner | Responsibility | Evidence |
| --- | --- | --- |
| Engine | Assign artifact occurrences at validated commit points, report lifecycle events and preserve the existing observer API. | [Runtime tests](../test/workflow.test.ts) |
| Recorder | Maintain event order, project approved fields, enforce capture limits, and correlate response outputs. | [Recorder tests](../test/recording.test.ts) and the [persisted v1 fixture](../test/fixtures/invocation-record-v1.json) |
| Host | Choose the policy, map transport inputs and outputs, supply a revision, and deliver finished records. | [Shared HTTP cases](../examples/create-order/tests/order-cases.mjs) and [transport tests](../examples/create-order/tests/http.test.mjs) |
| Storage adapter | Persist a versioned document with create-only semantics. | [Filesystem and viewer tests](../packages/inspect/test/inspector.test.mjs) and [R2 tests](../test/r2-recording.test.ts) |
| Verification tooling | Check layer imports, demonstrate forbidden edges, exercise the installed package, and bundle and run the portable path in workerd. | [Boundary checks](../.dev/runtime-boundaries.mjs), [negative controls](../.dev/runtime-boundaries.test.mjs), and [Worker probe](../.dev/workerd/probe.mjs) |

A selective change that reaches the order workflow runs its host acceptance cases and Worker probe. An unrelated example edit defers the order host suites. Full verification also installs the optional inspector from its tarball and opens a saved invocation through its CLI.
