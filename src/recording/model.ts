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
    readonly value: RecordedJsonValue;
    /** Present for field projection, listing the exact top-level keys retained. */
    readonly fields?: readonly string[];
  };

export type RecordedJsonValue = null | boolean | number | string | readonly RecordedJsonValue[] | {
  readonly [key: string]: RecordedJsonValue;
};

export interface RecordedBinding {
  readonly port: string;
  readonly artifact: string;
}

export interface RecordedGraph {
  readonly artifacts: readonly string[];
  readonly inputBindings: readonly RecordedBinding[];
  readonly outputBindings: readonly RecordedBinding[];
  readonly steps: readonly {
    readonly id: string;
    readonly inputs: readonly string[];
    readonly outputs: readonly string[];
    readonly inputBindings: readonly RecordedBinding[];
    readonly outputBindings: readonly RecordedBinding[];
  }[];
}

export interface RecordedOccurrence {
  /** Opaque identifier shared by references to this artifact occurrence in the record. */
  readonly artifactId: string;
  readonly artifactName: string;
  readonly version: 1;
  readonly source: { readonly kind: "seeded" } | { readonly kind: "step"; readonly stepId: string };
  readonly port: string;
}

export interface RecordedTraceInput extends RecordedOccurrence {
  readonly available: boolean;
}

export interface RecordedStepTrace {
  readonly runId: string;
  readonly stepId: string;
  readonly status: "started" | "succeeded" | "failed" | "skipped" | "cancelled";
  readonly elapsedMs: number;
  readonly waitMs: number;
  readonly durationMs: number | null;
  readonly inputs: readonly RecordedTraceInput[];
  readonly outputs: readonly RecordedOccurrence[];
}

export interface RecordedArtifact extends RecordedOccurrence {
  readonly capture: ArtifactCapture;
}

export type InvocationEvent = {
  readonly seq: number;
  readonly elapsedMs: number;
} & (
  | { readonly kind: "invocation-started" }
  | { readonly kind: "invocation-finished" }
  | { readonly kind: "run-started"; readonly runId: string }
  | { readonly kind: "step"; readonly trace: RecordedStepTrace }
  | { readonly kind: "artifacts-committed"; readonly artifacts: readonly RecordedArtifact[] }
);

export interface InvocationRecord {
  readonly schemaVersion: 1;
  readonly invocationId: string;
  readonly startedAt: string;
  readonly entrypoint: string;
  readonly workflowName: string;
  readonly workflowRevision: string;
  readonly graph: RecordedGraph;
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
