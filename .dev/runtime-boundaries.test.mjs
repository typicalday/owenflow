import assert from 'node:assert/strict';
import test from 'node:test';
import { runtimeBoundaryFindings } from './runtime-boundaries.mjs';

test('the sink can consume the immutable record contract and the core can use the type-only recording handle', () => {
  assert.deepEqual(runtimeBoundaryFindings('src/adapters/r2/index.ts',
    'import type { RecordingSink } from "../../recording/model.ts";'), []);
  assert.deepEqual(runtimeBoundaryFindings('src/core/workflow.ts',
    'import type { InvocationRecorder } from "../recording/model.ts";'), []);
});

test('storage dependencies, loaders and delivery cannot leak across the portable boundaries', () => {
  for (const [file, source] of [
    ['src/core/workflow.ts', 'export * from "../recording/index.ts";'],
    ['src/recording/index.ts', 'import { readFile } from "node:fs";'],
    ['src/recording/index.ts', 'import("node:fs");'],
    ['src/recording/capture.ts', 'fetch("/recordings");'],
    ['src/adapters/r2/index.ts', 'import { createCapture } from "../../recording/capture.ts";'],
    ['adapters/filesystem/store.mjs', 'import "../cloud/queue.mjs";'],
    ['hosts/create-order/http.mjs', 'import "../../examples/create-order/workflows/order/steps/decide-order/run.ts";'],
    ['hosts/create-order/capture.mjs', 'import { fileRecordingSink } from "@typicalday/owenflow/adapters/filesystem";'],
    ['tools/inspector/record.mjs', 'import "../../adapters/filesystem/store.mjs";'],
    ['tools/inspector/ui.mjs', 'element.innerHTML = artifact.value;'],
  ]) assert.ok(runtimeBoundaryFindings(file, source).length, `${file}: ${source}`);
});
