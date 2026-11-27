import { h } from "./dom.js";

export const chip = (text, cls = "c-muted") => h("span", { class: `chip ${cls}` }, text);
export const sevChip = (s) => chip(s, `c-${s}`);

export function statusChip(status) {
  const cls = { Implemented: "c-ok", Verified: "c-ok", "Partially Implemented": "c-Medium", "Not Implemented": "c-bad", Open: "c-Medium", "Not Applicable": "c-muted", "Cannot Determine": "c-muted", "In progress": "c-info" }[status] ?? "c-muted";
  return chip(status, cls);
}

export function bar(label, value, max, color, suffix = "") {
  const pct = max === 0 ? 0 : Math.round((value / max) * 100);
  return h(
    "div",
    { class: "bar-row" },
    h("span", {}, label),
    h("div", { class: "bar", role: "img", "aria-label": `${label}: ${value}${suffix}` }, h("span", { style: `width:${pct}%;background:${color}` })),
    h("span", { class: "dim" }, `${value}${suffix}`)
  );
}

export function stacked(parts) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return h(
    "div",
    {},
    h("div", { class: "stack", role: "img", "aria-label": parts.map((p) => `${p.label} ${p.value}`).join(", ") }, parts.map((p) => h("span", { style: `width:${(p.value / total) * 100}%;background:${p.color}` }))),
    h("div", { class: "legend" }, parts.map((p) => h("span", {}, h("i", { class: "sw", style: `background:${p.color}` }), `${p.label} ${p.value}`)))
  );
}

export const notice = (text, kind = "") => h("div", { class: `notice ${kind}` }, text);
export const loading = (text = "Working") => h("div", { class: "loading" }, h("span", { class: "spin" }), text);
export const empty = (text) => h("div", { class: "empty" }, text);

export function field(label, control) {
  return h("label", { class: "f" }, label, control);
}

export function select(options, value, onchange, allLabel = "All") {
  return h(
    "select",
    { onchange: (e) => onchange(e.target.value) },
    h("option", { value: "" }, allLabel),
    options.map((o) => h("option", { value: o, selected: o === value }, o))
  );
}

export const STATUS_COLORS = { Implemented: "#34d399", "Partially Implemented": "#fbbf24", "Not Implemented": "#f87171", "Not Applicable": "#64748b", "Cannot Determine": "#8593ae" };
export const SEV_COLORS = { Critical: "#fca5a5", High: "#f87171", Medium: "#fbbf24", Low: "#60a5fa" };

export const pageHead = (title, sub) => [h("h1", {}, title), h("p", { class: "sub" }, sub)];

export function evidenceTag(tag) {
  const cls = tag === "Verified live" ? "c-ok" : tag === "Observed in code/IaC" ? "c-info" : "c-muted";
  return chip(tag, cls);
}
