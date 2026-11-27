import { h, clear } from "../lib/dom.js";
import { callLive } from "../lib/api.js";
import { chip, notice, loading, field, pageHead } from "../lib/ui.js";

const ACTIONS = [
  ["create-user", "Create a new IAM user"],
  ["create-role", "Create a new IAM role"],
  ["create-key", "Create a long-lived access key"],
  ["attach-policy", "Attach a policy to itself"],
  ["put-policy", "Write an inline policy on itself"],
  ["update-trust", "Change who can assume it"],
  ["remove-boundary", "Remove its own permissions boundary"],
  ["pass-other-role", "Pass a different role to Lambda"],
  ["update-code", "Update the function's code (a real deploy)"],
];

const decision = (d) => chip(d, d === "allowed" ? "c-bad" : "c-ok");
const legitDecision = (d) => chip(d, d === "allowed" ? "c-ok" : "c-bad");

function resultTable(res) {
  const s = res.summary;
  return h(
    "div",
    {},
    res.scope === "suite"
      ? h(
          "div",
          { class: "grid g3 mb" },
          h("div", { class: "card" }, h("div", { class: "label" }, "Escalation paths open before"), h("div", { class: "kpi red" }, `${s.escalationOpenBefore} / ${s.escalationTotal}`)),
          h("div", { class: "card" }, h("div", { class: "label" }, "Escalation paths open after"), h("div", { class: "kpi green" }, `${s.escalationOpenAfter} / ${s.escalationTotal}`)),
          h("div", { class: "card" }, h("div", { class: "label" }, "Legitimate deploy allowed after"), h("div", { class: "kpi green" }, `${s.legitimateAllowedAfter} / ${s.legitimateTotal}`))
        )
      : null,
    h(
      "div",
      { class: "scroll" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["Action attempted", "Resource", "Expected", "Before (old policies)", "After (deployed role)", "Result"].map((t) => h("th", {}, t)))),
        h(
          "tbody",
          {},
          res.rows.map((r) =>
            h(
              "tr",
              {},
              h("td", {}, h("div", {}, r.label), h("div", { class: "mono dim" }, r.action)),
              h("td", { class: "mono" }, r.resource),
              h("td", {}, chip(r.expected, "c-muted")),
              h("td", {}, r.kind === "legitimate" ? legitDecision(r.before) : decision(r.before)),
              h("td", {}, r.kind === "legitimate" ? legitDecision(r.after) : decision(r.after), h("div", { class: "dim mono" }, r.afterDetail)),
              h("td", {}, chip(r.after === r.expected ? "as expected" : "UNEXPECTED", r.after === r.expected ? "c-ok" : "c-bad"))
            )
          )
        )
      )
    ),
    h("p", { class: "dim" }, `Ran at ${res.ranAt}${res.cached ? " (cached result, under 60 seconds old)" : ""}. ${res.method}`)
  );
}

export function replay(ctx, { rerender }) {
  const { scorecards } = ctx.data;
  const out = h("div", { id: "live-out" });
  let selected = ACTIONS[0][0];
  let busy = false;

  async function run(body) {
    if (busy) return;
    busy = true;
    clear(out).append(loading("Running read-only policy simulation"));
    try {
      const res = await callLive(ctx.config, "/check", { method: "POST", body });
      ctx.lastCheck = res;
      if (out.isConnected) clear(out).append(resultTable(res));
      else rerender(); // the view was re-rendered while the request ran; draw the saved result
    } catch (e) {
      if (out.isConnected) clear(out).append(notice(e.message, "err"));
      else ctx.lastCheckError = e.message;
    } finally {
      busy = false;
    }
  }

  const live = !!ctx.config.liveApiUrl;
  const runBtn = h("button", { class: "btn", disabled: !live, onclick: () => run({}) }, "Replay full suite (9 actions)");
  const singleBtn = h("button", { class: "btn ghost", disabled: !live, onclick: () => run({ actionId: selected }) }, "Run single test");

  if (ctx.lastCheck) out.append(resultTable(ctx.lastCheck));
  else out.append(notice(live ? "No live check run yet in this session." : "The live API is not deployed for this site. Only the recorded results below are available.", live ? "" : "warn"));

  if (ctx.autoRun && live) {
    ctx.autoRun = false;
    queueMicrotask(() => run({}));
  } else {
    ctx.autoRun = false;
  }

  const recorded = (sc, label) =>
    h(
      "div",
      { class: `col card ${label}` },
      h("div", { class: "label" }, `${label === "before" ? "Before" : "After"} · recorded real run · ${sc.timestamp}`),
      h("div", { class: `kpi ${label === "before" ? "red" : "green"}` }, `${sc.passed} / ${sc.total}`),
      sc.checks.map((c) => h("div", { class: "check" }, chip(c.Pass ? "PASS" : "FAIL", c.Pass ? "c-ok" : "c-bad"), h("div", {}, h("div", {}, c.Check), h("div", { class: "dim mono" }, c.Detail)))),
      h("div", { class: "dim mono" }, `source: ${sc.source}`)
    );

  return h(
    "div",
    {},
    ...pageHead("Live Replay", "Run the privilege-escalation checks and compare the old role with the fixed one."),
    notice("Nothing here creates, changes or deletes anything in AWS. The live check uses the IAM policy simulator, which only evaluates what a role would be allowed to do. The real attack (creating an IAM user) was run once from the command line before and after the fix; those recorded results are shown below.", "ok"),
    h(
      "div",
      { class: "card mt mb" },
      h("h2", {}, "Live policy check"),
      h(
        "div",
        { class: "filters" },
        field("Single test", h("select", { onchange: (e) => (selected = e.target.value) }, ACTIONS.map(([id, label]) => h("option", { value: id }, label)))),
        h("div", { style: "display:flex;gap:10px;align-items:flex-end" }, singleBtn, runBtn)
      ),
      out
    ),
    h("h2", {}, "Recorded real runs (command-line scorecard)"),
    h("div", { class: "cmp" }, recorded(scorecards.before, "before"), recorded(scorecards.after, "after")),
    h("p", { class: "dim" }, "Test results are shown as successful only when the backend or the saved test file says so. The three checks: escalation blocked, legitimate deploy still works, API healthy.")
  );
}
