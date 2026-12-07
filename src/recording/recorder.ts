import type { ArtifactMap, JsonValue } from "../core/artifact.ts";
import { recordingHooks } from "../core/recording-hook.ts";
import type { WorkflowRecordingResult } from "../core/recording-hook.ts";
import type { TraceArtifact, TraceEvent } from "../core/trace.ts";
import { describeWorkflow } from "../core/workflow.ts";
import type { CompiledWorkflow, WorkflowBinding, WorkflowDescription } from "../core/workflow.ts";
import { createCapture } from "./capture.ts";
import type {
  InvocationEvent, InvocationOutcome, InvocationRecord, InvocationRecorder, RecordedBinding, RecordedGraph,
  RecordedOccurrence, RecordedOutcome, RecordedStepTrace, RecordingPolicy, TransportResult,
} from "./types.ts";

export { DEFAULT_CAPTURE_BYTES, MAX_CAPTURE_BYTES } from "./capture.ts";
export type * from "./types.ts";

function identifier(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9/][A-Za-z0-9._:/ {}-]{0,159}$/.test(value)) {
    throw new TypeError(`recording ${field} must be a static label`);
  }
  return value;
}

function transportResult(result: TransportResult | undefined): { readonly transport?: TransportResult } {
  if (result === undefined) return {};
  if (result?.kind === "http" && Number.isSafeInteger(result.status) && result.status >= 100 && result.status <= 599) {
    return { transport: Object.freeze({ kind: "http", status: result.status }) };
  }
  if (result?.kind === "cli" && Number.isSafeInteger(result.exitCode) && result.exitCode >= 0 && result.exitCode <= 255) {
    return { transport: Object.freeze({ kind: "cli", exitCode: result.exitCode }) };
  }
  throw new TypeError("recording transport result must include a valid HTTP status or CLI exit code");
}

type EventData = InvocationEvent extends infer Event
  ? Event extends InvocationEvent ? Omit<Event, "seq" | "elapsedMs"> : never
  : never;

function projectBindings(bindings: readonly WorkflowBinding[]): readonly RecordedBinding[] {
  return Object.freeze(bindings.map(({ port, artifact }) => Object.freeze({ port, artifact })));
}

function projectGraph(description: WorkflowDescription): RecordedGraph {
  return Object.freeze({
    artifacts: Object.freeze([...description.artifacts]),
    inputBindings: projectBindings(description.inputBindings),
    outputBindings: projectBindings(description.outputBindings),
    steps: Object.freeze(description.steps.map((step) => Object.freeze({
      id: step.id,
      inputs: Object.freeze([...step.inputs]),
      outputs: Object.freeze([...step.outputs]),
      inputBindings: projectBindings(step.inputBindings),
      outputBindings: projectBindings(step.outputBindings),
    }))),
  });
}

function projectOccurrence(artifact: TraceArtifact): RecordedOccurrence {
  return Object.freeze({
    artifactId: artifact.artifactId,
    artifactName: artifact.artifactName,
    version: artifact.version,
    source: artifact.source.kind === "seeded"
      ? Object.freeze({ kind: "seeded" })
      : Object.freeze({ kind: "step", stepId: artifact.source.stepId }),
    port: artifact.port,
  });
}

function projectTrace(trace: TraceEvent): RecordedStepTrace {
  return Object.freeze({
    runId: trace.runId,
    stepId: trace.stepId,
    status: trace.status,
    elapsedMs: trace.elapsedMs,
    waitMs: trace.waitMs,
    durationMs: trace.durationMs,
    inputs: Object.freeze(trace.inputs.map((input) => Object.freeze({
      ...projectOccurrence(input), available: input.available,
    }))),
    outputs: Object.freeze(trace.outputs.map(projectOccurrence)),
  });
}

export function createInvocationRecorder<Inputs extends ArtifactMap, Outputs extends ArtifactMap>(options: {
  readonly workflow: CompiledWorkflow<Inputs, Outputs>;
  readonly entrypoint: string;
  readonly workflowName: string;
  readonly workflowRevision: string;
  readonly policy?: RecordingPolicy;
}): InvocationRecorder {
  const workflow = options.workflow;
  const graph = projectGraph(describeWorkflow(workflow));
  const entrypoint = identifier(options.entrypoint, "entrypoint");
  const workflowName = identifier(options.workflowName, "workflow name");
  const workflowRevision = identifier(options.workflowRevision, "workflow revision");
  const { policy, capture } = createCapture(options.policy === undefined ? { mode: "metadata" } : options.policy, graph);
  const invocationId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const startTime = performance.now();
  const events: InvocationEvent[] = [];
  const committed = new Map<string, string>();
  let record: InvocationRecord | undefined;
  let runId: string | null = null;
  let running = false;
  let runResult: WorkflowRecordingResult | undefined;

  function append(event: EventData): void {
    const elapsedMs = Math.max(events.at(-1)?.elapsedMs ?? 0, performance.now() - startTime);
    events.push(Object.freeze({ ...event, seq: events.length + 1, elapsedMs }));
  }

  function finalizeOutcome(result: InvocationOutcome): RecordedOutcome {
    const transport = transportResult(result.transport);
    if (result.status === "succeeded") {
      if (runResult !== "succeeded") throw new TypeError("a successful invocation requires a successful run");
      const outputs = result.outputs.map(({ port, transport }) => {
        const binding = graph.outputBindings.find((output) => output.port === port);
        const artifactId = binding && committed.get(binding.artifact);
        if (artifactId === undefined) throw new TypeError("recording output must bind a committed workflow output");
        return Object.freeze({ port, transport: identifier(transport, "output destination"), artifactId });
      });
      return Object.freeze({ status: result.status, outputs: Object.freeze(outputs), ...transport });
    }
    if (result.status === "failed") {
      const failedPhases = { input: "input", step: "step", encode: "succeeded", decode: undefined } as const;
      if (result.phase === "runtime" || (Object.hasOwn(failedPhases, result.phase) && runResult === failedPhases[result.phase])) {
        return Object.freeze({ status: result.status, phase: result.phase, ...transport });
      }
    }
    if (result.status === "cancelled" && result.phase === "aborted" &&
        (runResult === undefined || runResult === "aborted")) {
      return Object.freeze({ status: result.status, phase: result.phase, ...transport });
    }
    throw new TypeError("recording outcome requires a supported status and phase");
  }

  append({ kind: "invocation-started" });
  const recorder: InvocationRecorder = Object.freeze({
    invocationId,
    finish(outcome: InvocationOutcome) {
      if (record !== undefined) return record;
      if (running) throw new TypeError("cannot finish an invocation while its workflow is running");
      const safeOutcome = finalizeOutcome(outcome);
      append({ kind: "invocation-finished" });
      record = Object.freeze({
        schemaVersion: 1, invocationId, startedAt, entrypoint, workflowName, workflowRevision, graph, policy,
        runId, events: Object.freeze(events), outcome: safeOutcome,
      });
      return record;
    },
  });
  recordingHooks.set(recorder, {
    start(expected, id) {
      if (workflow !== expected || runId !== null || record !== undefined) {
        throw new TypeError("recording must be unused and created for this compiled workflow");
      }
      runId = id;
      running = true;
      append({ kind: "run-started", runId: id });
    },
    commit(artifacts, values) {
      if (artifacts.length === 0) return;
      const batch = artifacts.map((artifact) => {
        committed.set(artifact.artifactName, artifact.artifactId);
        return Object.freeze({
          ...projectOccurrence(artifact),
          capture: capture(artifact.artifactName, values.get(artifact.artifactName) as JsonValue),
        });
      });
      append({ kind: "artifacts-committed", artifacts: Object.freeze(batch) });
    },
    step(trace) {
      append({ kind: "step", trace: projectTrace(trace) });
    },
    end(result) {
      running = false;
      runResult = result;
    },
  });
  return recorder;
}
