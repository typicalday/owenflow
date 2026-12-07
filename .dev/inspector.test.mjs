import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from "node:fs/promises"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { compileWorkflow, defineArtifact, defineStep, runWorkflow } from "@typicalday/owenflow"
import { createInvocationRecorder } from "@typicalday/owenflow/recording"
import { fileRecordingSink, listRecordings, loadRecording, saveRecording } from "@typicalday/owenflow-inspect/filesystem"
import { startInspector } from "../packages/inspect/ui/server.mjs"

const requestArtifact = defineArtifact("order.request", { type: "object" })
const receiptArtifact = defineArtifact("order.receipt", { type: "object" })
const issueReceipt = defineStep({
  id: "issue-receipt",
  inputs: { request: requestArtifact },
  outputs: { receipt: receiptArtifact },
  run: ({ inputs }) => ({ receipt: inputs.request }),
})
const workflow = compileWorkflow({
  inputs: { request: requestArtifact },
  outputs: { receipt: receiptArtifact },
  steps: [issueReceipt],
})
const invocation = { workflow, entrypoint: "POST /orders", workflowRevision: "demo" }

async function temp(t) {
  const directory = await mkdtemp(join(tmpdir(), "owenflow-inspector-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

function record(workflowName, startedAt = "2026-11-01T00:00:00.000Z") {
  const recorder = createInvocationRecorder({ ...invocation, workflowName })
  return {
    ...recorder.finish({ status: "failed", phase: "decode", transport: { kind: "http", status: 400 } }),
    startedAt,
  }
}

test("local filesystem sink atomically writes private immutable invocation files", async (t) => {
  const directory = join(await temp(t), "recordings")
  assert.deepEqual(await listRecordings(directory), [])
  const first = record("Original")
  const competing = { ...first, workflowName: "Concurrent writer" }
  const writes = await Promise.allSettled([
    fileRecordingSink(directory).write(first),
    saveRecording(directory, competing),
  ])
  assert.equal(writes.filter((result) => result.status === "fulfilled").length, 1)
  assert.equal(writes.find((result) => result.status === "rejected").reason.code, "EEXIST")
  const saved = await loadRecording(directory, first.invocationId)
  assert.deepEqual(saved, writes[0].status === "fulfilled" ? first : competing)
  assert.equal((await stat(directory)).mode & 0o777, 0o700)
  assert.equal((await stat(join(directory, first.invocationId + ".json"))).mode & 0o777, 0o600)
  assert.deepEqual(await readdir(directory), [first.invocationId + ".json"])
  await assert.rejects(loadRecording(directory, "../anything"), /UUID/)
  await assert.rejects(saveRecording("", first), /explicit/)
})

test("listing ignores unrelated, public, linked and corrupt files and omits payloads", async (t) => {
  const directory = await temp(t)
  const older = record("Older")
  const newer = record("Newer", "2026-11-02T00:00:00.000Z")
  await saveRecording(directory, older)
  await saveRecording(directory, newer)
  const mismatchedId = randomUUID()
  const corruptId = randomUUID()
  const linkedId = randomUUID()
  const publicId = randomUUID()
  await writeFile(join(directory, mismatchedId + ".json"), JSON.stringify(older), { mode: 0o600 })
  await writeFile(join(directory, corruptId + ".json"), "{", { mode: 0o600 })
  await symlink(join(directory, older.invocationId + ".json"), join(directory, linkedId + ".json"))
  await writeFile(join(directory, publicId + ".json"), JSON.stringify({ ...older, invocationId: publicId }))
  await chmod(join(directory, publicId + ".json"), 0o644)
  await mkdir(join(directory, randomUUID() + ".json"))
  assert.equal(await loadRecording(directory, linkedId), null)
  assert.equal(await loadRecording(directory, publicId), null)
  assert.equal(await loadRecording(directory, randomUUID()), null)
  await assert.rejects(loadRecording(directory, mismatchedId), /does not match/)
  const summaries = await listRecordings(directory)
  assert.deepEqual(summaries.map((entry) => entry.invocationId), [newer.invocationId, older.invocationId])
  assert.deepEqual(summaries[1], {
    invocationId: older.invocationId,
    runId: null,
    startedAt: older.startedAt,
    workflowName: older.workflowName,
    workflowRevision: older.workflowRevision,
    entrypoint: older.entrypoint,
    status: "failed",
  })
})

function raw(url, path, options) {
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, url), options, (response) => {
      let body = ""
      response.setEncoding("utf8")
      response.on("data", (chunk) => { body += chunk })
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body }))
      response.on("error", reject)
    })
    req.on("error", reject)
    req.end()
  })
}

test("viewer binds loopback and serves a fixed read-only same-origin surface", async (t) => {
  const directory = await temp(t)
  const marker = "<strong>Captured plain text</strong>"
  const unapproved = "omitted private fixture"
  const recorder = createInvocationRecorder({
    ...invocation,
    workflowName: "Example",
    policy: { mode: "selected", artifacts: [{ name: receiptArtifact.name, fields: ["marker"] }] },
  })
  await runWorkflow(workflow, { inputs: { request: { marker, unapproved } }, recording: recorder })
  const saved = recorder.finish({
    status: "succeeded",
    outputs: [{ port: "receipt", transport: "body" }],
    transport: { kind: "http", status: 201 },
  })
  await saveRecording(directory, saved)
  const { server, url } = await startInspector({ directory })
  t.after(() => new Promise((resolve) => server.close(resolve)))
  assert.equal(server.address().address, "127.0.0.1")
  const recordingPath = "/api/recordings/" + saved.invocationId
  const index = await raw(url, "/")
  assert.equal(index.status, 200)
  assert.equal(index.body.includes(marker), false)
  assert.match(index.headers["content-security-policy"], /default-src 'none'/)
  assert.equal(index.headers["cache-control"], "no-store")
  for (const asset of ["/style.css", "/app.mjs", "/graph.mjs", "/record.mjs", "/ui.mjs"]) {
    assert.equal((await raw(url, asset)).status, 200)
  }
  const json = await raw(url, recordingPath)
  assert.equal(json.status, 200)
  assert.match(json.headers["content-type"], /^application\/json/)
  assert.equal(json.headers["x-content-type-options"], "nosniff")
  assert.equal(json.headers["access-control-allow-origin"], undefined)
  const decoded = JSON.parse(json.body)
  const artifact = decoded.events.flatMap((event) => event.artifacts ?? [])
    .find(({ artifactId }) => artifactId === decoded.outcome.outputs[0].artifactId)
  assert.equal(artifact.artifactName, receiptArtifact.name)
  assert.deepEqual(artifact.capture.value, { marker })
  assert.equal(json.body.includes(unapproved), false)
  assert.equal((await raw(url, recordingPath, { method: "HEAD" })).body, "")
  assert.equal((await raw(url, recordingPath, { method: "POST" })).status, 405)
  assert.equal((await raw(url, recordingPath, { headers: { Host: "attacker.test" } })).status, 403)
  assert.equal((await raw(url, recordingPath, { headers: { Origin: "https://attacker.test" } })).status, 403)
  assert.equal((await raw(url, recordingPath, { headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403)
  assert.equal((await raw(url, "/api/recordings/" + randomUUID())).status, 404)
  assert.equal((await raw(url, "/api/recordings/%2e%2e%2fstore.mjs")).status, 404)
  assert.equal((await raw(url, "/server.mjs")).status, 404)
  const corruptId = randomUUID()
  await writeFile(join(directory, corruptId + ".json"), "{", { mode: 0o600 })
  const corrupt = await raw(url, "/api/recordings/" + corruptId)
  assert.equal(corrupt.status, 500)
  assert.equal(corrupt.body.includes(directory), false)
})
