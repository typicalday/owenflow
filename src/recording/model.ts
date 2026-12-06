import type { JsonValue } from "../core/artifact.ts";
import type { TraceArtifact, TraceEvent } from "../core/trace.ts";
import type { WorkflowDescription } from "../core/workflow.ts";

export interface ArtifactCaptureRule {
  readonly name: string;
  /** Exact top-level keys to keep. Omitting fields approves the entire artifact value. */
  readonly fields?: readonly string[];
}

export type RecordingPolicy =
  | { readonly mode: "metadata" }
  | {
    readonly mode: "selected" | "local-debug";
    readonly artifacts: readonly ArtifactCaptureRule[];
    /** Cumulative UTF-8 JSON bytes of captured values. Capture also limits value nesting. */
    readonly maxBytes?: number;
  };

export type TransportResult =
  | { readonly kind: "http"; readonly status: number }
  | { readonly kind: "cli"; readonly exitCode: number };

export interface OutputDestination {
  readonly port: string;
  /** Static destination label, such as body or stdout. */
  readonly transport: string;
}

export type InvocationOutcome =
  | { readonly status: "succeeded"; readonly transport?: TransportResult; readonly outputs: readonly OutputDestination[] }
  | { readonly status: "failed"; readonly transport?: TransportResult; readonly phase: "decode" | "input" | "step" | "encode" | "runtime" }
  | { readonly status: "cancelled"; readonly transport?: TransportResult; readonly phase: "aborted" };

export type RecordedOutcome =
  | (Omit<Extract<InvocationOutcome, { status: "succeeded" }>, "outputs"> & {
    readonly outputs: readonly (OutputDestination & { readonly artifactId: string })[];
  })
  | Exclude<InvocationOutcome, { status: "succeeded" }>;

export type ArtifactCapture =
  | { readonly status: "omitted" | "limit" }
  | {
    readonly status: "captured";
    readonly value: JsonValue;
    /** Present for field projection, listing the exact top-level keys retained. */
    readonly fields?: readonly string[];
  };

export type RecordedArtifact = TraceArtifact & { readonly capture: ArtifactCapture };

export type InvocationEvent = {
  readonly seq: number;
  readonly elapsedMs: number;
} & (
  | { readonly kind: "invocation-started" }
  | { readonly kind: "invocation-finished" }
  | { readonly kind: "run-started"; readonly runId: string }
  | { readonly kind: "step"; readonly trace: TraceEvent }
  | { readonly kind: "artifacts-committed"; readonly artifacts: readonly RecordedArtifact[] }
);

export interface InvocationRecord {
  readonly schemaVersion: 1;
  readonly invocationId: string;
  readonly startedAt: string;
  readonly entrypoint: string;
  readonly workflowName: string;
  readonly workflowRevision: string;
  readonly graph: Omit<WorkflowDescription, "contracts">;
  readonly policy: { readonly mode: RecordingPolicy["mode"]; readonly maxBytes: number };
  readonly runId: string | null;
  readonly events: readonly InvocationEvent[];
  readonly outcome: RecordedOutcome;
}

export interface RecordingSink {
  write(record: InvocationRecord): Promise<void>;
}

export interface InvocationRecorder {
  readonly invocationId: string;
  /** Finalizes the invocation after decoding, running, or encoding. Repeated calls return the same record. */
  finish(outcome: InvocationOutcome): InvocationRecord;
}
