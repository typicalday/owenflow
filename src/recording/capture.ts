import type { JsonValue } from "../core/artifact.ts";
import { snapshotJson } from "../core/json.ts";
import { capturedJsonSize } from "./byte-budget.ts";
import type { ArtifactCapture, ArtifactCaptureRule, InvocationRecord, RecordingPolicy } from "./model.ts";

export const DEFAULT_CAPTURE_BYTES = 64 * 1024;
export const MAX_CAPTURE_BYTES = 1024 * 1024;

function readPolicy(policy: RecordingPolicy, graph: InvocationRecord["graph"]) {
  const copy = snapshotJson(policy, "recording policy") as RecordingPolicy;
  const rules = new Map<string, ArtifactCaptureRule>();
  if (copy && copy.mode === "metadata" && Object.keys(copy).length === 1) {
    return { mode: copy.mode, maxBytes: 0, rules };
  }
  if (!copy || (copy.mode !== "selected" && copy.mode !== "local-debug") ||
      Object.keys(copy).some((key) => !["mode", "artifacts", "maxBytes"].includes(key)) ||
      !Array.isArray(copy.artifacts) || copy.artifacts.length === 0) {
    throw new TypeError("value capture requires a valid mode and explicit artifact rules");
  }
  const maxBytes = copy.maxBytes === undefined ? DEFAULT_CAPTURE_BYTES : copy.maxBytes;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > MAX_CAPTURE_BYTES) {
    throw new TypeError("recording maxBytes is outside the supported range");
  }
  for (const candidate of copy.artifacts as readonly ArtifactCaptureRule[]) {
    if (!candidate || typeof candidate !== "object" ||
        Object.keys(candidate).some((key) => key !== "name" && key !== "fields") ||
        !graph.artifacts.includes(candidate.name) || rules.has(candidate.name)) {
      throw new TypeError("recording artifact rules must name distinct workflow artifacts");
    }
    if (candidate.fields !== undefined &&
        (!Array.isArray(candidate.fields) || candidate.fields.length === 0 ||
         candidate.fields.some((field: unknown) => typeof field !== "string" || field.length === 0) ||
         new Set(candidate.fields).size !== candidate.fields.length)) {
      throw new TypeError("recording field rules must specify distinct nonempty keys");
    }
    rules.set(candidate.name, candidate);
  }
  return { mode: copy.mode, maxBytes, rules };
}

export function createCapture(policy: RecordingPolicy, graph: InvocationRecord["graph"]) {
  const { mode, maxBytes, rules } = readPolicy(policy, graph);
  let bytes = 0;

  function capture(name: string, value: JsonValue): ArtifactCapture {
    const rule = rules.get(name);
    if (!rule) return Object.freeze({ status: "omitted" });
    let selected = value;
    let projected: readonly string[] | undefined;
    if (rule.fields !== undefined) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return Object.freeze({ status: "omitted" });
      }
      const fields = value as Readonly<Record<string, JsonValue>>;
      projected = Object.freeze(rule.fields.filter((key) => Object.hasOwn(fields, key)));
      selected = Object.freeze(Object.fromEntries(projected.map((key) => [key, fields[key]!])));
    }
    const size = capturedJsonSize(selected, maxBytes - bytes);
    if (size === null) return Object.freeze({ status: "limit" });
    bytes += size;
    return Object.freeze(projected === undefined
      ? { status: "captured", value: selected }
      : { status: "captured", value: selected, fields: projected });
  }

  return { policy: Object.freeze({ mode, maxBytes }), capture };
}
