import { Validator } from "@cfworker/json-schema";
import type { Schema } from "@cfworker/json-schema";
import { snapshotJson } from "../core/json.ts";
import { isConsistentRecording } from "./consistency.ts";
import invocationRecordSchema from "./invocation-record.schema.json" with { type: "json" };
import type { InvocationRecord } from "./types.ts";

export type {
  ArtifactCapture, InvocationEvent, InvocationRecord, RecordedArtifact, RecordedBinding, RecordedGraph,
  RecordedJsonValue, RecordedOccurrence, RecordedOutcome, RecordedStepTrace, RecordedTraceInput,
} from "./types.ts";

const validator = new Validator(structuredClone(invocationRecordSchema) as Schema, "2020-12");

/** Validates parsed persisted JSON and returns an immutable invocation record. */
export function decodeInvocationRecord(value: unknown): InvocationRecord {
  try {
    const record = snapshotJson(value, "invocation record");
    if (validator.validate(record).valid && isConsistentRecording(record as InvocationRecord)) {
      return record as InvocationRecord;
    }
  } catch {
    // Persisted input may be invalid JSON data even before schema validation.
  }
  throw new TypeError("invalid Owenflow invocation record");
}
