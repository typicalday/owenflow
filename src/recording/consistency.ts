import { capturedJsonSize } from "./byte-budget.ts";
import type {
  ArtifactCapture, InvocationRecord, RecordedArtifact, RecordedBinding, RecordedOccurrence, RecordedStepTrace,
} from "./types.ts";

function sameNames(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && actual.every((name, index) => name === expected[index]);
}

function distinctBindings(bindings: readonly RecordedBinding[]): boolean {
  return new Set(bindings.map(({ port }) => port)).size === bindings.length &&
    new Set(bindings.map(({ artifact }) => artifact)).size === bindings.length;
}

function indexGraph(graph: InvocationRecord["graph"]) {
  const producers = new Map<string, string | null>();
  const steps = new Map(graph.steps.map((step) => [step.id, step]));
  if (steps.size !== graph.steps.length || !distinctBindings(graph.inputBindings) || !distinctBindings(graph.outputBindings)) return;
  for (const { artifact } of graph.inputBindings) producers.set(artifact, null);

  for (const step of graph.steps) {
    if (!distinctBindings(step.inputBindings) || !distinctBindings(step.outputBindings) ||
        !sameNames(step.inputs, step.inputBindings.map(({ artifact }) => artifact)) ||
        !sameNames(step.outputs, step.outputBindings.map(({ artifact }) => artifact)) ||
        !step.inputs.every((name) => producers.has(name))) return;
    for (const name of step.outputs) {
      if (producers.has(name)) return;
      producers.set(name, step.id);
    }
  }

  if (producers.size !== graph.artifacts.length || !graph.artifacts.every((name) => producers.has(name)) ||
      !graph.outputBindings.every(({ artifact }) => producers.has(artifact))) return;
  return { producers, steps };
}

function captureSize(capture: ArtifactCapture, remaining: number): number | null {
  if (capture.status !== "captured") return 0;
  const size = capturedJsonSize(capture.value, remaining);
  if (size === null || capture.fields === undefined) return size;
  const value = capture.value;
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== capture.fields.length || !capture.fields.every((field) => Object.hasOwn(value, field))) {
    return null;
  }
  return size;
}

/** Checks the relationships between already schema-validated record fields. */
export function isConsistentRecording(record: InvocationRecord): boolean {
  const { runId, invocationId, events, graph, outcome } = record;
  const index = indexGraph(graph);
  if (!index || invocationId === runId) return false;
  const { producers, steps } = index;
  if (events[0]?.kind !== "invocation-started" || events.at(-1)?.kind !== "invocation-finished" ||
      events.some((event, index) => event.seq !== index + 1 || event.elapsedMs < (events[index - 1]?.elapsedMs ?? 0))) {
    return false;
  }

  if (runId === null) {
    return events.length === 2 && (outcome.status === "cancelled" ||
      (outcome.status === "failed" && (outcome.phase === "decode" || outcome.phase === "runtime")));
  }
  const start = events[1];
  if (start?.kind !== "run-started" || start.runId !== runId) return false;

  const occurrenceIds = new Map<string, string>();
  const usedIds = new Set<string>();
  const commits = new Set<string>();
  const states = new Map<string, RecordedStepTrace>();
  let previousTraceTime = 0;
  let remaining = record.policy.maxBytes;
  let pending: readonly RecordedArtifact[] = [];

  function occurrenceMatches(occurrence: RecordedOccurrence, binding: RecordedBinding): boolean {
    const producer = producers.get(binding.artifact);
    const sourceMatches = producer === null ? occurrence.source.kind === "seeded"
      : occurrence.source.kind === "step" && occurrence.source.stepId === producer;
    if (occurrence.artifactName !== binding.artifact || occurrence.port !== binding.port || !sourceMatches) return false;

    // A skipped step may refer to an occurrence that was never committed.
    const knownId = occurrenceIds.get(binding.artifact);
    if (knownId !== undefined) return knownId === occurrence.artifactId;
    if (usedIds.has(occurrence.artifactId)) return false;
    occurrenceIds.set(binding.artifact, occurrence.artifactId);
    usedIds.add(occurrence.artifactId);
    return true;
  }

  function portsMatch(artifacts: readonly RecordedOccurrence[], bindings: readonly RecordedBinding[]): boolean {
    return artifacts.length === bindings.length && artifacts.every((artifact, i) => occurrenceMatches(artifact, bindings[i]!));
  }

  function commit(artifacts: readonly RecordedArtifact[], bindings: readonly RecordedBinding[]): boolean {
    if (!portsMatch(artifacts, bindings)) return false;
    for (const artifact of artifacts) {
      if (commits.has(artifact.artifactName)) return false;
      const size = captureSize(artifact.capture, remaining);
      if (size === null) return false;
      remaining -= size;
      commits.add(artifact.artifactName);
    }
    return true;
  }

  for (let position = 2; position < events.length - 1; position++) {
    const event = events[position]!;
    if (event.kind === "artifacts-committed") {
      const source = event.artifacts[0]!.source;
      if (pending.length > 0) return false;
      if (source.kind === "seeded") {
        if (position !== 2 || !commit(event.artifacts, graph.inputBindings)) return false;
      } else {
        const step = steps.get(source.stepId);
        if (!step || states.get(step.id)?.status !== "started" || !commit(event.artifacts, step.outputBindings)) return false;
        pending = event.artifacts;
      }
      continue;
    }

    if (event.kind !== "step") return false;
    const trace = event.trace;
    const step = steps.get(trace.stepId);
    if (!step || trace.runId !== runId || trace.elapsedMs < previousTraceTime ||
        !portsMatch(trace.inputs, step.inputBindings) ||
        trace.inputs.some((input) => input.available !== commits.has(input.artifactName))) return false;
    previousTraceTime = trace.elapsedMs;
    const previous = states.get(trace.stepId);
    if (trace.status === "started" || trace.status === "skipped") {
      if (previous !== undefined || trace.waitMs !== trace.elapsedMs || trace.durationMs !== null) return false;
      if (trace.status === "started" && trace.inputs.some((input) => !input.available)) return false;
    } else if (previous?.status !== "started" || trace.waitMs !== previous.waitMs ||
        trace.durationMs !== trace.elapsedMs - previous.elapsedMs) return false;

    if (trace.status === "succeeded") {
      if (!portsMatch(trace.outputs, step.outputBindings) ||
          pending.length !== trace.outputs.length ||
          pending.some((artifact, index) => artifact.artifactId !== trace.outputs[index]?.artifactId)) return false;
      pending = [];
    } else if (trace.outputs.length > 0 || pending.length > 0) return false;
    states.set(trace.stepId, trace);
  }

  const statuses = [...states.values()].map((state) => state.status);
  const failures = statuses.filter((status) => status === "failed").length;
  if (states.size !== steps.size || pending.length > 0 || statuses.includes("started") || failures > 1) return false;

  const seeded = graph.inputBindings.every(({ artifact }) => commits.has(artifact));
  const workflowSucceeded = seeded && statuses.every((status) => status === "succeeded");
  if (outcome.status === "succeeded") {
    const outputs = new Map(graph.outputBindings.map(({ port, artifact }) => [port, occurrenceIds.get(artifact)]));
    return workflowSucceeded && outcome.outputs.every((binding) => outputs.get(binding.port) === binding.artifactId);
  }
  if (outcome.status === "cancelled") return failures === 0;
  switch (outcome.phase) {
    case "runtime": return true;
    case "decode": return false;
    case "input": return commits.size === 0 && statuses.every((status) => status === "skipped");
    case "step": return seeded && failures === 1;
    case "encode": return workflowSucceeded;
  }
}
