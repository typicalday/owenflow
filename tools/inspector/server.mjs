import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { resolve } from "node:path"
import { isRecordingId, listRecordings, loadRecording } from "../../adapters/filesystem/store.mjs"

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.mjs", ["app.mjs", "text/javascript; charset=utf-8"]],
  ["/graph.mjs", ["graph.mjs", "text/javascript; charset=utf-8"]],
  ["/record.mjs", ["record.mjs", "text/javascript; charset=utf-8"]],
  ["/ui.mjs", ["ui.mjs", "text/javascript; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
])
const securityHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
}

function respond(request, response, status, contentType, body, headers) {
  response.writeHead(status, { ...securityHeaders, "Content-Type": contentType, ...headers })
  response.end(request.method === "HEAD" ? undefined : body)
}

function json(request, response, status, data, headers) {
  respond(request, response, status, "application/json; charset=utf-8", JSON.stringify(data), headers)
}

export async function startInspector({ directory, port = 0 }) {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new TypeError("An explicit recordings directory is required.")
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError("Expected a numeric port between 0 and 65535.")
  }
  const recordings = resolve(directory)
  const files = new Map()
  for (const [route, [name, contentType]] of assets) {
    files.set(route, { contentType, body: await readFile(new URL(name, import.meta.url)) })
  }

  const server = createServer(async (request, response) => {
    const address = server.address()
    const host = `127.0.0.1:${address.port}`
    if (request.headers.host !== host || request.socket.remoteAddress !== "127.0.0.1" ||
        (request.headers.origin && request.headers.origin !== `http://${host}`) ||
        (request.headers["sec-fetch-site"] && !["none", "same-origin"].includes(request.headers["sec-fetch-site"]))) {
      json(request, response, 403, { error: "This inspector is available on its loopback address only." })
      return
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      json(request, response, 405, { error: "The inspector is read-only." }, { Allow: "GET, HEAD" })
      return
    }
    const path = request.url.split("?")[0]
    const asset = files.get(path)
    if (asset) {
      respond(request, response, 200, asset.contentType, asset.body)
      return
    }
    try {
      if (path === "/api/recordings") {
        json(request, response, 200, await listRecordings(recordings))
        return
      }
      const invocationId = path.startsWith("/api/recordings/") ? path.slice("/api/recordings/".length) : null
      if (isRecordingId(invocationId)) {
        const recording = await loadRecording(recordings, invocationId)
        json(request, response, recording === null ? 404 : 200,
          recording ?? { error: "No recording matches this invocation ID." })
        return
      }
      json(request, response, 404, { error: "Not found." })
    } catch {
      json(request, response, 500, { error: "Unable to read recordings from the configured directory." })
    }
  })
  await new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject)
      resolve()
    })
  })
  return { server, url: `http://127.0.0.1:${server.address().port}/` }
}
