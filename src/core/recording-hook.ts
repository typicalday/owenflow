import type { InvocationRecorder } from "../recording/types.ts";
import type { TraceArtifact, TraceEvent } from "./trace.ts";

export type WorkflowRecordingResult = "succeeded" | "input" | "step" | "aborted";

export interface RecordingHook {
  start(workflow: object, runId: string): void;
  commit(artifacts: readonly TraceArtifact[], values: ReadonlyMap<string, unknown>): void;
  step(trace: TraceEvent): void;
  end(result: WorkflowRecordingResult): void;
}

export const recordingHooks = new WeakMap<InvocationRecorder, RecordingHook>();
