import type { Validator } from "@cfworker/json-schema";
import type { InvocationRecorder } from "../recording/model.ts";
import type { ArtifactMap, ArtifactValues, DeepReadonly, JsonSchema } from "./artifact.ts";
import type { DeclarationKind } from "./declaration.ts";
import { dataEntries, snapshotJson } from "./json.ts";
import { recordingHooks } from "./recording-hook.ts";
import { compileSchema, validateArtifact } from "./schema.ts";
import type { ArtifactSource, TraceArtifact, TraceEvent } from "./trace.ts";

// The runner erases per-step generics after compilation. Step declarations keep their
// concrete input and output types, and all erased values cross a validated boundary.
type ErasedStep = {
  readonly id: string;
  readonly inputs: ArtifactMap;
  readonly outputs: ArtifactMap;
  readonly run: (context: never) => unknown;
};

interface Ports {
  readonly [port: string]: CompiledArtifact;
}

interface CompiledArtifact {
  readonly name: string;
  readonly validator: Validator;
  readonly schema: JsonSchema;
}

interface CompiledStep {
  readonly id: string;
  readonly inputs: Ports;
  readonly outputs: Ports;
  readonly run: ErasedStep["run"];
  readonly dependencies: readonly string[];
}

interface Graph {
  readonly inputs: Ports;
  readonly outputs: Ports;
  readonly steps: readonly CompiledStep[];
  readonly producers: ReadonlyMap<string, string | null>;
  readonly contracts: WorkflowDescription["contracts"];
}

declare const workflowTypes: unique symbol;

export interface CompiledWorkflow<Inputs extends ArtifactMap, Outputs extends ArtifactMap> {
  readonly [workflowTypes]: { readonly inputs: Inputs; readonly outputs: Outputs };
}

const graphs = new WeakMap<object, Graph>();

function definitionFields(
  definition: unknown,
  expected: readonly string[],
  context: string,
  declaration?: DeclarationKind,
): Map<string, unknown> {
  const fields = new Map(dataEntries(definition, context, declaration));
  if (fields.size !== expected.length || expected.some((key) => !fields.has(key))) {
    throw new TypeError(`${context} must declare ${expected.join(", ")}`);
  }
  return fields;
}

function identifier(value: unknown, context: string): string {
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(value)) {
    throw new TypeError(`${context} must be a nonempty identifier beginning with a letter`);
  }
  return value;
}

export function compileWorkflow<const Inputs extends ArtifactMap, const Outputs extends ArtifactMap>(
  definition: {
    readonly inputs: Inputs;
    readonly outputs: Outputs;
    readonly steps: readonly ErasedStep[];
  },
): CompiledWorkflow<Inputs, Outputs> {
  const fields = definitionFields(definition, ["inputs", "outputs", "steps"], "workflow");
  const artifacts = new Map<string, { declaration: unknown; artifact: CompiledArtifact }>();
  function compilePorts(ports: unknown, context: string): Ports {
    const names = new Set<string>();
    return Object.freeze(Object.fromEntries(dataEntries(ports, context).map(([key, declaration]) => {
      const port = identifier(key, `${context} port`);
      const fields = definitionFields(declaration, ["name", "schema"], `${context}.${port}`, "artifact");
      const name = identifier(fields.get("name"), `${context}.${port} artifact name`);
      if (names.has(name)) throw new Error(`${context} lists artifact ${name} more than once`);
      names.add(name);
      const existing = artifacts.get(name);
      if (existing) {
        if (existing.declaration !== declaration) throw new Error(`duplicate artifact declaration ${name}`);
        return [port, existing.artifact];
      }
      const schema = snapshotJson(fields.get("schema"), `artifact ${name} schema`) as JsonSchema;
      const artifact = { name, schema, validator: compileSchema(schema, `artifact ${name}`) };
      artifacts.set(name, { declaration, artifact });
      return [port, artifact];
    })));
  }

  const rawSteps = fields.get("steps");
  if (!Array.isArray(rawSteps)) throw new TypeError("workflow steps must be an array");
  const inputs = compilePorts(fields.get("inputs"), "workflow inputs");
  const outputs = compilePorts(fields.get("outputs"), "workflow outputs");
  const steps = new Map<string, Omit<CompiledStep, "dependencies">>();
  const producers = new Map<string, string | null>();
  Object.values(inputs).forEach(({ name }) => producers.set(name, null));

  for (const rawStep of rawSteps) {
    const step = definitionFields(rawStep, ["id", "inputs", "outputs", "run"], "workflow step", "step");
    const id = identifier(step.get("id"), "step ID");
    if (steps.has(id)) throw new Error(`duplicate step ID ${id}`);
    const run = step.get("run");
    if (typeof run !== "function") throw new TypeError(`step ${id} must declare a run function`);
    const inputs = compilePorts(step.get("inputs"), `step ${id} inputs`);
    const outputs = compilePorts(step.get("outputs"), `step ${id} outputs`);
    for (const { name } of Object.values(outputs)) {
      if (producers.has(name)) throw new Error(`duplicate producer for artifact ${name}`);
      producers.set(name, id);
    }
    steps.set(id, { id, inputs, outputs, run: run as ErasedStep["run"] });
  }

  function producer(name: string, context: string): string | null {
    const step = producers.get(name);
    if (step === undefined) throw new Error(`${context} has no producer for artifact ${name}`);
    return step;
  }

  for (const { name } of Object.values(outputs)) producer(name, "workflow outputs");
  const ordered: CompiledStep[] = [];
  const visiting = new Set<string>();
  const complete = new Set<string>();
  function visit(id: string): void {
    if (complete.has(id)) return;
    if (visiting.has(id)) throw new Error(`cyclic step dependencies: ${[...visiting, id].join(" -> ")}`);
    visiting.add(id);
    const step = steps.get(id)!;
    const dependencies = [...new Set(Object.values(step.inputs)
      .map(({ name }) => producer(name, `step ${id}`))
      .filter((source) => source !== null))];
    dependencies.forEach(visit);
    visiting.delete(id);
    complete.add(id);
    ordered.push({ ...step, dependencies });
  }
  steps.forEach((_, id) => visit(id));

  const workflow = Object.freeze({}) as CompiledWorkflow<Inputs, Outputs>;
  const contracts = Object.freeze([...artifacts].map(([name, { artifact }]) =>
    Object.freeze({ artifact: name, schema: artifact.schema }),
  ));
  graphs.set(workflow, { inputs, outputs, steps: ordered, producers, contracts });
  return workflow;
}

export interface WorkflowBinding {
  readonly port: string;
  readonly artifact: string;
}

export interface WorkflowDescription {
  readonly artifacts: readonly string[];
  readonly contracts: readonly { readonly artifact: string; readonly schema: JsonSchema }[];
  readonly inputBindings: readonly WorkflowBinding[];
  readonly outputBindings: readonly WorkflowBinding[];
  readonly steps: readonly {
    readonly id: string;
    readonly inputs: readonly string[];
    readonly outputs: readonly string[];
    readonly inputBindings: readonly WorkflowBinding[];
    readonly outputBindings: readonly WorkflowBinding[];
  }[];
}

function getGraph(workflow: object): Graph {
  const graph = graphs.get(workflow);
  if (!graph) throw new TypeError("expected a compiled workflow");
  return graph;
}

export function describeWorkflow<Inputs extends ArtifactMap, Outputs extends ArtifactMap>(
  workflow: CompiledWorkflow<Inputs, Outputs>,
): WorkflowDescription {
  const graph = getGraph(workflow);
  function bindings(ports: Ports): readonly WorkflowBinding[] {
    return Object.freeze(Object.entries(ports).map(([port, { name }]) => Object.freeze({ port, artifact: name })));
  }
  return Object.freeze({
    artifacts: Object.freeze([...graph.producers.keys()]),
    contracts: graph.contracts,
    inputBindings: bindings(graph.inputs),
    outputBindings: bindings(graph.outputs),
    steps: Object.freeze(graph.steps.map(({ id, inputs, outputs }) => Object.freeze({
      id,
      inputs: Object.freeze(Object.values(inputs).map(({ name }) => name)),
      outputs: Object.freeze(Object.values(outputs).map(({ name }) => name)),
      inputBindings: bindings(inputs),
      outputBindings: bindings(outputs),
    }))),
  });
}

export class WorkflowRunError extends Error {
  readonly phase: "input" | "step" | "aborted";
  readonly runId: string;
  readonly trace: readonly TraceEvent[];

  constructor(
    phase: WorkflowRunError["phase"],
    message: string,
    runId: string,
    trace: readonly TraceEvent[],
    cause: unknown,
  ) {
    super(message, { cause });
    this.name = "WorkflowRunError";
    this.phase = phase;
    this.runId = runId;
    this.trace = trace;
  }
}

function validatedPorts(ports: Ports, data: unknown, context: string): [string, unknown][] {
  const values = new Map(dataEntries(data, context));
  for (const key of values.keys()) {
    if (!Object.hasOwn(ports, key)) throw new TypeError(`${context} contains unknown port ${key}`);
  }
  return Object.entries(ports).map(([key, artifact]) => {
    if (!values.has(key)) throw new TypeError(`${context} is missing port ${key}`);
    return [artifact.name, validateArtifact(artifact.validator, values.get(key), `${context}.${key}`)];
  });
}

export async function runWorkflow<Inputs extends ArtifactMap, Outputs extends ArtifactMap>(
  workflow: CompiledWorkflow<Inputs, Outputs>,
  request: {
    readonly inputs: unknown;
    readonly signal?: AbortSignal;
    /** Attach a recorder created for this compiled workflow and invocation. */
    readonly recording?: InvocationRecorder;
    /** Receive each frozen trace event as it is recorded. Observer failures do not stop the run. */
    readonly onTrace?: (event: TraceEvent) => void | PromiseLike<void>;
  },
): Promise<{
  readonly runId: string;
  readonly outputs: DeepReadonly<ArtifactValues<Outputs>>;
  readonly trace: readonly TraceEvent[];
}> {
  const startedAt = performance.now();
  const graph = getGraph(workflow);
  const runId = crypto.randomUUID();
  const recording = request.recording === undefined ? undefined : recordingHooks.get(request.recording);
  if (request.recording !== undefined && recording === undefined) {
    throw new TypeError("expected an invocation recorder");
  }
  recording?.start(workflow, runId);
  const controller = new AbortController();
  const trace: TraceEvent[] = [];
  const states = new Map<string, TraceEvent>();
  const artifacts = new Map<string, unknown>();
  const onTrace = request.onTrace;

  function describeArtifact(port: string, artifactName: string): TraceArtifact {
    const producer = graph.producers.get(artifactName);
    const source: ArtifactSource = producer === null ? { kind: "seeded" } : { kind: "step", stepId: producer! };
    return {
      artifactId: `${runId}/${artifactName}/1`,
      artifactName,
      version: 1,
      source: Object.freeze(source),
      port,
    };
  }

  function record(step: CompiledStep, status: TraceEvent["status"]): boolean {
    const elapsedMs = Math.max(trace.at(-1)?.elapsedMs ?? 0, performance.now() - startedAt);
    const previous = states.get(step.id);
    const event: TraceEvent = Object.freeze({
      runId,
      stepId: step.id,
      status,
      elapsedMs,
      waitMs: previous?.waitMs ?? elapsedMs,
      durationMs: previous ? elapsedMs - previous.elapsedMs : null,
      inputs: Object.freeze(Object.entries(step.inputs).map(([port, { name }]) => Object.freeze({
        ...describeArtifact(port, name),
        available: artifacts.has(name),
      }))),
      outputs: Object.freeze(status === "succeeded"
        ? Object.entries(step.outputs).map(([port, { name }]) => Object.freeze(describeArtifact(port, name)))
        : []),
    });
    states.set(step.id, event);
    trace.push(event);
    if (recording !== undefined) {
      if (status === "succeeded") recording.commit(event.outputs, artifacts);
      recording.step(event);
    }
    if (onTrace === undefined) return true;
    try {
      const completion = onTrace(event);
      if (completion !== undefined) void Promise.resolve(completion).catch(ignoreObserverRejection);
    } catch {
      // Trace observers are separate from workflow execution.
    }
    return !controller.signal.aborted;
  }

  function traceSnapshot(): readonly TraceEvent[] {
    return Object.freeze([...trace]);
  }

  function failure(phase: WorkflowRunError["phase"], message: string, cause: unknown): WorkflowRunError {
    for (const step of graph.steps) {
      const status = states.get(step.id)?.status;
      if (status === "started") record(step, "cancelled");
      if (status === undefined) record(step, "skipped");
    }
    recording?.end(phase);
    return new WorkflowRunError(phase, message, runId, traceSnapshot(), cause);
  }

  if (request.signal?.aborted) {
    throw failure("aborted", "workflow aborted", request.signal.reason);
  }

  try {
    for (const [name, value] of validatedPorts(graph.inputs, request.inputs, "workflow inputs")) {
      artifacts.set(name, value);
    }
  } catch (cause) {
    throw failure("input", "invalid workflow inputs", cause);
  }

  if (recording !== undefined) {
    recording.commit(Object.entries(graph.inputs).map(([port, { name }]) => describeArtifact(port, name)), artifacts);
  }

  function readPorts(ports: Ports): Readonly<Record<string, unknown>> {
    return Object.freeze(Object.fromEntries(
      Object.entries(ports).map(([key, { name }]) => [key, artifacts.get(name)]),
    ));
  }

  let rejectRun: (error: WorkflowRunError) => void;
  const stopped = new Promise<never>((_, reject) => { rejectRun = reject; });
  let stopping = false;
  function stop(phase: "step" | "aborted", message: string, cause: unknown, failedStep?: CompiledStep): void {
    if (stopping) return;
    // A trace observer can abort while terminal events are being recorded.
    stopping = true;
    if (failedStep !== undefined) record(failedStep, "failed");
    const error = failure(phase, message, cause);
    controller.abort();
    rejectRun(error);
  }
  const onAbort = (): void => stop("aborted", "workflow aborted", request.signal?.reason);
  request.signal?.addEventListener("abort", onAbort, { once: true });
  if (request.signal?.aborted) onAbort();

  const pending = new Map<string, Promise<void>>();
  for (const step of graph.steps) {
    const completed = Promise.all(step.dependencies.map((id) => pending.get(id)!)).then(async () => {
      if (controller.signal.aborted || !record(step, "started")) return;
      try {
        const run = step.run as (context: {
          readonly inputs: Readonly<Record<string, unknown>>;
          readonly signal: AbortSignal;
        }) => unknown;
        const result = await run(Object.freeze({ inputs: readPorts(step.inputs), signal: controller.signal }));
        if (controller.signal.aborted) return;
        const values = validatedPorts(step.outputs, result, `step ${step.id} outputs`);
        if (controller.signal.aborted) return;
        for (const [name, value] of values) artifacts.set(name, value);
        record(step, "succeeded");
      } catch (cause) {
        if (controller.signal.aborted) return;
        stop("step", `step ${step.id} failed`, cause, step);
      }
    });
    pending.set(step.id, completed);
  }

  try {
    await Promise.race([stopped, Promise.all(pending.values())]);
    recording?.end("succeeded");
    return Object.freeze({
      runId,
      outputs: readPorts(graph.outputs) as DeepReadonly<ArtifactValues<Outputs>>,
      trace: traceSnapshot(),
    });
  } finally {
    request.signal?.removeEventListener("abort", onAbort);
  }
}

function ignoreObserverRejection(): void {}
