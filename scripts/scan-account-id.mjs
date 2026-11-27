// Scans the repository working tree and (optionally) the deployed site for an AWS account id.
// Usage: node scripts/scan-account-id.mjs <12-digit-account-id> [https://site-origin]
// The id is passed on the command line so it is never stored in the repository.
import fs from "node:fs";
import path from "node:path";

const id = process.argv[2];
const site = process.argv[3];
if (!/^\d{12}$/.test(id ?? "")) {
  console.error("Usage: node scripts/scan-account-id.mjs <12-digit-account-id> [site-origin]");
  process.exit(2);
}

const root = process.cwd();
const skipDirs = new Set(["node_modules", "cdk.out", ".git", ".playwright-mcp"]);
const textExt = new Set([".ts", ".js", ".mjs", ".cjs", ".json", ".md", ".txt", ".html", ".css", ".yml", ".yaml", ".ps1"]);
const hits = [];
let scanned = 0;
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!skipDirs.has(e.name)) walk(p);
    } else if (textExt.has(path.extname(e.name))) {
      scanned++;
      if (fs.readFileSync(p, "utf8").includes(id)) hits.push(path.relative(root, p));
    }
  }
})(root);
console.log(`working tree: ${scanned} text files scanned, ${hits.length} contain the id${hits.length ? ": " + hits.join(", ") : ""}`);

let siteHits = 0;
if (site) {
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (textExt.has(path.extname(e.name)) && e.name !== "package.json") files.push(path.relative(path.join(root, "site"), p).split(path.sep).join("/"));
    }
  })(path.join(root, "site"));
  const bad = [];
  for (const f of files) {
    const res = await fetch(`${site.replace(/\/$/, "")}/${f}?scan=${Date.now()}`);
    if (!res.ok) {
      bad.push(`${f} (HTTP ${res.status})`);
      continue;
    }
    if ((await res.text()).includes(id)) siteHits++;
  }
  console.log(`deployed site: ${files.length} text files fetched, ${siteHits} contain the id${bad.length ? "; fetch problems: " + bad.join(", ") : ""}`);
}
process.exit(hits.length || siteHits ? 1 : 0);
