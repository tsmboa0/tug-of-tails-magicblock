// Re-times the karaoke words of line clips whose audio changed (re-voiced), against the audio as it is now.
// The words stay the same; only when each one is said is measured again (Whisper, locally: no credits).
// A clip counts as changed when its file differs from the copy in a reference folder (the previous build).
// Run: pnpm --filter @tug/server exec tsx ../../commentary/retime-captions.ts <reference commentary dir>
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import * as pcm from "./voice/pcm.ts";
import { timeWords, transcribeWords } from "./voice/check.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIR = path.join(ROOT, "apps/web/public/commentary");
const REF = process.argv[2];
if (!REF || !fs.existsSync(REF)) throw new Error("usage: retime-captions.ts <reference commentary dir>");
const file = path.join(DIR, "captions.json");
const caps = JSON.parse(fs.readFileSync(file, "utf8")) as { v: number; clips: Record<string, [string, number, number][]> };
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")) as { clips: Record<string, number[]> };
const hash = (f: string) => createHash("sha1").update(fs.readFileSync(f)).digest("hex");

const changed = Object.keys(manifest.clips).filter((id) => {
  if (id.startsWith("n")) return false; // name clips: one word spanning the clip, nothing to time
  const ref = path.join(REF, `${id}.m4a`);
  return fs.existsSync(ref) && hash(ref) !== hash(path.join(DIR, `${id}.m4a`));
});
console.log(`line clips with new audio: ${changed.length}`);
if (!changed.length) process.exit(0);
const work = path.join(ROOT, "commentary/out/retime");
fs.mkdirSync(work, { recursive: true });
const audio = changed.map((id) => ({ id, pcm: pcm.decode(path.join(DIR, `${id}.m4a`)) }));
const heard = transcribeWords(audio, work);
let done = 0;
for (const { id, pcm: x } of audio) {
  const script = (caps.clips[id] ?? []).map((w) => w[0]);
  if (!script.length) continue;
  caps.clips[id] = timeWords(script, heard[id], Math.round(pcm.seconds(x) * 1000));
  done++;
}
fs.writeFileSync(file, JSON.stringify(caps));
console.log(`re-timed ${done} clips`);
