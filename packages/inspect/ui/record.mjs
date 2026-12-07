import { showGraph } from "./graph.mjs"
import { badge, button, date, element, panel, time } from "./dom.mjs"

function describeCapture(artifact, capture) {
  if (artifact.available === false) return "Unavailable"
  switch (capture?.status) {
    case "captured": return capture.fields ? "Selected fields captured" : "Whole value captured"
    case "omitted": return "Omitted by the capture policy"
    case "limit": return "Value exceeded the capture limit"
    default: return "No committed value recorded"
  }
}

function traceDescription(event) {
  switch (event.kind) {
    case "step": return [event.trace.stepId, event.trace.status]
    case "artifacts-committed": return ["Artifacts committed"]
    case "invocation-started": return ["Invocation started"]
    case "run-started": return ["Workflow started"]
    case "invocation-finished": return ["Invocation finished"]
  }
}

function buildHeading(record, result, openResult) {
  const heading = element("header", undefined, "run-heading")
  const title = element("div", undefined, "run-top")
  title.append(element("h1", record.workflowName), badge(record.outcome.status))
  heading.append(element("p", record.entrypoint, "kicker"), title)

  const facts = element("ul", undefined, "facts meta")
  for (const fact of [`Revision ${record.workflowRevision}`, date(record.startedAt), `Capture ${record.policy.mode}`]) {
    if (fact) facts.append(element("li", fact))
  }
  heading.append(facts, element("p", `Invocation ${record.invocationId}`, "meta mono"))
  if (record.runId) heading.append(element("p", `Run ${record.runId}`, "meta mono"))
  heading.append(button(result, "quiet record-action", openResult))
  return heading
}

export function renderRecord(view, record) {
  const events = record.events
  const commits = new Map()
  const steps = new Map()
  for (const event of events) {
    if (event.kind === "artifacts-committed") {
      for (const artifact of event.artifacts) commits.set(artifact.artifactId, { artifact, event })
    } else if (event.kind === "step") {
      steps.set(event.trace.stepId, event)
    }
  }
  const finishedEvent = events.at(-1)
  const { transport, outputs = [], phase } = record.outcome
  const result = transport?.kind === "http" ? `Recorded HTTP ${transport.status}` :
    transport?.kind === "cli" ? `Recorded exit code ${transport.exitCode}` : "Recorded result"
  const finalArtifacts = outputs.flatMap(({ artifactId, port, transport }) => {
    const commit = commits.get(artifactId)
    return commit ? [{ ...commit.artifact, port: `${port} → ${transport}` }] : []
  })

  const details = panel("Occurrence")
  const content = element("div", undefined, "details")
  content.tabIndex = -1
  details.append(content)
  const items = new Map()
  let selectedEvent
  let selectedArtifact

  const { graphPanel, markStep, dispose } = showGraph(record.graph.steps, (step, upstream) => {
    const latest = steps.get(step.id)
    if (latest) select(latest)
    else {
      items.get(selectedEvent)?.setAttribute("aria-pressed", "false")
      selectedEvent = undefined
      markStep(step.id)
      content.replaceChildren(element("h3", step.id), element("p", "No occurrence recorded for this step.", "muted"))
    }
    if (upstream.length > 0) content.append(element("p", `Depends on ${upstream.join(", ")}`, "meta"))
  }, record.runId !== null)

  function showArtifact(artifact, commit, slot, control) {
    selectedArtifact?.setAttribute("aria-pressed", "false")
    selectedArtifact = control
    control.setAttribute("aria-pressed", "true")
    const capture = commit?.artifact.capture
    const producer = artifact.source.kind === "step" ? artifact.source.stepId : undefined
    const provenance = producer === undefined ? "Seeded input" : `Produced by ${producer}`
    slot.replaceChildren(
      element("h3", artifact.artifactName),
      element("p", provenance, "muted"),
      element("p", artifact.artifactId, "meta mono"),
      element("p", describeCapture(artifact, capture), "meta"),
    )
    if (capture?.status === "captured") {
      if (capture.fields) slot.append(element("p", capture.fields.join(", "), "meta mono"))
      const value = element("pre", JSON.stringify(capture.value, null, 2), "value")
      value.tabIndex = 0
      slot.append(value)
    }

    const origin = commit && (producer === undefined ? commit.event : steps.get(producer))
    if (origin && selectedEvent !== origin) {
      const label = producer === undefined ? "Open input commit" : "Open producing step"
      slot.append(button(label, "quiet record-action", () => {
        select(origin, artifact.artifactId)
        content.focus()
      }))
    }
  }

  function addArtifacts(label, artifacts, slot, selectedId) {
    if (artifacts.length === 0) return
    const group = element("ul", undefined, "artifacts")
    for (const artifact of artifacts) {
      const commit = artifact.available === false ? undefined : commits.get(artifact.artifactId)
      const line = element("li")
      const control = button(undefined, "artifact", () => showArtifact(artifact, commit, slot, control))
      control.setAttribute("aria-pressed", "false")
      control.append(element("strong", `${artifact.port} · ${artifact.artifactName}`),
        element("small", describeCapture(artifact, commit?.artifact.capture), "meta"))
      if (artifact.artifactId === selectedId) showArtifact(artifact, commit, slot, control)
      line.append(control)
      group.append(line)
    }
    content.append(element("h4", label), group)
  }

  function select(event, artifactId) {
    items.get(selectedEvent)?.setAttribute("aria-pressed", "false")
    items.get(event)?.setAttribute("aria-pressed", "true")
    selectedEvent = event
    selectedArtifact = undefined

    const [label, status] = traceDescription(event)
    const labelRow = element("div", undefined, "section-title")
    labelRow.append(element("h3", label))
    if (status) labelRow.append(badge(status))
    content.replaceChildren(labelRow)
    const slot = element("div", undefined, "details")
    markStep(event.trace?.stepId)

    if (event.kind === "step") {
      const { trace } = event
      const timing = [`Waited ${time(trace.waitMs)}`]
      if (trace.durationMs !== null) timing.push(`Ran for ${time(trace.durationMs)}`)
      content.append(element("p", timing.join(" · "), "meta mono"))
      addArtifacts("Inputs", trace.inputs, slot, artifactId)
      addArtifacts("Outputs", trace.outputs, slot, artifactId)
    } else if (event.kind === "artifacts-committed") {
      addArtifacts("Committed artifacts", event.artifacts, slot, artifactId)
    } else if (event.kind === "invocation-finished") {
      content.append(element("p", result))
      if (phase) content.append(element("p", `Phase ${phase}`, "meta"))
      addArtifacts("Transport outputs", finalArtifacts, slot, artifactId)
    }
    content.append(slot)
  }

  function openResult() {
    select(finishedEvent, finalArtifacts.length === 1 ? finalArtifacts[0].artifactId : undefined)
    content.focus()
    content.scrollIntoView({ block: "nearest" })
  }

  const total = finishedEvent.elapsedMs
  const timelinePanel = panel("Timeline", time(total))
  const timeline = element("div", undefined, "timeline")
  timelinePanel.append(timeline)
  for (const event of events) {
    const [label, status] = traceDescription(event)
    const title = status ? `${label} · ${status}` : label
    const row = button(undefined, "trace-row", () => select(event))
    row.setAttribute("aria-pressed", "false")
    if (status) row.dataset.status = status
    const line = element("div", undefined, "trace-label")
    line.append(element("strong", title), element("span", time(event.elapsedMs), "meta mono"))
    row.append(line)
    if (total > 0) {
      const track = element("span", undefined, "track")
      const marker = element("span", undefined, "tick")
      track.setAttribute("aria-hidden", "true")
      const duration = event.trace?.durationMs ?? 0
      marker.style.left = `${Math.min(99, 100 * Math.max(0, event.elapsedMs - duration) / total)}%`
      marker.style.width = `${100 * duration / total}%`
      track.append(marker)
      row.append(track)
    }
    items.set(event, row)
    timeline.append(row)
  }

  const lower = element("div", undefined, "analysis-grid")
  lower.append(timelinePanel, details)
  view.replaceChildren(buildHeading(record, result, openResult), graphPanel, lower)
  select(events.findLast((event) => event.trace?.status === "failed") ?? finishedEvent)
  return dispose
}
