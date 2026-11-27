import { h } from "../lib/dom.js";
import { notice, pageHead } from "../lib/ui.js";

const FILES = [
  ["wa-review-before.md", "Security pillar review before the fix (52 of 52 best practices), written by the coding agent with the official skill."],
  ["wa-review-after-full.md", "Full second run of the skill on the current state (52 of 52 best practices). Includes the CloudFront TLS finding."],
  ["wa-review-other-pillars.md", "First review of the other five pillars: Operational Excellence, Reliability, Performance Efficiency, Cost Optimization, Sustainability (164 of 164 best practices)."],
  ["wa-review-after.md", "Earlier targeted re-assessment of five best practices. Superseded by the full second run."],
  ["scorecard-before.json", "Command-line security test result before the fix (2 of 3)."],
  ["scorecard-after.json", "Same test after the fix (3 of 3)."],
  ["cdk-diff-before.txt", "CDK diff shown before the first deploy."],
  ["cdk-diff-after.txt", "CDK diff shown before the fix was deployed."],
  ["WRITEUP.md", "Hackathon write-up."],
];

export function reports(ctx) {
  return h(
    "div",
    {},
    ...pageHead("Reports", "Review artifacts and test evidence as saved files."),
    notice("To produce a new review, run the skill in your coding agent: “Use the Well-Architected Review skill of Agent Toolkit to review this project.” This site does not run it."),
    h(
      "div",
      { class: "card mt scroll" },
      h(
        "table",
        {},
        h("thead", {}, h("tr", {}, ["File", "What it is"].map((t) => h("th", {}, t)))),
        h("tbody", {}, FILES.map(([f, d]) => h("tr", {}, h("td", {}, h("a", { href: `artifacts/${f}` }, f)), h("td", {}, d))))
      )
    ),
    h("p", { class: "dim" }, h("a", { href: ctx.config.repoUrl }, "Repository"), ctx.config.videoUrl ? [" · ", h("a", { href: ctx.config.videoUrl }, "Video")] : " · Video: coming soon")
  );
}
