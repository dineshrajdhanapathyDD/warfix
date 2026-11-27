// Pure data helpers. No DOM access, so they run under node:test.

export function filterFindings(findings, f = {}) {
  return findings.filter(
    (x) =>
      (!f.severity || x.severity === f.severity) &&
      (!f.pillar || x.pillar === f.pillar) &&
      (!f.status || x.status === f.status) &&
      (!f.resourceType || x.resourceType === f.resourceType)
  );
}

export function filterBps(bps, f = {}) {
  return bps.filter(
    (x) =>
      (!f.pillar || x.pillar === f.pillar) &&
      (!f.question || x.question === f.question) &&
      (!f.status || x.statusAfter === f.status || x.status === f.status) &&
      (!f.risk || x.risk === f.risk)
  );
}

export function unique(list, key) {
  return [...new Set(list.map((x) => x[key]).filter(Boolean))].sort();
}

export function countBy(list, key) {
  const out = {};
  for (const x of list) out[x[key]] = (out[x[key]] ?? 0) + 1;
  return out;
}

export function remediationProgress(findings) {
  const total = findings.length;
  const verified = findings.filter((f) => f.status === "Verified").length;
  return { total, verified, open: total - verified, percent: total === 0 ? 0 : Math.round((verified / total) * 100) };
}

export function severityRank(s) {
  return { Critical: 0, High: 1, Medium: 2, Low: 3 }[s] ?? 9;
}

export function sortFindings(findings) {
  return [...findings].sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || a.id.localeCompare(b.id));
}
