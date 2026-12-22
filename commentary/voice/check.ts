// The automatic checks on every clip: what a speech-to-text model hears, against the script.
// Shared by the voice test and the full generation.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as pcm from "./pcm.ts";

const STT = path.join(path.dirname(new URL(import.meta.url).pathname), "stt.py");

/** Transcribes clips with the local Whisper model; each gets 0.3 s of silence either side. */
export function transcribe(clips: { id: string; pcm: Float32Array }[], work: string): Record<string, string> {
  fs.mkdirSync(work, { recursive: true });
  const pad = pcm.silence(300);
  const list = clips.map((c, i) => {
    const wav = path.join(work, `stt-${i}.wav`);
    pcm.encode(pcm.join([{ pcm: pad, gap: 0 }, { pcm: c.pcm, gap: 0 }, { pcm: pad, gap: 0 }]).pcm, wav);
    return { id: c.id, wav };
  });
  const inFile = path.join(work, "stt-in.json");
  const outFile = path.join(work, "stt-out.json");
  fs.writeFileSync(inFile, JSON.stringify(list));
  const r = spawnSync("python3", [STT, inFile, outFile], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("speech-to-text failed");
  return JSON.parse(fs.readFileSync(outFile, "utf8"));
}

export function lev(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}
export const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const sim = (a: string, b: string) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

/** Lines pass at this score or above. */
export const LINE_OK = 0.85;
/** Names below this are flagged for a listen (Whisper often spells an unusual name its own way). */
export const NAME_OK = 0.6;

/**
 * How close what was heard is to the script, letter by letter (so "meme coins" matches "memecoins"); a laugh the
 * line asked for doesn't count against it.
 */
export function lineScore(expect: string, got: string, laughs: boolean): number {
  const g = laughs ? got.replace(/\b(?:ha)+h?\b|\bhe(?:h|he)\b/gi, " ") : got;
  return sim(letters(expect), letters(g));
}

/** How close what was heard is to any accepted form of a name (1 = identical letters). Numbers count as words,
 *  so "Team 12" heard as "Team twelve" (or the other way round) is a match. */
export function nameScore(forms: string[], got: string): number {
  const g = letters(spell(got));
  return Math.max(...forms.filter(Boolean).map((f) => sim(letters(spell(f)), g)));
}

// ───────────────────────────────────────────── word timings, for the karaoke captions
export type Heard = { text: string; words: [string, number, number][] };
/** Seconds of silence `transcribe` puts before each clip. */
export const PAD_S = 0.3;

/** Like `transcribe`, with when each word was said (seconds, padding included). */
export function transcribeWords(clips: { id: string; pcm: Float32Array }[], work: string): Record<string, Heard> {
  const prev = process.env.STT_WORDS;
  process.env.STT_WORDS = "1";
  try {
    return transcribe(clips, work) as unknown as Record<string, Heard>;
  } finally {
    if (prev === undefined) delete process.env.STT_WORDS;
    else process.env.STT_WORDS = prev;
  }
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** Whisper writes numbers as digits ("30"); the script spells them ("Thirty"). Letters only, up to 999. */
function spell(w: string) {
  const under100 = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ONES[n % 10] : ""));
  return w.replace(/\d+/g, (d) => {
    const n = Number(d);
    if (n < 100) return under100(n);
    if (n < 1000) return `${ONES[Math.floor(n / 100)]}hundred${n % 100 ? under100(n % 100) : ""}`;
    return d;
  });
}

/** Even timing by length, with a beat after punctuation: the fallback when Whisper heard something else. */
function evenly(script: string[], durMs: number): [string, number, number][] {
  const weight = script.map((w) => letters(w).length + 1 + (/[.!?…,]$/.test(w) ? 3 : 0));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  let t = 0;
  return script.map((w, i) => {
    const s = (t / total) * durMs;
    t += weight[i];
    return [w, Math.round(s), Math.round((t / total) * durMs)];
  });
}

/**
 * When each word of the script is said in a clip (ms from its start). The script's letters are lined up with what
 * Whisper heard, letter by letter, so "meme coins" still matches "memecoins" and "30" matches "Thirty"; a word
 * takes the times of the letters it matched. Too poor a match falls back to even timing.
 */
export function timeWords(script: string[], heard: Heard | undefined, durMs: number): [string, number, number][] {
  const sChars: string[] = [];
  const sWord: number[] = [];
  script.forEach((w, i) => {
    for (const ch of letters(spell(w))) {
      sChars.push(ch);
      sWord.push(i);
    }
  });
  const hChars: string[] = [];
  const hTime: [number, number][] = [];
  for (const [w, s0, e0] of heard?.words ?? []) {
    const lw = letters(spell(w));
    const s = (s0 - PAD_S) * 1000;
    const e = (e0 - PAD_S) * 1000;
    for (let k = 0; k < lw.length; k++) {
      hChars.push(lw[k]);
      hTime.push([s + ((e - s) * k) / lw.length, s + ((e - s) * (k + 1)) / lw.length]);
    }
  }
  const n = sChars.length;
  const m = hChars.length;
  if (!n || !m) return evenly(script, durMs);
  // edit-distance alignment of the two letter sequences
  const D: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = 0; i <= n; i++) D[i][0] = i;
  for (let j = 0; j <= m; j++) D[0][j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (sChars[i - 1] === hChars[j - 1] ? 0 : 1));
  if (D[n][m] > 0.45 * Math.max(n, m)) return evenly(script, durMs);
  const start = new Array<number>(script.length).fill(NaN);
  const end = new Array<number>(script.length).fill(NaN);
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const same = sChars[i - 1] === hChars[j - 1];
    if (D[i][j] === D[i - 1][j - 1] + (same ? 0 : 1)) {
      const w = sWord[i - 1];
      const [a, b] = hTime[j - 1];
      start[w] = Number.isNaN(start[w]) ? a : Math.min(start[w], a);
      end[w] = Number.isNaN(end[w]) ? b : Math.max(end[w], b);
      i--;
      j--;
    } else if (D[i][j] === D[i - 1][j] + 1) i--;
    else j--;
  }
  // words Whisper missed share the gap between their neighbours; times only move forward
  const out: [string, number, number][] = [];
  for (let i = 0; i < script.length; i++) {
    let s = start[i];
    let e = end[i];
    if (Number.isNaN(s)) {
      const prevEnd = i ? out[i - 1][2] : 0;
      let k = i + 1;
      while (k < script.length && Number.isNaN(start[k])) k++;
      const nextStart = k < script.length ? start[k] : durMs;
      const span = Math.max(0, nextStart - prevEnd) / (k - i);
      s = prevEnd;
      e = prevEnd + span;
    }
    s = Math.max(s, i ? out[i - 1][1] + 40 : 0);
    e = Math.max(e, s + 60);
    out.push([script[i], Math.round(Math.min(s, durMs)), Math.round(Math.min(e, durMs))]);
  }
  return out;
}
