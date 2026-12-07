import assert from 'node:assert/strict';
import test from 'node:test';
import { repositoryLayoutFindings, runtimeBoundaryFindings } from './runtime-boundaries.mjs';

test('example and adapter source must have a repository owner', () => {
  assert.deepEqual(repositoryLayoutFindings(['examples/create-order/hosts/http.ts', 'src/adapters/r2/index.ts',
    'packages/inspect/filesystem/store.mjs', 'guides/example.md', 'tsconfig.json']), []);
  for (const path of ['hosts/create-order/http.ts', 'adapters/filesystem/store.mjs']) {
    assert.ok(repositoryLayoutFindings([path])[0].startsWith(path));
  }
});

test('the sink can consume the immutable record contract and the core can use the type-only recording handle', () => {
  assert.deepEqual(runtimeBoundaryFindings('src/adapters/r2/index.ts',
    'import type { RecordingSink } from "../../recording/types.ts";'), []);
  assert.deepEqual(runtimeBoundaryFindings('packages/inspect/filesystem/store.mjs',
    'import { decodeInvocationRecord } from "@typicalday/owenflow/recording/format";'), []);
  assert.deepEqual(runtimeBoundaryFindings('packages/inspect/server.mjs',
    'import { loadRecording } from "./filesystem/store.mjs";'), []);
  assert.deepEqual(runtimeBoundaryFindings('packages/inspect/cli.mjs',
    'import { serve } from "./server.mjs";'), []);
  assert.deepEqual(runtimeBoundaryFindings('src/core/workflow.ts',
    'import type { InvocationRecorder } from "../recording/types.ts";'), []);
});

test('the v1 format shares wire types and JSON helpers without taking dependencies on the producer', () => {
  for (const [file, source] of [
    ['src/recording/types.ts', 'export interface RecordedOccurrence { readonly artifactId: string }'],
    ['src/recording/types.ts', 'export type ArtifactId = string;'],
    ['src/recording/consistency.ts', 'import type { RecordedStepTrace } from "./types.ts";'],
    ['src/recording/consistency.ts', 'import { capturedJsonSize } from "./byte-budget.ts";'],
    ['src/recording/format.ts', 'export type { InvocationRecord } from "./types.ts";'],
    ['src/recording/format.ts', 'import { snapshotJson } from "../core/json.ts";'],
    ['src/recording/recorder.ts', 'import type { TraceEvent } from "../core/trace.ts";'],
  ]) assert.deepEqual(runtimeBoundaryFindings(file, source), [], `${file}: ${source}`);
  for (const [file, source] of [
    ['src/recording/types.ts', 'import type { TraceEvent } from "../core/trace.ts";'],
    ['src/recording/types.ts', 'type Graph = import("../core/workflow.ts").WorkflowDescription;'],
    ['src/recording/types.ts', 'export const formatVersion = 1;'],
    ['src/recording/types.ts', 'export function isVersionOne(version: number) { return version === 1; }'],
    ['src/recording/consistency.ts', 'import { runWorkflow } from "../core/workflow.ts";'],
    ['src/recording/consistency.ts', 'import type { WorkflowBinding } from "../core/workflow.ts";'],
    ['src/recording/consistency.ts', 'import { createCapture } from "./capture.ts";'],
    ['src/recording/format.ts', 'export { createInvocationRecorder } from "./recorder.ts";'],
    ['src/recording/byte-budget.ts', 'import type { JsonValue } from "../core/artifact.ts";'],
  ]) assert.ok(runtimeBoundaryFindings(file, source).length, `${file}: ${source}`);
});
test('storage dependencies, loaders and delivery cannot leak across the portable boundaries', () => {
  for (const [file, source] of [
    ['src/core/workflow.ts', 'export * from "../recording/recorder.ts";'],
    ['src/recording/recorder.ts', 'import { readFile } from "node:fs";'],
    ['src/recording/recorder.ts', 'import("node:fs");'],
    ['src/recording/recorder.ts', 'import { fileRecordingSink } from "@typicalday/owenflow-inspect/filesystem";'],
    ['src/recording/capture.ts', 'fetch("/recordings");'],
    ['src/adapters/r2/index.ts', 'import { createCapture } from "../../recording/capture.ts";'],
    ['packages/inspect/filesystem/store.mjs', 'import "../cloud/queue.mjs";'],
    ['packages/inspect/ui/record.mjs', 'import "../filesystem/store.mjs";'],
    ['packages/inspect/ui/dom.mjs', 'import "../server.mjs";'],
    ['packages/inspect/ui/dom.mjs', 'element.innerHTML = artifact.value;'],
  ]) assert.ok(runtimeBoundaryFindings(file, source).length, `${file}: ${source}`);
});
