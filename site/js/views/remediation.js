import { h } from "../lib/dom.js";
import { chip, sevChip, statusChip, notice, pageHead } from "../lib/ui.js";
import { sortFindings } from "../lib/filters.js";

export function remediation(ctx) {
  const { findings, scorecards } = ctx.data;
  const rems = findings.remediations;
  const byId = Object.fromEntries(findings.findings.map((f) => [f.id, f]));
  const sb = scorecards.before;
  const sa = scorecards.after;
  const esc = (sc) => sc.checks.find((c) => c.Check.startsWith("Escalation"));

  return h(
    "div",
    {},
    ...pageHead("Remediation", "Finding → Recommendation → Implementation → Validation → Verified."),
    notice("Nothing on this page changes AWS. Any infrastructure change needs a human to approve the diff first, and the case study below followed that rule.", "ok"),
    rems.map((r) => {
      const f = byId[r.findingId];
      return h(
        "div",
        { class: "card hero mt" },
        h("div", { class: "label" }, `Case study ${r.id} · finding ${f.id}`),
        h("h2", {}, r.title, " ", sevChip(f.severity)),
        h("div", { class: "steps" }, r.stages.map((s) => h("div", { class: `step ${s.state}` }, h("div", { class: "t" }, `${s.state === "done" ? "✔ " : ""}${s.stage}`), h("div", { class: "d" }, s.detail)))),
        h(
          "div",
          { class: "cmp" },
          // Each case brings its own evidence; the IAM case falls back to the saved scorecards.
          h("div", { class: "col before card" }, h("div", { class: "label" }, "Before"), h("p", {}, r.evidence ? r.evidence.before : esc(sb).Detail), r.evidence ? null : h("div", { class: "dim mono" }, `score ${sb.passed}/${sb.total} · ${sb.source}`)),
          h("div", { class: "col after card" }, h("div", { class: "label" }, "After"), h("p", {}, r.evidence ? r.evidence.after : esc(sa).Detail), r.evidence ? null : h("div", { class: "dim mono" }, `score ${sa.passed}/${sa.total} · ${sa.source}`))
        ),
        h("div", { class: "label mt" }, "Why this improves security"),
        h("p", {}, r.whyItWorks),
        h("div", { class: "label" }, "How legitimate deployments were preserved"),
        h("p", {}, r.legitDeployPreserved),
        h("div", { class: "label" }, "Files changed"),
        h("p", {}, r.filesChanged.map((x) => h("span", {}, chip(x, "c-info"), " "))),
        h("div", { class: "label" }, "Evidence artifacts"),
        h("p", {}, r.artifacts.map((x) => h("span", {}, h("a", { href: `artifacts/${x.split("/").pop()}` }, x), "  "))),
        h("div", { class: "label" }, "Approval"),
        h("p", {}, r.approval)
      );
    }),
    h("h2", { class: "mt" }, "All findings"),
    h(
      "div",
      { class: "card scroll" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["ID", "Severity", "Finding", "Remediation"].map((t) => h("th", {}, t)))),
        h("tbody", {}, sortFindings(findings.findings).map((x) => h("tr", {}, h("td", { class: "mono nowrap" }, x.id), h("td", {}, sevChip(x.severity)), h("td", {}, x.title), h("td", {}, statusChip(x.status), x.status === "Open" ? h("span", { class: "dim" }, " not started") : null))))
      )
    )
  );
}
