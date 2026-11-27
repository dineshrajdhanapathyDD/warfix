// Synthesizes each narration scene with Amazon Polly and measures the real audio duration of each file.
// Usage: node make-audio.mjs        (needs AWS credentials with polly:SynthesizeSpeech)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { PollyClient, SynthesizeSpeechCommand } from "@aws-sdk/client-polly";

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static");
const cfg = JSON.parse(fs.readFileSync(path.join(here, "narration.json"), "utf8"));
const outDir = path.join(here, "out", "audio");
fs.mkdirSync(outDir, { recursive: true });

const polly = new PollyClient({ region: "us-east-1" });

/** Reads "Duration: HH:MM:SS.xx" from ffmpeg's banner output. */
function durationSeconds(file) {
  const r = spawnSync(ffmpeg, ["-i", file], { encoding: "utf8" });
  const m = (r.stderr || "").match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  if (!m) throw new Error(`Could not read the duration of ${file}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

const durations = {};
let chars = 0;
for (const s of cfg.scenes) {
  const res = await polly.send(
    new SynthesizeSpeechCommand({
      Engine: cfg.engine,
      VoiceId: cfg.voice,
      LanguageCode: cfg.languageCode,
      OutputFormat: "mp3",
      TextType: "text",
      Text: s.text,
    })
  );
  const bytes = Buffer.from(await res.AudioStream.transformToByteArray());
  const file = path.join(outDir, `${s.id}.mp3`);
  fs.writeFileSync(file, bytes);
  durations[s.id] = Number(durationSeconds(file).toFixed(2));
  chars += s.text.length;
  console.log(`${s.id.padEnd(8)} ${String(durations[s.id]).padStart(6)} s   ${s.text.length} characters`);
}
fs.writeFileSync(path.join(here, "out", "durations.json"), JSON.stringify({ voice: cfg.voice, engine: cfg.engine, durations }, null, 2));
const total = Object.values(durations).reduce((a, b) => a + b, 0);
console.log(`total speech: ${total.toFixed(1)} s, ${chars} characters sent to Polly`);
