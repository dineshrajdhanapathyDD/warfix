import { h, clear } from "../lib/dom.js";
import { chip, statusChip, select, field, empty, notice, pageHead, stacked, STATUS_COLORS } from "../lib/ui.js";
import { filterBps, unique } from "../lib/filters.js";

export function audit(ctx) {
  const { review, bps } = ctx.data;
  const state = { question: "", status: "", risk: "" };
  const tableHost = h("div", { class: "scroll" });

  function drawTable() {
    const rows = filterBps(bps, state);
    clear(tableHost);
    if (rows.length === 0) {
      tableHost.append(empty("No best practices match these filters."));
      return;
    }
    tableHost.append(
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["BP", "Before", "After", "Risk", "Evidence", "Recommendation"].map((t) => h("th", {}, t)))),
        h(
          "tbody",
          {},
          rows.map((r) =>
            h(
              "tr",
              {},
              h("td", { class: "mono nowrap" }, r.id),
              h("td", {}, statusChip(r.status)),
              h("td", {}, r.statusAfter === r.status ? chip("unchanged", "c-muted") : statusChip(r.statusAfter)),
              h("td", {}, r.risk ? chip(r.risk, `c-${r.risk}`) : ""),
              h("td", {}, r.evidence),
              h("td", {}, r.recommendation)
            )
          )
        )
      )
    );
    count.textContent = `${rows.length} of ${bps.length} best practices`;
  }

  const count = h("span", { class: "dim" });
  const controls = h(
    "div",
    { class: "filters" },
    field("Question", select(review.questions.map((q) => q.id), "", (v) => { state.question = v; drawTable(); })),
    field("Status", select(unique(bps, "status"), "", (v) => { state.status = v; drawTable(); })),
    field("Risk", select(["High", "Medium", "Low"], "", (v) => { state.risk = v; drawTable(); })),
    h("div", { style: "align-self:flex-end" }, count)
  );
  drawTable();

  return h(
    "div",
    {},
    ...pageHead("WAR Audit", "Well-Architected review results by pillar, question and best practice."),
    notice(`Run by the coding agent with the official skill: ${review.skill}. This page presents the saved report (${review.generatedFrom.join(", ")}). It does not run the review.`),
    h(
      "div",
      { class: "grid g3 mt mb" },
      review.pillars.map((p) =>
        h(
          "div",
          { class: "card" },
          h("div", { class: "label" }, p.prefix),
          h("h2", { style: "margin:2px 0 6px" }, p.name),
          p.reviewed ? h("div", {}, chip("Reviewed", "c-ok"), ` ${p.bpCount} best practices, ${p.questionCount} questions`) : h("div", {}, chip("Not yet reviewed", "c-muted"), h("div", { class: "dim" }, "No findings are recorded for this pillar."))
        )
      )
    ),
    h("h2", {}, "Security: status of all 52 best practices"),
    h("div", { class: "card mb" }, h("div", { class: "label" }, "Before"), stacked(Object.entries(review.statusCounts.before).map(([k, v]) => ({ label: k, value: v, color: STATUS_COLORS[k] }))), h("div", { class: "label mt" }, "After (targeted re-assessment)"), stacked(Object.entries(review.statusCounts.after).map(([k, v]) => ({ label: k, value: v, color: STATUS_COLORS[k] })))),
    h("h2", {}, "Security questions"),
    h(
      "div",
      { class: "card mb scroll" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["Question", "Title", "Status", "Risk"].map((t) => h("th", {}, t)))),
        h("tbody", {}, review.questions.map((q) => h("tr", {}, h("td", { class: "mono" }, q.id), h("td", {}, q.title), h("td", {}, statusChip(q.status)), h("td", {}, q.risk && q.risk !== "n/a" ? chip(q.risk, `c-${q.risk}`) : chip("n/a", "c-muted")))))
      )
    ),
    h("h2", {}, "Best practice ledger"),
    h("div", { class: "card" }, controls, tableHost),
    h("p", { class: "dim" }, "'Cannot Determine' means the repository does not show the evidence (for example account-level controls). It is not a pass.")
  );
}
