// Rebuilds the captions of every coin-name clip (each shows its ticker: "$ZRO!", "$PENGU…") and turns coins
// written in capitals inside lines into tickers, straight in apps/web/public/commentary/captions.json.
// No voicing and no listening: a name clip is the name alone, so its one word spans the clip.
// Run: pnpm --filter @tug/server exec tsx ../../commentary/name-captions.ts
import fs from "node:fs";
import path from "node:path";
import { COIN_NAMES, coinLead, nameClip, tickerWord } from "../apps/web/src/commentary/names.ts";
import type { Tone, Who } from "../apps/web/src/commentary/types.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIR = path.join(ROOT, "apps/web/public/commentary");
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")) as { clips: Record<string, number[]> };
const file = path.join(DIR, "captions.json");
const caps = JSON.parse(fs.readFileSync(file, "utf8")) as { v: number; clips: Record<string, [string, number, number][]> };

let names = 0;
for (const [id, n] of Object.entries(COIN_NAMES))
  for (const who of ["rick", "val"] as Who[])
    for (const tone of ["hype", "down", "calm"] as Tone[]) {
      const clip = nameClip(who, tone, id);
      const ms = manifest.clips[clip]?.[0];
      if (!ms) continue;
      caps.clips[clip] = [[coinLead(id, tone, n.sym), 0, ms]];
      names++;
    }
let tickers = 0;
for (const [id, words] of Object.entries(caps.clips)) {
  if (id.startsWith("n")) continue;
  for (const w of words) {
    const t = tickerWord(w[0]);
    if (t !== w[0]) {
      w[0] = t;
      tickers++;
    }
  }
}
fs.writeFileSync(file, JSON.stringify(caps));
const missing = Object.keys(manifest.clips).filter((k) => !caps.clips[k]?.length);
console.log(`name captions: ${names} · tickers in lines: ${tickers} · clips still without captions: ${missing.length}`);
