import { h } from "../lib/dom.js";
import { chip, notice, pageHead } from "../lib/ui.js";

function row(label, value, state) {
  const cls = { ok: "c-ok", bad: "c-bad", muted: "c-muted", warn: "c-Medium" }[state] ?? "c-muted";
  return h("tr", {}, h("td", {}, label), h("td", {}, typeof value === "string" ? value : value), h("td", {}, state ? chip({ ok: "ok", bad: "problem", muted: "not configured", warn: "unknown" }[state], cls) : ""));
}

function section(title, rows, note) {
  return h("div", { class: "card mb" }, h("h2", {}, title), note ? h("p", { class: "dim" }, note) : null, h("table", {}, h("tbody", {}, rows)));
}

export function settings(ctx, { rerender, refreshHealth }) {
  const live = !!ctx.config.liveApiUrl;
  const hd = ctx.health.detail;
  const healthy = ctx.health.state === "ok";
  const sa = ctx.data.scorecards.after;
  return h(
    "div",
    {},
    ...pageHead("Settings", "Configuration and health, shown as measured. Anything not measured says so."),
    h("div", { class: "filters" }, h("button", { class: "btn ghost", onclick: async () => { await refreshHealth(); rerender(); } }, "Re-check health")),
    section(
      "Authentication",
      [
        row("Sign-in", "Not implemented", "muted"),
        row("Session", "No sessions. The dashboard is public and read-only.", "muted"),
        row("Protected routes", "None. The live API only simulates policies and explains findings, and is throttled.", "muted"),
        row("Cognito", "Proposed, not deployed", "muted"),
      ],
      "No tokens or credentials are stored in the browser."
    ),
    section("AWS configuration", [
      row("Region", ctx.config.region, "ok"),
      row("Environment", ctx.config.environment, "ok"),
      row("Live API endpoint", live ? ctx.config.liveApiUrl : "Not deployed", live ? "ok" : "muted"),
      row("Backend connectivity", live ? (healthy ? "Live API answered" : "Live API did not answer") : "Not measured", live ? (healthy ? "ok" : "bad") : "muted"),
    ]),
    section("AI configuration (Amazon Bedrock)", [
      row("Model", healthy && hd?.modelId ? hd.modelId : live ? "Unknown" : "Not deployed", healthy ? "ok" : "muted"),
      row("Last invocation", ctx.lastExplain ? `${ctx.lastExplain.state === "ok" ? "succeeded" : "failed"} at ${ctx.lastExplain.at}` : "None in this session", ctx.lastExplain ? (ctx.lastExplain.state === "ok" ? "ok" : "bad") : "warn"),
      row("Timeout and retries", "Lambda timeout 25 s. No automatic retries; one attempt per click.", "ok"),
      row("Cost control", ctx.config.facts.liveApiThrottle, "ok"),
    ], "AI output is labelled as generated and is never treated as evidence."),
    section("Reliability", [
      row("Notes API throttling", ctx.config.facts.notesApiThrottle, "ok"),
      row("Lambda reserved concurrency", "Not configured", "muted"),
      row("SQS and dead-letter queue", "Not deployed", "muted"),
      row("CloudWatch alarms", "Not deployed", "muted"),
    ], "Throttle values are copied from the CDK code, not read from AWS."),
    section("System health", [
      row("API health", healthy ? `Notes API HTTP ${hd.notesApi.status}, ${hd.notesApi.latencyMs} ms` : live ? "Not answering" : "Not measured", live ? (healthy ? "ok" : "bad") : "muted"),
      row("Database connectivity", "Not measured separately", "warn"),
      row("Authentication health", "Not applicable", "muted"),
      row("AI service health", ctx.lastExplain ? ctx.lastExplain.state : "Not measured until an explanation is requested", ctx.lastExplain ? (ctx.lastExplain.state === "ok" ? "ok" : "bad") : "warn"),
      row("Last successful validation", `${sa.timestamp} (${sa.passed}/${sa.total}, command-line scorecard)`, "ok"),
    ]),
    notice("Nothing on this page exposes credentials, secrets or tokens.", "ok")
  );
}
