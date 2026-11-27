import { h } from "../lib/dom.js";
import { chip, notice, pageHead } from "../lib/ui.js";

const SVG = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function box(svg, x, y, w, label, sub, color) {
  svg.append(s("rect", { x, y, width: w, height: 54, rx: 10, fill: "#101a2e", stroke: color, "stroke-width": 1.5 }));
  svg.append(s("text", { x: x + w / 2, y: y + 24, "text-anchor": "middle", "font-weight": 600 }, label));
  svg.append(s("text", { x: x + w / 2, y: y + 41, "text-anchor": "middle", style: "fill:#8593ae;font-size:11px" }, sub));
}
function arrow(svg, x1, y1, x2, y2) {
  svg.append(s("line", { x1, y1, x2, y2, stroke: "#4c8dff", "stroke-width": 1.5, "marker-end": "url(#a)" }));
}

function diagram(deployedStacks) {
  const hasLive = deployedStacks.includes("warfix-dev-live");
  const hasSite = deployedStacks.includes("warfix-dev-site");
  const svg = s("svg", { viewBox: "0 0 900 330", width: "100%", role: "img", "aria-label": "Deployed architecture: only services that exist in the deployed stacks" });
  const defs = s("defs");
  const m = s("marker", { id: "a", markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: "auto" });
  m.append(s("path", { d: "M0,0 L8,4 L0,8 z", fill: "#4c8dff" }));
  defs.append(m);
  svg.append(defs);
  svg.append(s("text", { x: 10, y: 18, style: "fill:#8593ae;font-size:11px" }, "Deployed stacks only"));
  box(svg, 20, 130, 110, "Browser", "dashboard / API client", "#8593ae");
  if (hasSite) {
    box(svg, 190, 30, 130, "CloudFront", "warfix-dev-site", "#22d3ee");
    box(svg, 380, 30, 130, "S3 (private)", "site files, OAC", "#22d3ee");
    arrow(svg, 130, 150, 190, 65);
    arrow(svg, 320, 57, 380, 57);
  }
  box(svg, 190, 130, 130, "API Gateway", "warfix-dev-notes-api", "#4c8dff");
  box(svg, 380, 130, 130, "Lambda", "warfix-dev-notes-fn", "#4c8dff");
  box(svg, 570, 130, 130, "DynamoDB", "warfix-dev-notes", "#4c8dff");
  arrow(svg, 130, 157, 190, 157);
  arrow(svg, 320, 157, 380, 157);
  arrow(svg, 510, 157, 570, 157);
  box(svg, 380, 250, 130, "IAM roles", "function role, deploy role", "#a78bfa");
  arrow(svg, 445, 250, 445, 184);
  if (hasLive) {
    box(svg, 190, 250, 130, "Live API + Lambda", "warfix-dev-live-*", "#34d399");
    box(svg, 570, 250, 130, "Bedrock + IAM sim.", "read-only / explain", "#34d399");
    arrow(svg, 130, 170, 190, 250);
    arrow(svg, 320, 277, 380, 277);
    arrow(svg, 510, 277, 570, 277);
  }
  return svg;
}

export function architecture(ctx) {
  const a = ctx.data.architecture;
  return h(
    "div",
    {},
    ...pageHead("Architecture", "What is deployed in the account, and, separately, what is only proposed."),
    h("div", { class: "card mb" }, h("h2", {}, "Deployed"), h("p", { class: "dim" }, `Derived from the CloudFormation templates of stacks verified as deployed: ${a.deployedStacks.join(", ")} (checked ${a.verifiedAt}).`), h("div", { class: "scroll" }, diagram(a.deployedStacks))),
    h(
      "div",
      { class: "grid g2 mb" },
      a.deployed.map((d) => h("div", { class: "card" }, h("h2", {}, d.service), h("ul", { class: "dim", style: "margin:0;padding-left:18px" }, d.resources.map((r) => h("li", { class: "mono" }, r)))))
    ),
    h(
      "div",
      { class: "card" },
      h("h2", {}, chip("Proposed, not deployed", "c-muted")),
      notice("These are ideas from the review or the roadmap. None of them exists in the AWS account.", "warn"),
      h("ul", {}, a.planned.map((p) => h("li", {}, h("strong", {}, p.name), `: ${p.why}`)))
    )
  );
}
