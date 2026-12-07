import { button, element, panel } from "./dom.mjs"

export function showGraph(steps, selectStep, runStarted) {
  const graphPanel = panel("Workflow graph", `${steps.length} steps`)
  if (!runStarted) {
    graphPanel.append(element("p", "This invocation ended before the workflow started.", "muted"))
  }
  if (steps.length === 0) {
    if (runStarted) graphPanel.append(element("p", "This workflow has no steps.", "muted"))
    return { graphPanel, markStep() {}, dispose() {} }
  }
  const scroller = element("div", undefined, "graph-scroll")
  const graph = element("div", undefined, "graph")
  const canvas = element("canvas")
  canvas.setAttribute("aria-hidden", "true")
  graph.append(canvas)
  const producer = new Map()
  for (const step of steps) for (const artifact of step.outputs) producer.set(artifact, step.id)
  const layers = []
  const depths = new Map()
  const nodes = new Map()
  const edges = []
  for (const step of steps) {
    const upstream = [...new Set(step.inputs.map((artifact) => producer.get(artifact)).filter(Boolean))]
    const depth = upstream.reduce((max, id) => Math.max(max, (depths.get(id) ?? -1) + 1), 0)
    depths.set(step.id, depth)
    if (!layers[depth]) {
      layers[depth] = element("div", undefined, "layer")
      graph.append(layers[depth])
    }
    const node = button(step.id, "node", () => selectStep(step, upstream))
    node.setAttribute("aria-label", upstream.length === 0 ? step.id : `${step.id}, depends on ${upstream.join(", ")}`)
    node.setAttribute("aria-pressed", "false")
    nodes.set(step.id, node)
    layers[depth].append(node)
    for (const from of upstream) edges.push([from, step.id])
  }
  function draw() {
    if (!graph.isConnected) return
    const bounds = graph.getBoundingClientRect()
    const scale = Math.min(devicePixelRatio, 4096 / bounds.width, 4096 / bounds.height)
    canvas.width = bounds.width * scale
    canvas.height = bounds.height * scale
    canvas.style.width = `${bounds.width}px`
    canvas.style.height = `${bounds.height}px`
    const context = canvas.getContext("2d")
    if (!context) return
    context.scale(scale, scale)
    context.strokeStyle = getComputedStyle(graph).getPropertyValue("--accent").trim()
    context.globalAlpha = .65
    for (const [from, to] of edges) {
      const a = nodes.get(from).getBoundingClientRect()
      const b = nodes.get(to).getBoundingClientRect()
      const left = a.right - bounds.left
      const right = b.left - bounds.left
      const start = a.top + a.height / 2 - bounds.top
      const end = b.top + b.height / 2 - bounds.top
      const middle = (left + right) / 2
      context.beginPath()
      context.moveTo(left, start)
      context.bezierCurveTo(middle, start, middle, end, right, end)
      context.stroke()
    }
  }
  scroller.append(graph)
  graphPanel.append(scroller)
  const frame = requestAnimationFrame(draw)
  const observer = new ResizeObserver(draw)
  observer.observe(graph)
  return {
    graphPanel,
    markStep(stepId) {
      for (const [id, node] of nodes) node.setAttribute("aria-pressed", String(id === stepId))
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
    },
  }
}
