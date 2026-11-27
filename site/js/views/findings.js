import { h, clear } from "../lib/dom.js";
import { callLive } from "../lib/api.js";
import { chip, sevChip, statusChip, evidenceTag, select, field, empty, notice, loading, pageHead } from "../lib/ui.js";
import { filterFindings, unique, sortFindings } from "../lib/filters.js";

export function findings(ctx) {
  const { findings: data } = ctx.data;
  const all = sortFindings(data.findings);
  const state = { severity: "", pillar: "", status: "", resourceType: "" };
  let selectedId = all[0]?.id ?? null;
  const listHost = h("div", { class: "scroll" });
  const detailHost = h("div", { class: "card" });

  function drawList() {
    const rows = filterFindings(all, state);
    clear(listHost);
    if (rows.length === 0) {
      listHost.append(empty("No findings match these filters."));
      return;
    }
    listHost.append(
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["ID", "Severity", "Finding", "Resource", "Status"].map((t) => h("th", {}, t)))),
        h(
          "tbody",
          {},
          rows.map((f) =>
            h(
              "tr",
              { class: `click ${f.id === selectedId ? "sel" : ""}`, tabindex: "0", onclick: () => select_(f.id), onkeydown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), select_(f.id)) },
              h("td", { class: "mono nowrap" }, f.id),
              h("td", {}, sevChip(f.severity)),
              h("td", {}, f.title),
              h("td", {}, f.resource),
              h("td", {}, statusChip(f.status))
            )
          )
        )
      )
    );
  }

  function select_(id) {
    selectedId = id;
    drawList();
    drawDetail();
  }

  function drawDetail() {
    clear(detailHost);
    const f = all.find((x) => x.id === selectedId);
    if (!f) {
      detailHost.append(empty("Select a finding."));
      return;
    }
    const rem = data.remediations.find((r) => r.findingId === f.id);
    const aiHost = h("div", {});
    const aiBtn = h(
      "button",
      {
        class: "btn ghost",
        disabled: !ctx.config.liveApiUrl,
        onclick: async () => {
          clear(aiHost).append(loading("Asking the model"));
          try {
            const res = await callLive(ctx.config, "/explain", { method: "POST", body: { findingId: f.id } });
            ctx.lastExplain = { state: "ok", at: new Date().toISOString() };
            clear(aiHost).append(
              h(
                "div",
                { class: "ai-box" },
                h("div", {}, chip("AI-generated", "c-info"), " ", chip("not verified evidence", "c-muted")),
                h("p", {}, h("strong", {}, "Summary: "), res.explanation.summary),
                h("p", {}, h("strong", {}, "Why it matters: "), res.explanation.why_it_matters),
                h("p", {}, h("strong", {}, "Next step: "), res.explanation.next_step),
                h("div", { class: "dim" }, `${res.modelId}. ${res.disclaimer}`)
              )
            );
          } catch (e) {
            ctx.lastExplain = { state: "bad", at: new Date().toISOString() };
            clear(aiHost).append(notice(e.message, "err"));
          }
        },
      },
      "Explain with AI"
    );

    detailHost.append(
      h("div", { class: "label" }, `${f.id} · ${f.pillar}`),
      h("h2", { style: "margin:2px 0 8px" }, f.title, " ", sevChip(f.severity)),
      h("p", {}, f.description),
      h("div", { class: "label" }, "Best practices"),
      h("p", {}, f.bps.map((b) => h("span", {}, chip(b, "c-info"), " "))),
      h("div", { class: "label" }, "Affected resource"),
      h("p", {}, f.resource),
      h("div", { class: "label" }, "Evidence"),
      ...f.evidence.map((e) => h("div", { class: "check" }, evidenceTag(e.tag), h("div", {}, h("div", { class: "mono" }, e.file + (e.lines ? `:${e.lines}` : "")), h("div", { class: "dim" }, e.note)))),
      h("div", { class: "label mt" }, "Potential impact"),
      h("p", {}, f.impact),
      h("div", { class: "label" }, "Recommended remediation"),
      h("p", {}, f.recommendation),
      f.resolution ? h("div", {}, h("div", { class: "label" }, "Resolution"), h("p", {}, f.resolution)) : null,
      h("div", { class: "label" }, "Remediation status"),
      h("p", {}, statusChip(f.status), rem ? h("span", {}, " ", h("a", { href: "#/remediation" }, "See remediation history")) : " No remediation started."),
      rem ? h("div", {}, h("div", { class: "label" }, "Remediation history"), rem.stages.map((s) => h("div", { class: "check" }, chip(s.stage, "c-ok"), h("span", { class: "dim" }, s.detail)))) : null,
      h("div", { class: "mt" }, aiBtn, ctx.config.liveApiUrl ? null : h("span", { class: "dim" }, " The AI assistant needs the live API, which is not deployed for this site.")),
      aiHost
    );
  }

  const controls = h(
    "div",
    { class: "filters" },
    field("Severity", select(["Critical", "High", "Medium", "Low"], "", (v) => { state.severity = v; drawList(); })),
    field("Pillar", select(unique(all, "pillar"), "", (v) => { state.pillar = v; drawList(); })),
    field("Status", select(unique(all, "status"), "", (v) => { state.status = v; drawList(); })),
    field("Resource type", select(unique(all, "resourceType"), "", (v) => { state.resourceType = v; drawList(); }))
  );
  drawList();
  drawDetail();

  return h(
    "div",
    {},
    ...pageHead("Findings", "Every finding comes from the saved Security pillar review. Other pillars have not been reviewed."),
    h("div", { class: "card mb" }, controls, listHost),
    detailHost
  );
}
