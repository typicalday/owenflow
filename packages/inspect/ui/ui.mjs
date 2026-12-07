export function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function button(text, className, onClick) {
  const node = element("button", text, className)
  node.type = "button"
  node.addEventListener("click", onClick)
  return node
}

export function badge(status) {
  const node = element("span", status, "badge")
  node.dataset.status = status
  return node
}

export function time(ms) {
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(ms)} ms`
}

export function date(value) {
  if (!value || Number.isNaN(Date.parse(value))) return null
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value))
}

export function panel(title, summary) {
  const wrapper = element("section", undefined, "panel")
  const label = element("div", undefined, "line-heading")
  label.append(element("h2", title))
  if (summary !== undefined) label.append(element("span", summary, "meta"))
  wrapper.append(label)
  return wrapper
}
