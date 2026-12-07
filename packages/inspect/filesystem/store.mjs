import { constants } from "node:fs"
import { link, lstat, mkdir, open, readdir, unlink } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { join, resolve } from "node:path"
import { decodeInvocationRecord } from "@typicalday/owenflow/recording/format"

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/

export function isRecordingId(value) {
  return typeof value === "string" && uuid.test(value)
}

async function recordingDirectory(directory, create) {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new TypeError("An explicit recordings directory is required.")
  }
  const path = resolve(directory)
  if (create) await mkdir(path, { recursive: true, mode: 0o700 })
  try {
    const stats = await lstat(path)
    if (!stats.isDirectory() || (stats.mode & 0o077)) {
      throw new Error("Expected a recordings directory without group or public access.")
    }
  } catch (error) {
    if (error.code !== "ENOENT" || create) throw error
    return null
  }
  return path
}

// An invocation may contain substantial metadata in addition to captured values.
const maxFileBytes = 32 * 1024 * 1024

export async function saveRecording(directory, recording) {
  const decoded = decodeInvocationRecord(recording)
  const id = decoded.invocationId
  if (!isRecordingId(id)) throw new TypeError("Expected an invocation UUID.")
  const contents = JSON.stringify(decoded) + "\n"
  if (Buffer.byteLength(contents) > maxFileBytes) throw new Error("Invocation recording exceeds the 32 MiB filesystem limit.")
  const path = await recordingDirectory(directory, true)
  const target = join(path, id + ".json")
  const staging = join(path, "." + randomUUID() + ".tmp")
  const file = await open(staging, "wx", 0o600)
  try {
    try {
      await file.writeFile(contents)
      await file.sync()
    } finally {
      await file.close()
    }
    await link(staging, target)
  } finally {
    await unlink(staging)
  }
  return target
}

async function readRecording(path, id) {
  let file
  try {
    file = await open(join(path, id + ".json"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ELOOP") return null
    throw error
  }
  try {
    const stats = await file.stat()
    if (!stats.isFile() || (stats.mode & 0o077)) return null
    if (stats.size > maxFileBytes) throw new Error("Invocation recording exceeds the 32 MiB filesystem limit.")
    const contents = Buffer.alloc(stats.size + 1)
    let total = 0
    while (total < contents.length) {
      const { bytesRead } = await file.read(contents, total, contents.length - total, total)
      if (bytesRead === 0) break
      total += bytesRead
    }
    if (total !== stats.size) throw new Error("Invocation recording changed while being read.")
    const recording = decodeInvocationRecord(JSON.parse(contents.toString("utf8", 0, total)))
    if (recording.invocationId !== id) throw new Error("Invocation recording ID does not match its filename.")
    return recording
  } finally {
    await file.close()
  }
}

export async function loadRecording(directory, invocationId) {
  if (!isRecordingId(invocationId)) throw new TypeError("Expected an invocation UUID.")
  const path = await recordingDirectory(directory, false)
  return path === null ? null : readRecording(path, invocationId)
}

export async function listRecordings(directory) {
  const path = await recordingDirectory(directory, false)
  if (path === null) return []
  const summaries = []
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue
    const id = entry.name.slice(0, -5)
    if (!isRecordingId(id)) continue
    let recording
    try {
      recording = await readRecording(path, id)
    } catch {
      continue
    }
    if (recording === null) continue
    const { invocationId, runId, startedAt, workflowName, workflowRevision, entrypoint, outcome } = recording
    summaries.push({
      invocationId,
      runId,
      startedAt,
      workflowName,
      workflowRevision,
      entrypoint,
      status: outcome.status,
    })
  }
  return summaries.sort((left, right) =>
    right.startedAt.localeCompare(left.startedAt) ||
    left.invocationId.localeCompare(right.invocationId))
}

export function fileRecordingSink(directory) {
  return { async write(record) { await saveRecording(directory, record) } }
}
