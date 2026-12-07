import assert from "node:assert/strict";
import { test } from "node:test";
import { r2RecordingSink } from "../src/adapters/r2/index.ts";
import { compileWorkflow, defineArtifact } from "../src/core/index.ts";
import { createInvocationRecorder } from "../src/recording/recorder.ts";

const input = defineArtifact<string>("Input", { type: "string" });
const workflow = compileWorkflow({ inputs: { input }, steps: [], outputs: { input } });

function decodeFailure() {
  return createInvocationRecorder({
    workflow, entrypoint: "POST /example", workflowName: "example", workflowRevision: "1",
  }).finish({ status: "failed", phase: "decode", transport: { kind: "http", status: 400 } });
}

test("R2 writes a finalized invocation once and preserves the original on duplicate", async () => {
  const entries = new Map<string, string>();
  let attempts = 0;
  const sink = r2RecordingSink({
    async put(key, value, options) {
      attempts += 1;
      assert(options.onlyIf instanceof Headers);
      assert.deepEqual(Array.from(options.onlyIf.entries()), [["if-none-match", "*"]]);
      assert.deepEqual(options.httpMetadata, { contentType: "application/json", cacheControl: "private, no-store" });
      if (entries.has(key)) return null;
      entries.set(key, value);
      return {};
    },
  });

  const record = decodeFailure();
  const key = `runs/${record.invocationId}.json`;
  await sink.write(record);
  assert.equal(entries.get(key), JSON.stringify(record));
  await assert.rejects(sink.write({ ...record, workflowRevision: "another-revision" }), /already exists/);
  assert.deepEqual([...entries], [[key, JSON.stringify(record)]]);
  assert.equal(attempts, 2);
});

test("R2 rejects malformed keys before attempting any write and reports binding failures", async () => {
  const unavailable = new Error("Bucket unavailable");
  let attempts = 0;
  const sink = r2RecordingSink({
    async put() {
      attempts += 1;
      throw unavailable;
    },
  });
  const record = decodeFailure();
  await assert.rejects(sink.write({ ...record, invocationId: "../invalid" }), TypeError);
  assert.equal(attempts, 0);
  await assert.rejects(sink.write(record), (error: unknown) => error === unavailable);
  assert.equal(attempts, 1);
});
