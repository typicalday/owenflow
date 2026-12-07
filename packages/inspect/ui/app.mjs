import { renderRecord } from "./record.mjs"
import { badge, button, date, element } from "./dom.mjs"

const view = document.querySelector("#main-view")
const list = document.querySelector("#recording-list")
const input = document.querySelector("#run-id")
const idPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
let activeId = new URL(location.href).searchParams.get("run")
let disposeRecord
let loadVersion = 0
let listVersion = 0

async function get(path) {
  const response = await fetch(path)
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

function markActive() {
  for (const row of list.querySelectorAll("[data-invocation]")) {
    row.setAttribute("aria-current", String(row.dataset.invocation === activeId))
  }
}

async function refresh() {
  const version = ++listVersion
  try {
    const records = await get("/api/recordings")
    if (version !== listVersion) return
    list.replaceChildren()
    for (const run of records) {
      const row = button(undefined, "run-button", () => open(run.invocationId))
      row.dataset.invocation = run.invocationId
      const top = element("div", undefined, "section-title")
      top.append(element("strong", run.workflowName), badge(run.status))
      row.append(top, element("span", run.entrypoint, "meta"),
        element("span", date(run.startedAt) ?? run.invocationId, "meta mono"))
      list.append(row)
    }
    if (records.length === 0) list.append(element("p", "No saved invocations in this directory.", "muted"))
    if (activeId === null && records.length > 0) await open(records[0].invocationId, false)
    else if (activeId === null) showMessage("No invocation selected", "Run a workflow with recording enabled, then refresh the list.")
    markActive()
  } catch (error) {
    if (version !== listVersion) return
    list.replaceChildren(element("p", error.message, "muted"))
    if (activeId === null) showMessage("Recordings unavailable", error.message)
  }
}

function showMessage(title, message) {
  disposeRecord?.()
  disposeRecord = undefined
  const panel = element("section", undefined, "panel details")
  panel.append(element("h1", title), element("p", message, "muted"))
  view.replaceChildren(panel)
}

async function open(id, updateHistory = true) {
  const version = ++loadVersion
  activeId = id
  markActive()
  if (id === null) {
    input.value = ""
    await refresh()
    return
  }
  input.value = id
  if (!idPattern.test(id)) {
    showMessage("Invalid invocation ID", "Enter the UUID of a saved invocation.")
    return
  }
  if (updateHistory) {
    const url = new URL(location.href)
    url.searchParams.set("run", id)
    if (url.href !== location.href) history.pushState(null, "", url)
  }
  showMessage("Opening invocation", id)
  try {
    const record = await get(`/api/recordings/${id}`)
    if (version !== loadVersion) return
    try {
      disposeRecord = renderRecord(view, record)
    } catch {
      showMessage("Recording unavailable", "The saved recording has an incomplete or unsupported structure.")
    }
  } catch (error) {
    if (version === loadVersion) showMessage("Recording unavailable", error.message)
  }
}

document.querySelector("#open-form").addEventListener("submit", (event) => {
  event.preventDefault()
  open(input.value.trim())
})
document.querySelector("#refresh").addEventListener("click", async () => {
  await refresh()
  if (activeId && disposeRecord === undefined) await open(activeId, false)
})
window.addEventListener("popstate", () => open(new URL(location.href).searchParams.get("run"), false))
if (activeId !== null) open(activeId, false)
refresh()
