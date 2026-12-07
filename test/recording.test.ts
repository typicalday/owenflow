import assert from "node:assert/strict";
import { test } from "node:test";
import { compileWorkflow, defineArtifact, defineStep, runWorkflow, WorkflowRunError } from "../src/core/index.ts";
import type { JsonValue, TraceEvent } from "../src/core/index.ts";
import { decodeInvocationRecord } from "../src/recording/format.ts";
import { createInvocationRecorder, MAX_CAPTURE_BYTES } from "../src/recording/recorder.ts";
import type { InvocationRecord, RecordingPolicy } from "../src/recording/recorder.ts";
import goldenRecording from "./fixtures/invocation-record-v1.json" with { type: "json" };

const seed = defineArtifact<{ readonly label: string; readonly secret: string }>("Seed", {
  type: "object",
  properties: { label: { type: "string" }, secret: { type: "string" } },
  required: ["label", "secret"],
  additionalProperties: false,
  description: "contract annotations stay outside recording metadata",
});
const result = defineArtifact<string>("Result", { type: "string" });
const companion = defineArtifact<number>("Companion", { type: "number" });
const finish = defineStep({
  id: "finish",
  inputs: { seed },
  outputs: { result, companion },
  run: ({ inputs }) => ({ result: inputs.seed.label, companion: 7 }),
});
const workflow = compileWorkflow({ inputs: { seed }, outputs: { receipt: result }, steps: [finish] });
const identity = { entrypoint: "POST /orders", workflowName: "order.create", workflowRevision: "test-1" };
const inputs = { seed: { label: "🚀", secret: "never retained" } };

function commits(record: InvocationRecord) {
  return record.events.flatMap((event) => event.kind === "artifacts-committed" ? [event.artifacts] : []);
}

test("records atomic artifact commits and correlates the transport output without default values", async () => {
  const recorder = createInvocationRecorder({ ...identity, workflow });
  const trace: TraceEvent[] = [];
  const result = await runWorkflow(workflow, { inputs, recording: recorder, onTrace: (event) => {
    trace.push(event);
    return Promise.reject(new Error("observer throws"));
  } });
  const record = recorder.finish({
    status: "succeeded",
    transport: { kind: "http", status: 409 },
    outputs: [{ port: "receipt", transport: "body" }],
  });

  assert.equal(record.schemaVersion, 1);
  assert.equal(record.runId, result.runId);
  assert.equal(record.invocationId, recorder.invocationId);
  assert.notEqual(record.invocationId, record.runId);
  assert.deepEqual(trace, result.trace);
  for (const event of record.events) {
    if (event.kind !== "step") continue;
    const engineTrace = trace.find(({ status }) => status === event.trace.status);
    assert.deepEqual(event.trace, engineTrace);
    assert.notEqual(event.trace, engineTrace);
    assert.notEqual(event.trace.inputs[0]?.source, engineTrace?.inputs[0]?.source);
  }
  assert.equal(record.workflowName, identity.workflowName);
  assert.equal(record.workflowRevision, identity.workflowRevision);
  assert.ok(!JSON.stringify(record).includes("contract annotations"));
  assert.ok(!JSON.stringify(record).includes(inputs.seed.secret));
  assert.ok(!JSON.stringify(record).includes(inputs.seed.label));
  assert.deepEqual(record.events.map((event) => [event.seq, event.kind]), [
    [1, "invocation-started"], [2, "run-started"], [3, "artifacts-committed"], [4, "step"],
    [5, "artifacts-committed"], [6, "step"], [7, "invocation-finished"],
  ]);
  assert.ok(record.events.every((event, index) => event.elapsedMs >= (record.events[index - 1]?.elapsedMs ?? 0)));
  const [seeded, outputs] = commits(record);
  const [seedCommit] = seeded ?? [];
  const [resultCommit, companionCommit] = outputs ?? [];
  assert.ok(seedCommit && resultCommit && companionCommit);
  assert.deepEqual(seedCommit.source, { kind: "seeded" });
  assert.deepEqual(companionCommit.source, { kind: "step", stepId: "finish" });
  assert.deepEqual(resultCommit.capture, { status: "omitted" });
  assert.equal(result.trace[0]!.inputs[0]!.artifactId, seedCommit.artifactId);
  assert.equal(result.trace[1]!.outputs[0]!.artifactId, resultCommit.artifactId);
  assert.deepEqual(record.outcome, {
    status: "succeeded", transport: { kind: "http", status: 409 },
    outputs: [{ port: "receipt", transport: "body", artifactId: resultCommit.artifactId }],
  });
  assert.equal(record, recorder.finish({ status: "failed", phase: "runtime" }));
  assert.ok(Object.isFrozen(record) && Object.isFrozen(record.events) && Object.isFrozen(resultCommit));
});

test("scopes capture to each approved artifact occurrence and counts cumulative JSON UTF-8 bytes", async () => {
  for (const mode of ["selected", "local-debug"] as const) {
    const fields = ["label"];
    const policy: RecordingPolicy = { mode, artifacts: [{ name: seed.name, fields }, { name: result.name }], maxBytes: 21 };
    const recorder = createInvocationRecorder({ ...identity, workflow, policy });
    fields.push("secret");
    await runWorkflow(workflow, { inputs, recording: recorder });
    const record = recorder.finish({ status: "succeeded", outputs: [] });
    assert.deepEqual(commits(record).flat().map(({ artifactName, capture }) => [artifactName, capture]), [
      ["Seed", { status: "captured", value: { label: "🚀" }, fields: ["label"] }],
      ["Result", { status: "limit" }],
      ["Companion", { status: "omitted" }],
    ]);
    assert.ok(!JSON.stringify(record).includes(inputs.seed.secret));
    assert.ok(!JSON.stringify(record.events.filter((event) => event.kind === "step")).includes(inputs.seed.label));
  }
});

test("records decode and input failures without unvalidated values", async () => {
  const decode = createInvocationRecorder({ ...identity, workflow });
  const failedDecode = decode.finish({ status: "failed", phase: "decode", transport: { kind: "http", status: 400 } });
  assert.deepEqual(decodeInvocationRecord(failedDecode), failedDecode);
  assert.equal(failedDecode.runId, null);
  assert.deepEqual(failedDecode.events.map((event) => event.kind), ["invocation-started", "invocation-finished"]);

  const recording = createInvocationRecorder({
    ...identity, workflow, policy: { mode: "selected", artifacts: [{ name: seed.name }] },
  });
  await assert.rejects(runWorkflow(workflow, { inputs: { seed: { secret: inputs.seed.secret } }, recording }),
    (error: unknown) => error instanceof WorkflowRunError && error.phase === "input");
  const failedInput = recording.finish({ status: "failed", phase: "input" });
  assert.deepEqual(decodeInvocationRecord(failedInput), failedInput);
  assert.ok(failedInput.runId);
  assert.equal(commits(failedInput).length, 0);
  assert.deepEqual(failedInput.events.flatMap((event) => event.kind === "step" ? [event.trace.status] : []), ["skipped"]);
  assert.ok(!JSON.stringify(failedInput).includes(inputs.seed.secret));
});

test("invalid step output cancels concurrent steps and never commits part of its batch", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const independent = defineArtifact<string>("Independent", true);
  const invalid = defineStep({
    id: "invalid", inputs: { seed }, outputs: { result, companion },
    run: () => ({ result: "invalid sibling must not appear", companion: NaN }),
  });
  const concurrent = defineStep({
    id: "concurrent", inputs: { seed }, outputs: { independent },
    run: async () => { await gate; return { independent: "late output must not appear" }; },
  });
  const downstream = defineStep({
    id: "downstream", inputs: { result }, outputs: {},
    run: () => ({}),
  });
  const anotherConsumer = defineStep({
    id: "another-consumer", inputs: { receipt: result }, outputs: {},
    run: () => ({}),
  });
  const workflow = compileWorkflow({
    inputs: { seed }, outputs: { result }, steps: [invalid, concurrent, downstream, anotherConsumer],
  });
  const recording = createInvocationRecorder({
    ...identity, workflow, policy: { mode: "local-debug", artifacts: [{ name: result.name }, { name: independent.name }] },
  });
  try {
    await assert.rejects(runWorkflow(workflow, { inputs, recording }),
      (error: unknown) => error instanceof WorkflowRunError && error.phase === "step");
  } finally {
    release();
  }
  const record = recording.finish({ status: "failed", phase: "step", transport: { kind: "cli", exitCode: 1 } });
  assert.deepEqual(decodeInvocationRecord(record), record);
  assert.deepEqual(commits(record).flat().map((artifact) => artifact.artifactName), ["Seed"]);
  assert.deepEqual(record.events.flatMap((event) => event.kind === "step" ? [[event.trace.stepId, event.trace.status]] : []), [
    ["invalid", "started"], ["concurrent", "started"], ["invalid", "failed"],
    ["concurrent", "cancelled"], ["downstream", "skipped"], ["another-consumer", "skipped"],
  ]);
  const events = record.events.map((event) => event.kind === "step" && event.trace.stepId === "another-consumer"
    ? { ...event, trace: { ...event.trace, inputs: event.trace.inputs.map((input) => ({ ...input, artifactId: "opaque:missing" })) } }
    : event);
  assert.throws(() => decodeInvocationRecord({ ...record, events }), /invalid Owenflow invocation record/);
});

test("accepts independent steps finishing in observed order and using different ports for the same artifact", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const slow = defineStep({
    id: "slow", inputs: { seed }, outputs: { result },
    run: async ({ inputs }) => { await gate; return { result: inputs.seed.label }; },
  });
  const fast = defineStep({
    id: "fast", inputs: { request: seed }, outputs: { companion },
    run: () => ({ companion: 7 }),
  });
  const workflow = compileWorkflow({ inputs: { seed }, outputs: { result, companion }, steps: [slow, fast] });
  const recording = createInvocationRecorder({ ...identity, workflow });
  await runWorkflow(workflow, { recording, inputs, onTrace: (event) => {
    if (event.stepId === "fast" && event.status === "succeeded") release();
  } });
  const record = decodeInvocationRecord(recording.finish({ status: "succeeded", outputs: [] }));
  assert.deepEqual(record.graph.steps.map(({ id }) => id), ["slow", "fast"]);
  assert.deepEqual(record.events.flatMap((event) =>
    event.kind === "step" && event.trace.status === "succeeded" ? [event.trace.stepId] : []), ["fast", "slow"]);
});

test("refuses unsafe policies and prevents reusing a recorder across runs", async () => {
  const policies: readonly RecordingPolicy[] = [
    { mode: "selected", artifacts: [] },
    { mode: "local-debug", artifacts: [{ name: "Unknown" }] },
    { mode: "selected", artifacts: [{ name: seed.name }, { name: seed.name }] },
    { mode: "selected", artifacts: [{ name: seed.name, fields: ["label", "label"] }] },
    { mode: "selected", artifacts: [{ name: seed.name }], maxBytes: MAX_CAPTURE_BYTES + 1 },
  ];
  for (const policy of policies) assert.throws(() => createInvocationRecorder({ ...identity, workflow, policy }), TypeError);

  const recording = createInvocationRecorder({ ...identity, workflow });
  const controller = new AbortController();
  controller.abort(new Error(inputs.seed.secret));
  await assert.rejects(runWorkflow(workflow, { inputs, recording, signal: controller.signal }),
    (error: unknown) => error instanceof WorkflowRunError && error.phase === "aborted");
  await assert.rejects(runWorkflow(workflow, { inputs, recording }), /unused/);
  const cancelled = recording.finish({ status: "cancelled", phase: "aborted", transport: { kind: "cli", exitCode: 130 } });
  assert.deepEqual(decodeInvocationRecord(cancelled), cancelled);
  assert.equal(commits(cancelled).length, 0);
  assert.ok(!JSON.stringify(cancelled).includes(inputs.seed.secret));
});

test("validates persisted records without accepting invalid nested capture data or unsupported versions", async () => {
  const recording = createInvocationRecorder({
    ...identity, workflow, policy: { mode: "selected", artifacts: [{ name: seed.name, fields: ["label"] }] },
  });
  await runWorkflow(workflow, { recording, inputs });
  const record = recording.finish({ status: "succeeded", outputs: [{ port: "receipt", transport: "body" }] });
  const decoded = decodeInvocationRecord(JSON.parse(JSON.stringify(record)));
  assert.deepEqual(decoded, record);
  assert.ok(Object.isFrozen(decoded) && Object.isFrozen(commits(decoded)[0]?.[0]?.capture));

  assert.throws(() => decodeInvocationRecord({ ...record, schemaVersion: 2 }), /invalid Owenflow invocation record/);
  assert.throws(() => decodeInvocationRecord({ ...record, policy: { mode: "metadata", maxBytes: 0 } }),
    /invalid Owenflow invocation record/);
  const events = record.events.map((event) => event.kind === "artifacts-committed"
    ? { ...event, artifacts: event.artifacts.map((artifact) => ({ ...artifact, capture: { status: "captured" } })) }
    : event);
  assert.throws(() => decodeInvocationRecord({ ...record, events }), /invalid Owenflow invocation record/);
});

test("reads the v1 fixture with opaque artifact IDs and validates its references and order", () => {
  const record = decodeInvocationRecord(goldenRecording);
  assert.deepEqual(record, goldenRecording);
  const [, , seed, started, committed, succeeded] = record.events;
  assert.ok(seed?.kind === "artifacts-committed" && committed?.kind === "artifacts-committed");
  assert.ok(started?.kind === "step" && succeeded?.kind === "step");
  assert.ok(record.outcome.status === "succeeded");
  const [input] = started.trace.inputs;
  const [result, companion] = committed.artifacts;
  const [output] = record.outcome.outputs;
  assert.ok(input && result && companion && output);

  function withEvents(...replacements: (typeof record.events)[number][]) {
    return { ...record, events: record.events.map((event) => replacements.find(({ seq }) => seq === event.seq) ?? event) };
  }
  const invalidRecords = {
    "dangling input reference": withEvents({
      ...started, trace: { ...started.trace, inputs: [{ ...input, artifactId: "opaque:missing" }] },
    }),
    "invalid availability": withEvents({
      ...started, trace: { ...started.trace, inputs: [{ ...input, available: false }] },
    }),
    "reused ID for another artifact": withEvents({
      ...committed, artifacts: [result, { ...companion, artifactId: result.artifactId }],
    }),
    "reversed output bindings": withEvents({ ...committed, artifacts: [companion, result] }),
    "commit after success": withEvents({ ...succeeded, seq: committed.seq }, { ...committed, seq: succeeded.seq }),
    "start before seed": withEvents({ ...started, seq: seed.seq }, { ...seed, seq: started.seq }),
    "outcome points to another artifact": {
      ...record, outcome: { ...record.outcome, outputs: [{ ...output, artifactId: companion.artifactId }] },
    },
  };
  for (const [label, invalid] of Object.entries(invalidRecords)) {
    assert.throws(() => decodeInvocationRecord(invalid), /invalid Owenflow invocation record/, label);
  }
});

test("measures escaped Unicode accurately without capturing oversized or deeply nested values", async () => {
  const payload = defineArtifact<unknown>("Payload", true);
  const passthrough = compileWorkflow({ inputs: { payload }, outputs: { payload }, steps: [] });
  async function recordValue(value: JsonValue, maxBytes: number) {
    const recording = createInvocationRecorder({
      ...identity,
      workflow: passthrough,
      policy: { mode: "local-debug", artifacts: [{ name: payload.name }], maxBytes },
    });
    const run = await runWorkflow(passthrough, { recording, inputs: { payload: value } });
    const record = recording.finish({ status: "succeeded", outputs: [{ port: "payload", transport: "body" }] });
    return { capture: commits(decodeInvocationRecord(JSON.parse(JSON.stringify(record))))[0]?.[0]?.capture, run };
  }

  const escaped = { "\u0000🧪": "\\\"\n\b\r\f\t\u0000🤖é中\ud800\udc00x\ud800".repeat(8_000) };
  const exact = Buffer.byteLength(JSON.stringify(escaped));
  assert.deepEqual((await recordValue(escaped, exact)).capture, { status: "captured", value: escaped });
  assert.deepEqual((await recordValue(escaped, exact - 1)).capture, { status: "limit" });

  const wide = Array.from({ length: 20_000 }, () => 0);
  const limited = await recordValue(wide, 100);
  assert.deepEqual(limited.capture, { status: "limit" });
  assert.equal((limited.run.outputs.payload as readonly unknown[]).length, wide.length);

  let deep: JsonValue = "bottom";
  for (let index = 0; index < 600; index++) deep = [deep];
  assert.deepEqual((await recordValue(deep, 4096)).capture, { status: "limit" });
});

test("rejects records with spliced run events, substituted outcomes, invalid projections, or overspent budgets", async () => {
  async function makeRecord() {
    const recording = createInvocationRecorder({
      ...identity, workflow, policy: { mode: "selected", artifacts: [{ name: seed.name, fields: ["label"] }] },
    });
    await runWorkflow(workflow, { recording, inputs });
    return recording.finish({ status: "succeeded", outputs: [{ port: "receipt", transport: "body" }] });
  }
  const record = await makeRecord();
  const other = await makeRecord();
  const seeded = commits(record)[0]![0]!;
  assert.ok(record.outcome.status === "succeeded");
  assert.ok(other.events[1]?.kind === "run-started");
  const output = record.outcome.outputs[0]!;
  const invalidRecords: unknown[] = [
    { ...record, events: [record.events[0], other.events[1], ...record.events.slice(2)] },
    { ...record, events: record.events.map((event, index) => (index === 3 ? { ...event, seq: 2 } : event)) },
    { ...record, outcome: { ...record.outcome, outputs: [{ ...output, artifactId: seeded.artifactId }] } },
    { ...record, policy: { ...record.policy, maxBytes: 1 } },
    {
      ...record, events: record.events.map((event) => event.kind === "artifacts-committed" && event.seq === 3
        ? { ...event, artifacts: [{ ...seeded, capture: { ...seeded.capture, fields: ["secret"] } }] }
        : event),
    },
    {
      ...record, events: record.events.map((event) => event.kind === "artifacts-committed" && event.seq === 3
        ? { ...event, artifacts: [{ ...seeded, source: { kind: "step", stepId: "finish" } }] }
        : event),
    },
  ];
  for (const invalid of invalidRecords) assert.throws(() => decodeInvocationRecord(invalid), /invalid Owenflow invocation record/);
});
