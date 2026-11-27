import { h, clear } from "./lib/dom.js";
import { loadData, loadConfig, callLive } from "./lib/api.js";
import { dashboard } from "./views/dashboard.js";
import { replay } from "./views/replay.js";
import { audit } from "./views/audit.js";
import { findings } from "./views/findings.js";
import { remediation } from "./views/remediation.js";
import { architecture } from "./views/architecture.js";
import { reports } from "./views/reports.js";
import { settings } from "./views/settings.js";

const ROUTES = [
  { id: "dashboard", label: "Dashboard", ico: "◧", view: dashboard },
  { id: "replay", label: "Live Replay", ico: "▶", view: replay },
  { id: "audit", label: "WAR Audit", ico: "☰", view: audit },
  { id: "findings", label: "Findings", ico: "⚑", view: findings },
  { id: "remediation", label: "Remediation", ico: "✔", view: remediation },
  { id: "architecture", label: "Architecture", ico: "◈", view: architecture },
  { id: "reports", label: "Reports", ico: "▤", view: reports },
  { id: "settings", label: "Settings", ico: "⚙", view: settings },
];

const ctx = {
  data: null,
  config: null,
  loadError: null,
  health: { state: "unknown", detail: null }, // unknown | ok | bad
  lastCheck: null, // last live check result in this session
  lastExplain: null, // { state: "ok" | "bad", at }
  autoRun: false,
};

const topbar = document.getElementById("topbar");
const nav = document.getElementById("nav");
const view = document.getElementById("view");

function currentId() {
  const id = location.hash.replace(/^#\/?/, "") || "dashboard";
  return ROUTES.some((r) => r.id === id) ? id : "dashboard";
}

export function navigate(id) {
  location.hash = `#/${id}`;
}

function renderTopbar() {
  clear(topbar);
  const healthLabel = { ok: "API healthy", bad: "API unreachable", unknown: ctx.config?.liveApiUrl ? "Health unknown" : "Live API not deployed" }[ctx.health.state];
  const dotClass = { ok: "ok", bad: "bad", unknown: "" }[ctx.health.state];
  topbar.append(
    h("div", { class: "brand" }, h("span", { class: "logo", "aria-hidden": "true" }, "W"), "Warfix"),
    h("span", { class: "pill", title: "AWS region" }, `Region ${ctx.config?.region ?? "unknown"}`),
    h("span", { class: "pill", title: "Backend health" }, h("span", { class: `dot ${dotClass}` }), healthLabel),
    h("span", { class: "pill", title: "Authentication status" }, "Auth: public, read-only"),
    h("span", { class: "spacer" }),
    h("button", { class: "btn ghost", onclick: refresh }, "Refresh data"),
    h("button", { class: "btn", onclick: () => { ctx.autoRun = true; if (currentId() === "replay") render(); else navigate("replay"); /* the hashchange event renders once */ } }, "Run Security Test")
  );
}

function renderNav() {
  clear(nav);
  const id = currentId();
  for (const r of ROUTES) {
    nav.append(h("a", { class: "navlink", href: `#/${r.id}`, "aria-current": r.id === id ? "page" : false }, h("span", { class: "ico", "aria-hidden": "true" }, r.ico), r.label));
  }
  nav.append(h("a", { class: "navlink", href: "story.html" }, h("span", { class: "ico", "aria-hidden": "true" }, "↗"), "Story page"));
}

async function refreshHealth() {
  if (!ctx.config?.liveApiUrl) {
    ctx.health = { state: "unknown", detail: null };
    return;
  }
  try {
    const r = await callLive(ctx.config, "/health", { timeoutMs: 8000 });
    ctx.health = { state: r.ok ? "ok" : "bad", detail: r };
  } catch (e) {
    ctx.health = { state: "bad", detail: { error: e.message } };
  }
}

async function refresh() {
  ctx.loadError = null;
  try {
    ctx.data = await loadData(true);
  } catch (e) {
    ctx.loadError = e.message;
  }
  await refreshHealth();
  render();
}

function render() {
  renderTopbar();
  renderNav();
  clear(view);
  if (ctx.loadError) {
    view.append(h("div", { class: "notice err" }, `Could not load review data: ${ctx.loadError}`, " ", h("button", { class: "btn ghost", onclick: refresh }, "Retry")));
    return;
  }
  if (!ctx.data) {
    view.append(h("div", { class: "loading" }, h("span", { class: "spin" }), "Loading"));
    return;
  }
  const route = ROUTES.find((r) => r.id === currentId());
  document.title = `${route.label} · Warfix`;
  view.append(route.view(ctx, { rerender: render, navigate, refreshHealth }));
  view.focus({ preventScroll: true });
}

window.addEventListener("hashchange", render);

(async function start() {
  render();
  try {
    ctx.config = await loadConfig();
  } catch (e) {
    ctx.config = { liveApiUrl: "", region: "unknown" };
  }
  try {
    ctx.data = await loadData();
  } catch (e) {
    ctx.loadError = e.message;
  }
  render();
  await refreshHealth();
  renderTopbar();
})();
