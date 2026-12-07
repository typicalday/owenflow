import assert from 'node:assert/strict';
import test from 'node:test';
import { runtimeBoundaryFindings } from './runtime-boundaries.mjs';

test('the sink can consume the immutable record contract and the core can use the type-only recording handle', () => {
  assert.deepEqual(runtimeBoundaryFindings('src/adapters/r2/index.ts',
    'import type { RecordingSink } from "../../recording/model.ts";'), []);
  assert.deepEqual(runtimeBoundaryFindings('packages/inspect/filesystem/store.mjs',
    'import { decodeInvocationRecord } from "@typicalday/owenflow/recording/format";'), []);
  assert.deepEqual(runtimeBoundaryFindings('packages/inspect/ui/server.mjs',
    'import { loadRecording } from "../filesystem/store.mjs";'), []);
  assert.deepEqual(runtimeBoundaryFindings('src/core/workflow.ts',
    'import type { InvocationRecorder } from "../recording/model.ts";'), []);
});

test('the v1 format shares wire types and JSON helpers without taking dependencies on the producer', () => {
  for (const [file, source] of [
    ['src/recording/model.ts', 'export interface RecordedOccurrence { readonly artifactId: string }'],
    ['src/recording/consistency.ts', 'import type { RecordedStepTrace } from "./model.ts";'],
    ['src/recording/consistency.ts', 'import { capturedJsonSize } from "./byte-budget.ts";'],
    ['src/recording/format.ts', 'export type { InvocationRecord } from "./model.ts";'],
    ['src/recording/format.ts', 'import { snapshotJson } from "../core/json.ts";'],
    ['src/recording/index.ts', 'import type { TraceEvent } from "../core/trace.ts";'],
  ]) assert.deepEqual(runtimeBoundaryFindings(file, source), [], `${file}: ${source}`);
  for (const [file, source] of [
    ['src/recording/model.ts', 'import type { TraceEvent } from "../core/trace.ts";'],
    ['src/recording/model.ts', 'type Graph = import("../core/workflow.ts").WorkflowDescription;'],
    ['src/recording/consistency.ts', 'import { runWorkflow } from "../core/workflow.ts";'],
    ['src/recording/consistency.ts', 'import type { WorkflowBinding } from "../core/workflow.ts";'],
    ['src/recording/consistency.ts', 'import { createCapture } from "./capture.ts";'],
    ['src/recording/format.ts', 'export { createInvocationRecorder } from "./index.ts";'],
    ['src/recording/byte-budget.ts', 'import type { JsonValue } from "../core/artifact.ts";'],
  ]) assert.ok(runtimeBoundaryFindings(file, source).length, `${file}: ${source}`);
});

test('storage dependencies, loaders and delivery cannot leak across the portable boundaries', () => {
  for (const [file, source] of [
    ['src/core/workflow.ts', 'export * from "../recording/index.ts";'],
    ['src/recording/index.ts', 'import { readFile } from "node:fs";'],
    ['src/recording/index.ts', 'import("node:fs");'],
    ['src/recording/index.ts', 'import { fileRecordingSink } from "@typicalday/owenflow-inspect/filesystem";'],
    ['src/recording/capture.ts', 'fetch("/recordings");'],
    ['src/adapters/r2/index.ts', 'import { createCapture } from "../../recording/capture.ts";'],
    ['packages/inspect/filesystem/store.mjs', 'import "../cloud/queue.mjs";'],
    ['hosts/create-order/http.ts', 'import "../../examples/create-order/workflows/order/steps/decide-order/run.ts";'],
    ['hosts/create-order/capture.mjs', 'import { fileRecordingSink } from "@typicalday/owenflow-inspect/filesystem";'],
    ['packages/inspect/ui/record.mjs', 'import "../filesystem/store.mjs";'],
    ['packages/inspect/ui/ui.mjs', 'element.innerHTML = artifact.value;'],
  ]) assert.ok(runtimeBoundaryFindings(file, source).length, `${file}: ${source}`);
});

test('the typed HTTP and CLI hosts use portable recording contracts through the invocation boundary', () => {
  for (const file of ['hosts/create-order/http.ts', 'hosts/create-order/cli.ts']) {
    assert.deepEqual(runtimeBoundaryFindings(file,
      'import type { InvocationOutcome } from "@typicalday/owenflow/recording";'), []);
    assert.deepEqual(runtimeBoundaryFindings(file,
      'import { startInvocation } from "./invocation.ts";'), []);
    assert.ok(runtimeBoundaryFindings(file,
      'import { createInvocationRecorder } from "@typicalday/owenflow/recording";').length);
    assert.ok(runtimeBoundaryFindings(file,
      'import { fileRecordingSink } from "@typicalday/owenflow-inspect/filesystem";').length);
  }
  assert.ok(runtimeBoundaryFindings('hosts/create-order/http.ts',
    'import { fileURLToPath } from "node:url";').length);
});
