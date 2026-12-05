import assert from "node:assert/strict";
import { test } from "node:test";
import { compileWorkflow, defineArtifact, defineStep, describeWorkflow, runWorkflow, WorkflowRunError } from "../src/core/index.ts";
import type { TraceEvent } from "../src/core/index.ts";

const number = defineArtifact<number>("number", { type: "number" });
const incremented = defineArtifact<number>("incremented", { type: "number" });
const doubled = defineArtifact<number>("doubled", { type: "number" });
const increment = defineStep({
  id: "increment",
  inputs: { value: number },
  outputs: { result: incremented },
  run: ({ inputs }) => ({ result: inputs.value + 1 }),
});
const double = defineStep({
  id: "double",
  inputs: { value: incremented },
  outputs: { result: doubled },
  run: async ({ inputs }) => ({ result: inputs.value * 2 }),
});
const definition = { inputs: { initial: number }, outputs: { result: doubled }, steps: [double, increment] };

test("compiles typed declarations in arbitrary order and traces independent request runs", async () => {
  const workflow = compileWorkflow(definition);
  const [first, second] = await Promise.all([
    runWorkflow(workflow, { inputs: { initial: 2 } }),
    runWorkflow(workflow, { inputs: { initial: 9 } }),
  ]);
  assert.deepEqual(first.outputs, { result: 6 });
  assert.deepEqual(second.outputs, { result: 20 });
  assert.deepEqual(first.trace.map(({ stepId, status }) => ({ stepId, status })), [
    { stepId: "increment", status: "started" },
    { stepId: "increment", status: "succeeded" },
    { stepId: "double", status: "started" },
    { stepId: "double", status: "succeeded" },
  ]);
  assert.ok(Object.isFrozen(first.trace) && Object.isFrozen(first.trace[0]));
  assert.notEqual(first.runId, second.runId);
  assert.ok(first.trace.every(({ runId }) => runId === first.runId));
  assert.ok(second.trace.every(({ runId }) => runId === second.runId));
  const [start, finish, next] = first.trace;
  const [input] = start!.inputs;
  const [product] = finish!.outputs;
  const [downstreamInput] = next!.inputs;
  assert.deepEqual(input, {
    artifactId: `${first.runId}/number/1`,
    artifactName: "number",
    available: true,
    port: "value",
    source: { kind: "seeded" },
    version: 1,
  });
  assert.equal(product!.artifactId, downstreamInput!.artifactId);
  assert.notEqual(product!.artifactId, second.trace[1]!.outputs[0]!.artifactId);
  assert.deepEqual(downstreamInput!.source, { kind: "step", stepId: "increment" });
  assert.equal(product!.port, "result");
  assert.equal(downstreamInput!.port, "value");
  assert.ok(Object.isFrozen(start!.inputs) && Object.isFrozen(input!.source));
  assert.ok(Object.isFrozen(finish!.outputs) && Object.isFrozen(product));
  assert.deepEqual(start!.outputs, []);
  assert.equal(start!.durationMs, null);
  assert.equal(finish!.waitMs, start!.elapsedMs);
  assert.equal(finish!.durationMs, finish!.elapsedMs - start!.elapsedMs);
  assert.ok(next!.waitMs >= finish!.elapsedMs);

  const description = describeWorkflow(workflow);
  assert.deepEqual(description.artifacts, ["number", "doubled", "incremented"]);
  assert.deepEqual(description.steps.map(({ id, inputs, outputs }) => ({ id, inputs, outputs })), [
    { id: "increment", inputs: ["number"], outputs: ["incremented"] },
    { id: "double", inputs: ["incremented"], outputs: ["doubled"] },
  ]);
  assert.deepEqual(description.inputBindings, [{ port: "initial", artifact: "number" }]);
  assert.deepEqual(description.outputBindings, [{ port: "result", artifact: "doubled" }]);
  assert.deepEqual(description.steps[1]!.inputBindings, [{ port: "value", artifact: "incremented" }]);
  assert.deepEqual(description.steps[0]!.outputBindings, [{ port: "result", artifact: "incremented" }]);
  assert.deepEqual(description.contracts, description.artifacts.map((artifact) => ({
    artifact, schema: { type: "number" },
  })));
  assert.ok(Object.isFrozen(description.steps[0]!.inputs));
  assert.ok(Object.isFrozen(description.steps[0]!.inputBindings[0]));
  assert.ok(Object.isFrozen(description.contracts[0]!.schema));
});

test("rejects duplicate, missing and cyclic dependencies at compilation", () => {
  assert.throws(() => compileWorkflow({ ...definition, steps: [increment, increment] }), /duplicate step ID/);
  assert.throws(() => compileWorkflow({ ...definition, steps: [increment, { ...increment, id: "other" }] }), /duplicate producer/);
  assert.throws(() => compileWorkflow({ ...definition, steps: [double] }), /has no producer for artifact incremented/);
  assert.throws(() => compileWorkflow({ ...definition, steps: [increment] }), /has no producer for artifact doubled/);
  assert.throws(() => compileWorkflow({
    inputs: { initial: number },
    outputs: {},
    steps: [{ ...increment, outputs: { result: number } }],
  }), /duplicate producer/);
  assert.throws(() => compileWorkflow({
    inputs: {},
    outputs: { result: doubled },
    steps: [{ ...increment, inputs: { value: doubled } }, double],
  }), /cyclic step dependencies/);
  // Every step is checked even when it contributes nothing to the exported outputs.
  assert.throws(() => compileWorkflow({
    inputs: { initial: number },
    outputs: { passthrough: number },
    steps: [double],
  }), /step double has no producer for artifact incremented/);
  assert.throws(() => compileWorkflow({
    inputs: { initial: number },
    outputs: { passthrough: number },
    steps: [{ ...increment, inputs: { value: doubled } }, double],
  }), /cyclic step dependencies/);
  assert.throws(() => compileWorkflow({
    ...definition,
    steps: [{ ...increment, inputs: { value: defineArtifact<number>("number", true) } }, double],
  }), /duplicate artifact declaration/);
  assert.throws(() => compileWorkflow({
    ...definition,
    steps: [{ ...increment, run: 42 as never }, double],
  }), /must declare a run function/);
});

test("rejects malformed schemas during compilation even in unvisited branches", () => {
  for (const schema of [
    8,
    { type: "typo" },
    { minItems: -1 },
    { properties: { nested: { items: [true] } } },
    { anyOf: [true, { properties: { unused: { $ref: "#/$defs/missing" } } }] },
    { $defs: { unused: { pattern: "[" } } },
    { $defs: { unused: { $ref: "#/$defs/unused" } } },
    { patternProperties: { "[": true } },
    { allOf: [{ $anchor: "same" }, { $anchor: "same" }] },
    { $ref: "#/authorNote", authorNote: { type: "integer", minimum: "invalid" } },
    { type: "string", format: "__proto__" },
    { $dynamicRef: "#unknown" },
  ]) {
    const bad = defineArtifact("bad", schema as never);
    assert.throws(() => compileWorkflow({ inputs: { bad }, outputs: {}, steps: [] }), /artifact bad has an invalid schema/);
  }
});

test("admits an empty enumeration and rejects every instance", async () => {
  const value = defineArtifact("value", { enum: [] });
  const workflow = compileWorkflow({ inputs: { value }, outputs: { value }, steps: [] });
  for (const instance of [null, false, 42, "foo", [], {}]) {
    await assert.rejects(runWorkflow(workflow, { inputs: { value: instance } }),
      (error) => error instanceof WorkflowRunError && error.phase === "input");
  }
});

test("accepts repeated enum entries and still requires membership", async () => {
  const value = defineArtifact("value", { enum: ["pending", "pending", { width: 160 }, { width: 160 }] });
  const workflow = compileWorkflow({ inputs: { value }, outputs: { value }, steps: [] });
  for (const member of ["pending", { width: 160 }]) {
    assert.deepEqual((await runWorkflow(workflow, { inputs: { value: member } })).outputs, { value: member });
  }
  await assert.rejects(runWorkflow(workflow, { inputs: { value: { width: 320 } } }),
    (error) => error instanceof WorkflowRunError && error.phase === "input");
});

test("supports local references, including recursion that descends into the value", async () => {
  const tree = defineArtifact("tree", {
    $defs: {
      node: {
        type: "object",
        properties: {
          label: { type: "string" },
          children: { type: "array", items: { $ref: "#/$defs/node" } },
        },
        required: ["label"],
      },
    },
    $ref: "#/$defs/node",
  });
  const workflow = compileWorkflow({ inputs: { tree }, outputs: { tree }, steps: [] });
  const input = { tree: { label: "root", children: [{ label: "leaf" }] } };
  assert.deepEqual((await runWorkflow(workflow, { inputs: input })).outputs, input);
  await assert.rejects(runWorkflow(workflow, { inputs: { tree: { label: "root", children: [{}] } } }),
    (error) => error instanceof WorkflowRunError && error.phase === "input");
});

test("normalizes URI fragment escapes before resolving local JSON Pointers", async () => {
  const record = {
    type: "object", properties: { label: { const: "Owenflow" } }, required: ["label"], additionalProperties: false,
  };
  const object = defineArtifact("object", {
    $defs: { "café?/100%": record },
    $ref: "#%2F%24defs%2Fcaf%c3%a9%3F%7E1100%25",
  });
  const workflow = compileWorkflow({ inputs: { object }, outputs: { object }, steps: [] });
  const inputs = { object: { label: "Owenflow" } };
  assert.deepEqual((await runWorkflow(workflow, { inputs })).outputs, inputs);
  await assert.rejects(runWorkflow(workflow, { inputs: { object: { label: "Owenflow", extra: true } } }),
    (error) => error instanceof WorkflowRunError && error.phase === "input");
});

test("rejects unevaluated location keywords even through schema applicators", () => {
  for (const schema of [
    { $defs: { A: { properties: { a: true } } }, $ref: "#/$defs/A", allOf: [{ unevaluatedProperties: false }] },
    { $defs: { unused: { unevaluatedItems: true } }, type: "array", items: true },
  ] as const) {
    const object = defineArtifact("object", schema);
    assert.throws(() => compileWorkflow({ inputs: { object }, outputs: {}, steps: [] }), /artifact object has an invalid schema/);
  }
});

test("validates all requested values before invoking steps and rejects undeclared output ports", async () => {
  const workflow = compileWorkflow(definition);
  for (const inputs of [{ initial: "2" }, { initial: Infinity }, {}, { initial: 2, unknown: "unexpected" }]) {
    await assert.rejects(runWorkflow(workflow, { inputs }), (error) =>
      error instanceof WorkflowRunError && error.phase === "input" &&
      error.trace.every((event) => event.status === "skipped"));
  }
  for (const result of [{ result: "value" }, { result: 2, other: true }, {}]) {
    const bad = { ...increment, run: () => result };
    const failing = compileWorkflow({ ...definition, steps: [bad, double] });
    await assert.rejects(runWorkflow(failing, { inputs: { initial: 3 } }), (error) => {
      assert.ok(error instanceof WorkflowRunError);
      assert.equal(error.phase, "step");
      assert.deepEqual(error.trace.map(({ stepId, status }) => ({ stepId, status })), [
        { stepId: "increment", status: "started" },
        { stepId: "increment", status: "failed" },
        { stepId: "double", status: "skipped" },
      ]);
      return true;
    });
  }
});

test("publishes neither output when the second output fails validation", async () => {
  const nonnegative = defineArtifact<number>("nonnegative", { type: "number", minimum: 0 });
  const split = defineStep({
    ...increment,
    outputs: { ...increment.outputs, extra: nonnegative },
    run: ({ inputs }) => ({ result: inputs.value + 1, extra: inputs.value }),
  });
  let dependentCalls = 0;
  const downstream = defineStep({
    ...double,
    run: ({ inputs }) => {
      dependentCalls++;
      return { result: inputs.value * 2 };
    },
  });
  const workflow = compileWorkflow({ ...definition, steps: [split, downstream] });

  const valid = await runWorkflow(workflow, { inputs: { initial: 3 } });
  assert.deepEqual(valid.outputs, { result: 8 });
  assert.deepEqual(valid.trace[1]?.outputs.map(({ port }) => port), ["result", "extra"]);
  assert.equal(dependentCalls, 1);

  await assert.rejects(runWorkflow(workflow, { inputs: { initial: -1 } }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, "step");
    assert.deepEqual(error.trace.map(({ status }) => status), ["started", "failed", "skipped"]);
    assert.deepEqual(error.trace[1]?.outputs, []);
    assert.equal(error.trace[2]?.inputs[0]?.available, false);
    return true;
  });
  assert.equal(dependentCalls, 1);
});

test("takes immutable snapshots without invoking data accessors", async () => {
  const source = { rows: [{ count: 1 }] };
  const schema = { type: "object", properties: { rows: { type: "array" } } };
  const data = defineArtifact<typeof source>("data", schema);
  const processed = defineArtifact<typeof source>("processed", schema);
  const stepOutput = { rows: [{ count: 3 }] };
  let calls = 0;
  const step = defineStep({
    id: "snapshot",
    inputs: { data },
    outputs: { processed },
    run: ({ inputs }) => {
      calls++;
      assert.ok(Object.isFrozen(inputs.data.rows[0]));
      assert.equal(inputs.data.rows[0]!.count, 1);
      return { processed: stepOutput };
    },
  });
  const workflow = compileWorkflow({ inputs: { data }, outputs: { processed }, steps: [step] });
  schema.type = "string";
  const result = runWorkflow(workflow, { inputs: { data: source } });
  source.rows[0]!.count = 2;
  const { outputs } = await result;
  stepOutput.rows[0]!.count = 4;
  assert.ok(Object.isFrozen(outputs.processed.rows[0]));
  assert.equal(outputs.processed.rows[0]!.count, 3);
  const getter = { get rows() { throw new Error("getter was called"); } };
  await assert.rejects(runWorkflow(workflow, { inputs: { data: getter } }), (error) =>
    error instanceof WorkflowRunError && error.cause instanceof Error &&
    /data properties/.test(error.cause.message));
  const cycle = { rows: [] as unknown[] };
  cycle.rows.push(cycle);
  await assert.rejects(runWorkflow(workflow, { inputs: { data: cycle } }), (error) =>
    error instanceof WorkflowRunError && error.cause instanceof Error &&
    /cycle/.test(error.cause.message));
  assert.equal(calls, 1);
});

test("starts a dependent step when it is ready while an unrelated step remains pending", async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const other = defineStep({ id: "other", inputs: {}, outputs: {}, run: () => blocked.then(() => ({})) });
  const ready = defineStep({
    ...double,
    run: async ({ inputs }) => {
      release();
      return { result: inputs.value * 2 };
    },
  });
  const workflow = compileWorkflow({ ...definition, steps: [other, ready, increment] });
  const { trace } = await runWorkflow(workflow, { inputs: { initial: 5 } });
  assert.ok(trace.findIndex(({ stepId, status }) => stepId === "double" && status === "started") <
    trace.findIndex(({ stepId, status }) => stepId === "other" && status === "succeeded"));
});

test("cancels running steps and never invokes unready steps", async () => {
  const controller = new AbortController();
  let handlerReason: unknown;
  const blocked = defineStep({
    ...increment,
    run: async ({ signal }) => {
      controller.abort("request ended");
      handlerReason = signal.reason;
      return new Promise<never>(() => {});
    },
  });
  const workflow = compileWorkflow({ ...definition, steps: [blocked, double] });
  await assert.rejects(runWorkflow(workflow, { inputs: { initial: 6 }, signal: controller.signal }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, "aborted");
    assert.equal(error.cause, "request ended");
    assert.deepEqual(error.trace.map(({ stepId, status }) => ({ stepId, status })), [
      { stepId: "increment", status: "started" },
      { stepId: "increment", status: "cancelled" },
      { stepId: "double", status: "skipped" },
    ]);
    assert.ok(error.trace.every(({ runId }) => runId === error.runId));
    const cancelled = error.trace[1]!;
    assert.ok(cancelled.durationMs !== null && cancelled.durationMs >= 0);
    assert.deepEqual(cancelled.outputs, []);
    assert.ok(!JSON.stringify(error.trace).includes("request ended"));
    return true;
  });
  assert.ok(handlerReason instanceof DOMException);
  assert.equal(handlerReason.name, "AbortError");
  assert.ok(!handlerReason.message.includes("request ended"));
});

test("trace omits payloads and exception text while preserving failed and skipped timing", async () => {
  const secretInput = "private-person@example.test";
  const secretFailure = "private diagnostic token";
  const text = defineArtifact<string>("text", { type: "string" });
  const failed = defineStep({
    ...increment,
    inputs: { text },
    run: () => { throw new Error(secretFailure); },
  });
  const workflow = compileWorkflow({
    ...definition,
    inputs: { text },
    steps: [failed, double],
  });
  const observed: TraceEvent[] = [];
  await assert.rejects(runWorkflow(workflow, {
    inputs: { text: secretInput },
    onTrace(event) { observed.push(event); },
  }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    const [started, stopped, skipped] = error.trace;
    assert.ok(error.trace.every(({ runId }) => runId === error.runId));
    assert.equal(stopped!.status, "failed");
    assert.ok(stopped!.durationMs !== null && stopped!.durationMs >= 0);
    assert.ok(started!.elapsedMs <= stopped!.elapsedMs && stopped!.elapsedMs <= skipped!.elapsedMs);
    assert.equal(skipped!.durationMs, null);
    assert.equal(skipped!.waitMs, skipped!.elapsedMs);
    assert.equal(skipped!.inputs[0]!.available, false);
    assert.deepEqual(skipped!.inputs[0]!.source, { kind: "step", stepId: "increment" });
    assert.deepEqual(stopped!.outputs, []);
    assert.deepEqual(skipped!.outputs, []);
    const serialized = JSON.stringify(error.trace);
    assert.ok(!serialized.includes(secretInput) && !serialized.includes(secretFailure));
    assert.equal(observed.length, error.trace.length);
    observed.forEach((event, index) => assert.strictEqual(event, error.trace[index]));
    return true;
  });
});

test("keeps input validation details in the error cause", async () => {
  const amount = defineArtifact<number>("amount", { type: "number", minimum: 5 });
  const workflow = compileWorkflow({ inputs: { amount }, outputs: { amount }, steps: [] });
  const cases = [
    { inputs: { amount: 1.234 }, privateDetail: "1.234" },
    { inputs: { amount: 5, privateField: true }, privateDetail: "privateField" },
  ];
  for (const { inputs, privateDetail } of cases) {
    await assert.rejects(runWorkflow(workflow, { inputs }), (error) => {
      assert.ok(error instanceof WorkflowRunError);
      assert.equal(error.phase, "input");
      assert.equal(error.message, "invalid workflow inputs");
      assert.ok(!JSON.stringify(error).includes(privateDetail));
      assert.ok(error.cause instanceof Error && error.cause.message.includes(privateDetail));
      return true;
    });
  }
});

test("delivers the final trace events live and keeps observers local to their invocation", { timeout: 2000 }, async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let firstStarted!: () => void;
  const started = new Promise<void>((resolve) => { firstStarted = resolve; });
  const waitForRelease = defineStep({
    ...increment,
    run: async ({ inputs }) => {
      if (inputs.value === 2) await held;
      return { result: inputs.value + 1 };
    },
  });
  const workflow = compileWorkflow({ ...definition, steps: [waitForRelease, double] });
  const firstEvents: TraceEvent[] = [];
  const secondEvents: TraceEvent[] = [];
  const firstRun = runWorkflow(workflow, {
    inputs: { initial: 2 },
    onTrace(event) {
      firstEvents.push(event);
      firstStarted();
    },
  });
  const secondRun = runWorkflow(workflow, {
    inputs: { initial: 9 },
    onTrace(event) { secondEvents.push(event); },
  });

  const second = await secondRun;
  await started;
  assert.deepEqual(firstEvents.map(({ status }) => status), ["started"]);
  assert.equal(second.outputs.result, 20);
  release();
  const first = await firstRun;
  assert.equal(first.outputs.result, 6);
  assert.notEqual(first.runId, second.runId);
  for (const [run, observed] of [[first, firstEvents], [second, secondEvents]] as const) {
    assert.equal(observed.length, run.trace.length);
    observed.forEach((event, index) => {
      assert.strictEqual(event, run.trace[index]);
      assert.equal(event.runId, run.runId);
      assert.ok(Object.isFrozen(event) && Object.isFrozen(event.inputs) && Object.isFrozen(event.outputs));
    });
  }
});

test("does not await or propagate observer failures", { timeout: 2000 }, async () => {
  const workflow = compileWorkflow(definition);
  const seen: string[] = [];
  const result = await runWorkflow(workflow, {
    inputs: { initial: 5 },
    onTrace({ stepId, status }) {
      seen.push(`${stepId}:${status}`);
      if (stepId === "double") return new Promise<void>(() => {});
      if (status === "started") throw new Error("observer threw");
      return Promise.reject(new Error("observer rejected"));
    },
  });
  assert.equal(result.outputs.result, 12);
  assert.deepEqual(seen, ["increment:started", "increment:succeeded", "double:started", "double:succeeded"]);
});

test("observer cancellation during start prevents handler entry", async () => {
  const cancel = new AbortController();
  const seen: TraceEvent[] = [];
  let calls = 0;
  const unused = defineStep({ ...increment, run: () => { calls++; return { result: 2 }; } });
  const workflow = compileWorkflow({ ...definition, steps: [unused, double] });
  await assert.rejects(runWorkflow(workflow, {
    inputs: { initial: 1 },
    signal: cancel.signal,
    onTrace(event) {
      seen.push(event);
      if (event.status === "started") cancel.abort("private cancellation reason");
    },
  }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, "aborted");
    assert.deepEqual(seen.map(({ status }) => status), ["started", "cancelled", "skipped"]);
    assert.equal(seen.length, error.trace.length);
    seen.forEach((event, index) => assert.strictEqual(event, error.trace[index]));
    assert.ok(!JSON.stringify(seen).includes("private cancellation reason"));
    return true;
  });
  assert.equal(calls, 0);
});

test("live observation preserves a step failure when its notification cancels the request", async () => {
  const cancel = new AbortController();
  const seen: TraceEvent[] = [];
  let siblingReason: unknown;
  const sibling = defineStep({
    id: "sibling",
    inputs: {},
    outputs: {},
    run: ({ signal }) => new Promise<Record<string, never>>((resolve) => {
      signal.addEventListener("abort", () => {
        siblingReason = signal.reason;
        resolve({});
      }, { once: true });
    }),
  });
  const failed = defineStep({ ...increment, run: () => { throw new Error("private handler error"); } });
  const workflow = compileWorkflow({ ...definition, steps: [sibling, failed, double] });
  await assert.rejects(runWorkflow(workflow, {
    inputs: { initial: 2 },
    signal: cancel.signal,
    onTrace(event) {
      seen.push(event);
      if (event.status === "failed") cancel.abort("private cancellation reason");
    },
  }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, "step");
    assert.ok(error.cause instanceof Error && error.cause.message === "private handler error");
    assert.deepEqual(seen.map(({ status }) => status), ["started", "started", "failed", "cancelled", "skipped"]);
    assert.equal(seen.length, error.trace.length);
    seen.forEach((event, index) => assert.strictEqual(event, error.trace[index]));
    assert.ok(!JSON.stringify(seen).includes("private"));
    return true;
  });
  assert.ok(siblingReason instanceof DOMException);
  assert.equal(siblingReason.name, "AbortError");
  assert.ok(!siblingReason.message.includes("private"));
});

test("delivers only skipped events on input refusal, even if the observer aborts", async () => {
  const cancel = new AbortController();
  const seen: TraceEvent[] = [];
  await assert.rejects(runWorkflow(compileWorkflow(definition), {
    inputs: { initial: 1, privateFieldName: "private input" },
    signal: cancel.signal,
    onTrace(event) {
      seen.push(event);
      cancel.abort("private cancellation reason");
    },
  }), (error) => {
    assert.ok(error instanceof WorkflowRunError);
    assert.equal(error.phase, "input");
    assert.deepEqual(seen.map(({ status }) => status), ["skipped", "skipped"]);
    assert.equal(seen.length, error.trace.length);
    seen.forEach((event, index) => assert.strictEqual(event, error.trace[index]));
    assert.ok(!JSON.stringify(seen).includes("private"));
    return true;
  });
});
