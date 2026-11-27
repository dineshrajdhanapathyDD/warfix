import { h } from "../lib/dom.js";
import { bar, stacked, chip, sevChip, pageHead, STATUS_COLORS, SEV_COLORS } from "../lib/ui.js";
import { remediationProgress } from "../lib/filters.js";

function checkRow(c) {
  return h("div", { class: "check" }, chip(c.Pass ? "PASS" : "FAIL", c.Pass ? "c-ok" : "c-bad"), h("div", {}, h("div", {}, c.Check), h("div", { class: "dim mono" }, c.Detail)));
}

export function dashboard(ctx) {
  const { review, findings, scorecards } = ctx.data;
  const f = findings.findings;
  const sev = review.severity;
  const prog = remediationProgress(f);
  const sb = scorecards.before;
  const sa = scorecards.after;
  const reviewed = review.pillars.filter((p) => p.reviewed);
  const last = review.history[review.history.length - 1];
  const sc = review.statusCounts;

  const statusParts = (counts) => Object.entries(counts).map(([k, v]) => ({ label: k, value: v, color: STATUS_COLORS[k] }));

  return h(
    "div",
    {},
    ...pageHead("Dashboard", "What the Well-Architected review found, what was fixed, and what the saved tests show."),

    h(
      "div",
      { class: "card hero mb" },
      h("div", { class: "label" }, "Privilege-escalation demonstration"),
      h("h2", {}, "A deploy role could create an admin user. After one change, it cannot."),
      h("p", { class: "dim" }, "The security test assumes the deploy role and tries to create an IAM user with AdministratorAccess, then updates the Lambda code like a real deploy, then calls the API. Results below are read from the saved test files, not typed in."),
      h(
        "div",
        { class: "cmp" },
        h("div", { class: "col before card" }, h("div", { class: "label" }, `Before · ${sb.timestamp}`), h("div", { class: "kpi red" }, `${sb.passed} / ${sb.total}`, h("small", {}, " checks passed")), sb.checks.map(checkRow), h("div", { class: "dim mono" }, `source: ${sb.source}`)),
        h("div", { class: "col after card" }, h("div", { class: "label" }, `After · ${sa.timestamp}`), h("div", { class: "kpi green" }, `${sa.passed} / ${sa.total}`, h("small", {}, " checks passed")), sa.checks.map(checkRow), h("div", { class: "dim mono" }, `source: ${sa.source}`))
      ),
      h("p", { class: "dim", style: "margin-bottom:0" }, "Timestamps are the local time of the machine that ran the test.")
    ),

    h(
      "div",
      { class: "grid g4 mb" },
      h("div", { class: "card" }, h("div", { class: "label" }, "Security maturity (fixed pillar)"), h("div", { class: "kpi" }, review.maturity.before, h("small", {}, " before")), h("div", { class: "dim" }, `After: ${review.maturity.after}`)),
      h("div", { class: "card" }, h("div", { class: "label" }, "Findings"), h("div", { class: "kpi" }, f.length), h("div", { class: "dim" }, `High ${sev.before.High} → ${sev.after.High} · Medium ${sev.after.Medium} · Low ${sev.after.Low}`)),
      h("div", { class: "card" }, h("div", { class: "label" }, "Remediated"), h("div", { class: "kpi green" }, `${prog.verified}`, h("small", {}, ` of ${prog.total}`)), h("div", { class: "dim" }, `${prog.open} pending recommendations`)),
      h("div", { class: "card" }, h("div", { class: "label" }, "Last review"), h("div", { class: "kpi", style: "font-size:1.25rem" }, last.date), h("div", { class: "dim" }, last.kind))
    ),

    h(
      "div",
      { class: "grid g2 mb" },
      h(
        "div",
        { class: "card" },
        h("h2", {}, "Findings by severity"),
        h("div", { class: "label" }, "Before"),
        Object.entries(sev.before).map(([k, v]) => bar(k, v, 6, SEV_COLORS[k])),
        h("div", { class: "label mt" }, "After"),
        Object.entries(sev.after).map(([k, v]) => bar(k, v, 6, SEV_COLORS[k]))
      ),
      h(
        "div",
        { class: "card" },
        h("h2", {}, "Findings by pillar"),
        review.pillars.map((p) => {
          const n = f.filter((x) => x.pillar === p.name).length;
          const max = Math.max(1, ...review.pillars.map((q) => f.filter((x) => x.pillar === q.name).length));
          return p.reviewed ? bar(p.name, n, max, "#22d3ee") : h("div", { class: "bar-row" }, h("span", {}, p.name), h("span", { class: "dim" }, "Not yet reviewed"), h("span", {}));
        }),
        h("div", { class: "label mt" }, "Pillar scores (1 to 5, the agent's judgment under the skill's rubric)"),
        h("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin-top:6px" }, review.pillars.filter((p) => p.reviewed && p.score !== null).map((p) => chip(`${p.name} ${p.scoreBefore !== null && p.scoreBefore !== p.score ? `${p.scoreBefore}→${p.score}` : p.score}`, p.score >= 4 ? "c-ok" : p.score === 3 ? "c-Medium" : "c-bad"))),
        h("p", { class: "dim" }, reviewed.length === review.pillars.length ? `All ${review.pillars.length} pillars reviewed. Security was reviewed twice, the other five once.` : `${reviewed.length} of ${review.pillars.length} pillars reviewed. Unreviewed pillars have no findings recorded, which is not the same as no problems.`)
      )
    ),

    h(
      "div",
      { class: "grid g2 mb" },
      h(
        "div",
        { class: "card" },
        h("h2", {}, "Security best practices: before and after"),
        h("div", { class: "label" }, "Before (52)"),
        stacked(statusParts(sc.before)),
        h("div", { class: "label mt" }, "After (52)"),
        stacked(statusParts(sc.after)),
        h("p", { class: "dim" }, "After = a full second run of the skill on the current state, all 52 best practices. The review also found two new Low findings in the components added since.")
      ),
      h(
        "div",
        { class: "card" },
        h("h2", {}, "Remediation progress"),
        bar("Verified", prog.verified, prog.total, "#34d399"),
        bar("Open", prog.open, prog.total, "#fbbf24"),
        h("h2", { class: "mt" }, "Review history"),
        review.history.map((x) => h("div", { class: "check" }, chip(x.state, x.state === "after" ? "c-ok" : x.state === "before" ? "c-bad" : "c-info"), h("div", {}, h("div", {}, `${x.date} · ${x.kind}`), h("div", { class: "dim mono" }, `${x.artifact} · maturity ${x.maturity}`))))
      )
    ),

    h(
      "div",
      { class: "card" },
      h("h2", {}, "Infrastructure health"),
      ctx.health.state === "ok"
        ? h("div", {}, chip("healthy", "c-ok"), ` Notes API answered HTTP ${ctx.health.detail.notesApi.status} in ${ctx.health.detail.notesApi.latencyMs} ms at ${ctx.health.detail.checkedAt}.`)
        : h("div", {}, chip(ctx.health.state === "bad" ? "unreachable" : "unknown", ctx.health.state === "bad" ? "c-bad" : "c-muted"), ctx.config.liveApiUrl ? " The live API did not answer." : " The live API is not deployed for this site, so health is not measured.")
    )
  );
}
