import type { InvocationRecord, RecordingSink } from "@typicalday/owenflow/recording"

export interface RecordingSummary {
  readonly invocationId: string
  readonly runId: string | null
  readonly startedAt: string
  readonly workflowName: string
  readonly workflowRevision: string
  readonly entrypoint: string
  readonly status: InvocationRecord["outcome"]["status"]
}

export function isRecordingId(value: unknown): value is string
export function saveRecording(directory: string, recording: InvocationRecord): Promise<string>
export function loadRecording(directory: string, invocationId: string): Promise<InvocationRecord | null>
export function listRecordings(directory: string): Promise<RecordingSummary[]>
export function fileRecordingSink(directory: string): RecordingSink
