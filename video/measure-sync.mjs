// Measures how far the recorded picture drifts from the wall-clock scene marks, by finding the big visual changes
// (route changes) in the video. Prints, per scene, the mark, the detected visual change and the offset between them.
// Usage: node measure-sync.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const out = path.join(here, "out");
const { marks } = JSON.parse(fs.readFileSync(path.join(out, "marks.json"), "utf8"));
const ids = Object.keys(marks);

const scoresFile = path.join(out, "scene-scores.txt");
// Run inside the output folder with a plain relative filename: a Windows drive-letter colon breaks ffmpeg filter arguments.
const r = spawnSync(ffmpeg, ["-y", "-i", "picture.mp4", "-vf", "select='gt(scene,0.06)',metadata=print:file=scene-scores.txt", "-an", "-f", "null", "-"], { encoding: "utf8", cwd: out });
if (r.status !== 0) throw new Error("ffmpeg failed: " + (r.stderr || "").split("\n").slice(-5).join("\n"));

const lines = fs.readFileSync(scoresFile, "utf8").split(/\r?\n/);
const events = [];
let t = null;
for (const l of lines) {
  const a = l.match(/pts_time:([\d.]+)/);
  if (a) t = Number(a[1]);
  const b = l.match(/lavfi\.scene_score=([\d.]+)/);
  if (b && t !== null) events.push({ t, score: Number(b[1]) });
}
console.log(`${events.length} visual changes above the threshold`);

// Every scene after the first starts by switching route, which is one large visual change. Take the first change soon after the mark.
// A tight window is used on purpose: in sync, the change lands within a fraction of a second after the mark.
const result = {};
for (let i = 1; i < ids.length; i++) {
  const id = ids[i];
  const m = marks[id];
  const inWin = events.filter((e) => e.t >= m - 1.5 && e.t <= m + 2.5 && e.score >= 0.09);
  const best = inWin.sort((x, y) => x.t - y.t)[0];
  result[id] = best ? { mark: m, detected: best.t, offset: Number((best.t - m).toFixed(2)), score: Number(best.score.toFixed(2)) } : { mark: m, detected: null };
}
for (const [id, r] of Object.entries(result)) console.log(`${id.padEnd(8)} mark ${String(r.mark.toFixed(1)).padStart(6)}  detected ${r.detected === null ? "none" : r.detected.toFixed(2).padStart(7)}  offset ${r.offset ?? "n/a"}  score ${r.score ?? ""}`);
fs.writeFileSync(path.join(out, "sync.json"), JSON.stringify(result, null, 2));
