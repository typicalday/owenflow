#!/usr/bin/env node
import { parseArgs } from "node:util"
import { startInspector } from "./server.mjs"
import { isRecordingId } from "../../adapters/filesystem/store.mjs"

const usage = "Usage: owenflow-inspect <recordings-dir> [--port <port>] [--run <invocation-uuid>]"

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      port: { type: "string", default: "0" },
      run: { type: "string" },
    },
  })
  const port = Number(values.port)
  if (values.help) {
    console.log(usage)
  } else {
    if (positionals.length !== 1 || !/^\d+$/.test(values.port) || port > 65535 ||
        (values.run !== undefined && !isRecordingId(values.run))) {
      throw new Error("Expected a recordings directory, a valid port, and an optional invocation UUID.")
    }
    const { url } = await startInspector({ directory: positionals[0], port })
    const link = new URL(url)
    if (values.run !== undefined) link.searchParams.set("run", values.run)
    console.log(`Owenflow Run Inspector\n${link.href}`)
  }
} catch (error) {
  console.error(`${error.message}\n${usage}`)
  process.exitCode = 1
}
