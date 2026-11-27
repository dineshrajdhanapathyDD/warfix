import { h, clear } from "../lib/dom.js";
import { chip, statusChip, select, field, empty, notice, pageHead, stacked, STATUS_COLORS } from "../lib/ui.js";
import { filterBps, unique } from "../lib/filters.js";

function scoreText(p) {
  if (p.score === null) return null;
  return p.scoreBefore !== null && p.scoreBefore !== p.score ? `${p.scoreBefore}/5 → ${p.score}/5` : `${p.score}/5`;
}

export function audit(ctx) {
  const { review, bps } = ctx.data;
  const state = { pillar: "", question: "", status: "", risk: "" };
  const tableHost = h("div", { class: "scroll" });
  const count = h("span", { class: "dim" });
  const reviewed = review.pillars.filter((p) => p.reviewed);

  function drawTable() {
    const rows = filterBps(bps, state);
    clear(tableHost);
    count.textContent = `${rows.length} of ${bps.length} best practices`;
    if (rows.length === 0) {
      tableHost.append(empty("No best practices match these filters."));
      return;
    }
    tableHost.append(
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["BP", "Pillar", "Before", "After / current", "Risk", "Evidence", "Recommendation"].map((t) => h("th", {}, t)))),
        h(
          "tbody",
          {},
          rows.map((r) =>
            h(
              "tr",
              {},
              h("td", { class: "mono nowrap" }, r.id),
              h("td", {}, r.pillar),
              h("td", {}, r.reviewedBefore ? statusChip(r.status) : chip("first review", "c-muted")),
              h("td", {}, r.reviewedBefore && r.statusAfter === r.status ? chip("unchanged", "c-muted") : statusChip(r.statusAfter)),
              h("td", {}, r.riskAfter ? chip(r.riskAfter, `c-${r.riskAfter}`) : ""),
              h("td", {}, r.reviewedBefore ? r.evidenceAfter : r.evidence),
              h("td", {}, r.reviewedBefore ? r.recommendationAfter : r.recommendation)
            )
          )
        )
      )
    );
  }

  const controls = h(
    "div",
    { class: "filters" },
    field("Pillar", select(review.pillars.filter((p) => p.reviewed).map((p) => p.name), "", (v) => { state.pillar = v; drawTable(); })),
    field("Question", select(review.questions.map((q) => q.id), "", (v) => { state.question = v; drawTable(); })),
    field("Status", select(unique(bps, "statusAfter"), "", (v) => { state.status = v; drawTable(); })),
    field("Risk", select(["High", "Medium", "Low"], "", (v) => { state.risk = v; drawTable(); })),
    h("div", { style: "align-self:flex-end" }, count)
  );
  drawTable();

  const sc = review.statusCounts;
  const parts = (counts) => Object.entries(counts).map(([k, v]) => ({ label: k, value: v, color: STATUS_COLORS[k] }));

  return h(
    "div",
    {},
    ...pageHead("WAR Audit", "Well-Architected review results by pillar, question and best practice."),
    notice(`Run by the coding agent with the official skill: ${review.skill}. This page presents the saved reports (${review.generatedFrom.join(", ")}). It does not run the review.`),
    h(
      "div",
      { class: "grid g3 mt mb" },
      review.pillars.map((p) =>
        h(
          "div",
          { class: "card" },
          h("div", { class: "label" }, p.prefix),
          h("h2", { style: "margin:2px 0 6px" }, p.name),
          p.reviewed
            ? h("div", {}, chip(`Score ${scoreText(p)}`, p.score >= 4 ? "c-ok" : p.score === 3 ? "c-Medium" : "c-bad"), ` ${p.bpCount} best practices, ${p.questionCount} questions`)
            : h("div", {}, chip("Not yet reviewed", "c-muted"), h("div", { class: "dim" }, "No findings are recorded for this pillar."))
        )
      )
    ),
    reviewed.length === review.pillars.length ? null : notice("Some pillars have not been reviewed. Their lack of findings is not the same as no problems.", "warn"),
    h("h2", {}, "Current status by pillar"),
    h(
      "div",
      { class: "card mb" },
      reviewed.map((p) => h("div", { class: "mb" }, h("div", { class: "label" }, `${p.name} (${p.bpCount})`), stacked(parts(sc.byPillar[p.name]))))
    ),
    h("h2", {}, "Security: before and after the fix (52 best practices)"),
    h("div", { class: "card mb" }, h("div", { class: "label" }, "Before"), stacked(parts(sc.before)), h("div", { class: "label mt" }, "After (full second run)"), stacked(parts(sc.after)), h("p", { class: "dim" }, "The other five pillars were reviewed once, so they have no before.")),
    h("h2", {}, "Questions"),
    h(
      "div",
      { class: "card mb scroll" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["Question", "Pillar", "Title", "Status", "Risk"].map((t) => h("th", {}, t)))),
        h("tbody", {}, review.questions.map((q) => h("tr", {}, h("td", { class: "mono nowrap" }, q.id), h("td", {}, q.pillar), h("td", {}, q.title), h("td", {}, statusChip(q.status)), h("td", {}, q.risk && q.risk !== "n/a" ? chip(q.risk, `c-${q.risk}`) : chip("n/a", "c-muted")))))
      )
    ),
    h("h2", {}, "Best practice ledger"),
    h("div", { class: "card" }, controls, tableHost),
    h("p", { class: "dim" }, "'Cannot Determine' means the repository does not show the evidence (for example account-level controls or team practices). It is not a pass.")
  );
}
