// Records the live Warfix dashboard, timed to the Polly narration, then assembles the final mp4 with ffmpeg.
// Run `node make-audio.mjs` first (it writes out/audio/*.mp3 and out/durations.json), then `node record.mjs`.
//
// Why the picture comes from Chrome's screencast and not Playwright's recordVideo: recordVideo does not keep a steady clock, so audio placed
// from wall-clock marks drifted by up to 4 seconds (measured). Every screencast frame carries its own timestamp, so the picture and the
// narration share one clock and the drift is measurable and small.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const out = path.join(here, "out");
const SITE = "https://d1jmefot0rr56l.cloudfront.net/";
const API = "https://rjgaw6tgee.execute-api.us-east-1.amazonaws.com/dev";
const REPO = "github.com/dineshrajdhanapathyDD/warfix";

const cfg = JSON.parse(fs.readFileSync(path.join(here, "narration.json"), "utf8"));
const { durations } = JSON.parse(fs.readFileSync(path.join(out, "durations.json"), "utf8"));
const GAP = 1.0; // seconds of breathing room after each scene's speech
const LEAD = 0.35; // narration starts this long after the scene's visuals

// Captions are the spoken text with the letter-spaced words written normally.
const clean = (t) => t.replace(/\bI A M\b/g, "IAM").replace(/\bA P I\b/g, "API").replace(/\bC D K\b/g, "CDK");

// ---------- warm up the live API so the recorded run is a normal fast one, not a cold start ----------
await fetch(`${API}/health`, { headers: { origin: SITE.replace(/\/$/, "") } }).catch(() => {});
await fetch(`${API}/check`, { method: "POST", headers: { origin: SITE.replace(/\/$/, ""), "content-type": "application/json" }, body: JSON.stringify({ actionId: "create-user" }) }).catch(() => {});

// ---------- in-page helpers: caption bar, cursor, highlight, end card ----------
const INIT = () => {
  // This runs before the page has a <head> or <body>, so wait for the document to be ready.
  const setup = () => {
    if (document.getElementById("__cap")) return;
    const css = document.createElement("style");
    css.textContent = `
      html { scroll-behavior: smooth; }
      body { padding-bottom: 150px !important; }
      #__cap { position: fixed; left: 0; right: 0; bottom: 0; min-height: 96px; z-index: 99998; display: flex; align-items: center; justify-content: center;
        padding: 14px 70px; background: rgba(4,8,16,.93); border-top: 2px solid #22d3ee; color: #fff; font: 600 23px/1.35 system-ui, sans-serif; text-align: center; opacity: 0; transition: opacity .25s; }
      #__cur { position: fixed; z-index: 99999; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; border: 3px solid #fff; background: rgba(34,211,238,.45);
        box-shadow: 0 0 0 2px rgba(0,0,0,.5), 0 4px 14px rgba(0,0,0,.5); pointer-events: none; transition: transform .12s; left: -60px; top: -60px; }
      #__cur.down { transform: scale(.7); background: rgba(52,211,153,.7); }
      .__spot { outline: 3px solid #22d3ee !important; outline-offset: 5px; border-radius: 10px; box-shadow: 0 0 0 7px rgba(34,211,238,.18), 0 0 28px rgba(34,211,238,.5) !important; transition: all .25s; }
      #__end { position: fixed; inset: 0; z-index: 99997; background: radial-gradient(900px 500px at 70% 0%, #14213d 0%, #070b14 65%); color: #d6deee; display: none; flex-direction: column; align-items: center; justify-content: center; text-align: center; font-family: system-ui, sans-serif; padding: 40px 80px 150px; }
      #__end h1 { font-size: 54px; margin: 0 0 6px; color: #fff; } #__end .sub { font-size: 24px; color: #8593ae; margin-bottom: 30px; }
      #__end .row { font-size: 24px; margin: 7px 0; } #__end b { color: #22d3ee; } #__end .link { font: 600 28px Consolas, monospace; color: #fff; margin-top: 26px; }
    `;
    document.head.append(css);
    const cap = Object.assign(document.createElement("div"), { id: "__cap" });
    const cur = Object.assign(document.createElement("div"), { id: "__cur" });
    const end = Object.assign(document.createElement("div"), { id: "__end" });
    document.body.append(end, cap, cur);
    document.addEventListener("mousemove", (e) => { cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px"; }, true);
    document.addEventListener("mousedown", () => cur.classList.add("down"), true);
    document.addEventListener("mouseup", () => cur.classList.remove("down"), true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
};

const browser = await chromium.launch({ headless: true, args: ["--force-device-scale-factor=1", "--hide-scrollbars"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: "en-US" });
const page = await context.newPage();

// ---------- screencast: every frame is saved with Chrome's own timestamp ----------
const framesDir = path.join(out, "frames");
fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });
const frames = [];
const cdp = await context.newCDPSession(page);
cdp.on("Page.screencastFrame", (e) => {
  const file = `frames/f${String(frames.length).padStart(6, "0")}.jpg`;
  fs.writeFileSync(path.join(out, file), Buffer.from(e.data, "base64"));
  frames.push({ ts: e.metadata.timestamp * 1000, file });
  cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 2 });

const caption = (text) => page.evaluate((t) => { const c = document.getElementById("__cap"); c.textContent = t; c.style.opacity = t ? "1" : "0"; }, text);
const spot = async (locator, ms) => {
  const el = locator.first();
  await el.evaluate((n) => n.classList.add("__spot"));
  if (ms) { await page.waitForTimeout(ms); await el.evaluate((n) => n.classList.remove("__spot")).catch(() => {}); }
};
const unspot = () => page.evaluate(() => document.querySelectorAll(".__spot").forEach((n) => n.classList.remove("__spot")));
const center = (locator) => locator.first().evaluate((n) => n.scrollIntoView({ behavior: "smooth", block: "center" }));
const top = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
const go = async (route) => { await page.evaluate((r) => { location.hash = "#/" + r; }, route); await page.waitForSelector("main h1"); await page.waitForTimeout(450); await top(); };
async function moveTo(locator) {
  const box = await locator.first().boundingBox();
  if (box) await page.mouse.move(box.x + Math.min(box.width / 2, 220), box.y + box.height / 2, { steps: 28 });
}
async function click(locator) {
  await locator.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await moveTo(locator);
  await page.waitForTimeout(250);
  await locator.first().click();
}

// ---------- load the page and wait for real content ----------
await page.addInitScript(INIT);
await page.goto(SITE + "?video=1#/dashboard", { waitUntil: "networkidle" });
await page.waitForSelector(".card.hero");
await page.waitForFunction(() => document.querySelector("#topbar")?.innerText.includes("API healthy"), null, { timeout: 20000 }).catch(() => console.warn("health pill did not turn green"));
await page.mouse.move(640, 360);
await page.waitForTimeout(800);
const tReady = Date.now(); // video time zero. Everything before is trimmed.
const marks = {};

async function runScene(id, actions) {
  const text = clean(cfg.scenes.find((s) => s.id === id).text);
  const dur = durations[id];
  marks[id] = (Date.now() - tReady) / 1000;
  const sentences = text.split(/(?<=[.!?])\s+/);
  const total = sentences.reduce((a, s) => a + s.length, 0);
  const t0 = Date.now();
  const captions = (async () => {
    await page.waitForTimeout(LEAD * 1000);
    for (const s of sentences) {
      await caption(s);
      await page.waitForTimeout((s.length / total) * dur * 1000);
    }
  })();
  const acts = actions().catch((e) => console.warn(`  scene ${id}: action problem: ${e.message.split("\n")[0]}`));
  await Promise.all([captions, acts]);
  const left = (dur + GAP + LEAD) * 1000 - (Date.now() - t0);
  if (left > 0) await page.waitForTimeout(left);
  else console.warn(`  scene ${id}: actions ran ${(-left / 1000).toFixed(1)}s longer than the speech`);
  await unspot();
  console.log(`scene ${id.padEnd(8)} start ${marks[id].toFixed(1)}s, speech ${dur}s`);
}

// ---------- the scenes ----------
await runScene("intro", async () => {
  await page.waitForTimeout(900);
  await spot(page.locator(".card.hero"), 4500);
  await center(page.locator(".grid.g4").first());
  await spot(page.locator(".grid.g4"), 3500);
});

await runScene("skill", async () => {
  await go("audit");
  await spot(page.locator(".notice").first(), 3800);
  await spot(page.locator(".grid.g3").first(), 4200);
  await center(page.getByText("Current status by pillar"));
  await spot(page.getByText("Current status by pillar").locator("xpath=following-sibling::*[1]"), 3000);
});

await runScene("finding", async () => {
  await go("findings");
  const h1 = page.locator("tbody tr").first();
  await click(h1);
  await page.waitForTimeout(500);
  await spot(h1, 1800);
  await center(page.getByText("Best practices", { exact: true }));
  await spot(page.getByText("Best practices", { exact: true }).locator("xpath=following-sibling::p[1]"), 3500);
  await center(page.getByText("lib/warfix-stack.ts:69-79"));
  await spot(page.getByText("lib/warfix-stack.ts:69-79"), 5000);
});

await runScene("before", async () => {
  await go("dashboard");
  await page.waitForTimeout(500);
  await spot(page.locator(".cmp .col.before").first(), 7000);
});

await runScene("fix", async () => {
  await go("remediation");
  await spot(page.locator(".steps").first(), 4500);
  await center(page.getByText("Why this improves security").first());
  await spot(page.getByText("Why this improves security").first().locator("xpath=following-sibling::p[1]"), 4500);
  await center(page.getByText("Files changed").first());
  await spot(page.getByText("Files changed").first().locator("xpath=following-sibling::p[1]"), 2500);
});

await runScene("after", async () => {
  await go("dashboard");
  await page.waitForTimeout(400);
  await spot(page.locator(".cmp .col.after").first(), 6500);
});

await runScene("live", async () => {
  await go("replay");
  await page.waitForTimeout(700);
  const btn = page.getByRole("button", { name: /Replay full suite/ });
  await click(btn);
  await page.waitForSelector("text=Escalation paths open after", { timeout: 45000 });
  await page.waitForTimeout(300);
  await center(page.locator(".grid.g3.mb").first());
  await spot(page.locator(".grid.g3.mb").first(), 4500);
  await center(page.locator("#live-out table").first());
});

await runScene("more", async () => {
  await go("remediation");
  await page.waitForTimeout(500);
  await center(page.locator(".card.hero").nth(1));
  await spot(page.locator(".card.hero").nth(1), 2000);
  await center(page.locator(".card.hero").nth(2));
  await spot(page.locator(".card.hero").nth(2), 2000);
});

await runScene("close", async () => {
  await go("dashboard");
  // The end card appears only for the last two sentences ("The code and the reports are linked below. Thanks for watching.").
  await page.waitForTimeout(7200);
  await page.evaluate(([repo, site]) => {
    const e = document.getElementById("__end");
    e.innerHTML = `<h1>Warfix</h1><div class="sub">The review found it. A test proved it. One change closed it.</div>
      <div class="row">Reviewed with the <b>Agent Toolkit Well-Architected Review skill</b></div>
      <div class="row">Fix: scoped deploy role + permissions boundary</div>
      <div class="row">Result: <b>2/3 → 3/3</b> real attack test, <b>8 of 8 → 0 of 8</b> open escalation paths</div>
      <div class="link">${repo}</div><div class="row" style="color:#8593ae;font-size:20px">${site}</div>`;
    e.style.display = "flex";
    document.getElementById("__cur").style.display = "none"; // keep the pointer off the text of the end card
  }, [REPO, SITE.replace("https://", "").replace(/\/$/, "")]);
});
await page.waitForTimeout(2200);
const tEnd = Date.now();

await cdp.send("Page.stopScreencast").catch(() => {});
await context.close();
await browser.close();

// ---------- assemble ----------
const run = (args, cwd) => {
  const r = spawnSync(ffmpeg, args, { encoding: "utf8", cwd: cwd ?? out });
  if (r.status !== 0) throw new Error("ffmpeg failed: " + (r.stderr || "").split("\n").slice(-6).join("\n"));
};

// Frames from the last one on screen at tReady up to the end, each held until the next frame arrives.
let startIdx = 0;
for (let i = 0; i < frames.length; i++) if (frames[i].ts <= tReady) startIdx = i;
const use = frames.slice(startIdx);
const gaps = use.slice(1).map((f, i) => f.ts - use[i].ts).sort((a, b) => a - b);
console.log(`frames used: ${use.length}, median gap ${gaps[Math.floor(gaps.length / 2)]?.toFixed(0)} ms, longest gap ${gaps[gaps.length - 1]?.toFixed(0)} ms`);
const list = [];
for (let i = 0; i < use.length; i++) {
  const t = Math.max(use[i].ts, tReady);
  const next = i + 1 < use.length ? use[i + 1].ts : tEnd;
  list.push(`file '${use[i].file}'`, `duration ${Math.max(0.001, (next - t) / 1000).toFixed(4)}`);
}
list.push(`file '${use[use.length - 1].file}'`); // the concat demuxer ignores the duration of the last entry
fs.writeFileSync(path.join(out, "frames.txt"), list.join("\n"));
const picture = path.join(out, "picture.mp4");
run(["-y", "-f", "concat", "-safe", "0", "-i", "frames.txt", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-an", "picture.mp4"]);

const ids = cfg.scenes.map((s) => s.id);
const inputs = ids.flatMap((id) => ["-i", path.join("audio", `${id}.mp3`)]);
const delays = ids.map((id, i) => `[${i}:a]adelay=${Math.round((marks[id] + LEAD) * 1000)}|${Math.round((marks[id] + LEAD) * 1000)}[a${i}]`);
const mix = ids.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${ids.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`;
run(["-y", ...inputs, "-filter_complex", delays.join(";") + ";" + mix, "-map", "[aout]", "-c:a", "aac", "-b:a", "160k", "narration.m4a"]);
run(["-y", "-i", "picture.mp4", "-i", "narration.m4a", "-c:v", "copy", "-c:a", "copy", "-movflags", "+faststart", "warfix-demo.mp4"]);
fs.rmSync(framesDir, { recursive: true, force: true }); // thousands of JPEGs; the mp4 is the product

// ---------- captions file (for the YouTube caption upload) ----------
const ts = (s) => { const ms = Math.round(s * 1000); const p = (n, w = 2) => String(n).padStart(w, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
let srt = "";
let n = 1;
for (const id of ids) {
  const text = clean(cfg.scenes.find((s) => s.id === id).text);
  const sentences = text.split(/(?<=[.!?])\s+/);
  const total = sentences.reduce((a, s) => a + s.length, 0);
  let t = marks[id] + LEAD;
  for (const s of sentences) {
    const d = (s.length / total) * durations[id];
    srt += `${n++}\n${ts(t)} --> ${ts(t + d)}\n${s}\n\n`;
    t += d;
  }
}
fs.writeFileSync(path.join(out, "warfix-demo.srt"), srt);
fs.writeFileSync(path.join(out, "marks.json"), JSON.stringify({ marks, lead: LEAD, gap: GAP, totalSeconds: (tEnd - tReady) / 1000 }, null, 2));
console.log("done:", path.join(out, "warfix-demo.mp4"), `(${((tEnd - tReady) / 1000).toFixed(1)} s)`);
