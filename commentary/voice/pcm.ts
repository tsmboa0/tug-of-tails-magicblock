// Audio helpers for the commentary tools: decode with ffmpeg, find the speech, cut, join and master.
// Everything in between is mono float PCM at 44.1 kHz. ffmpeg only ever reads and writes files: feeding it
// through a pipe hung for good once (the pipe was never closed when the call ran inside a download's callback).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SR = 44100;
const FRAME = SR / 100; // 10 ms
export const ms = (n: number) => Math.round((n * SR) / 1000);

let scratchN = 0;
const scratch = () => path.join(os.tmpdir(), `tug-pcm-${process.pid}-${scratchN++}.f32`);
const readRaw = (file: string) => {
  const b = fs.readFileSync(file);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const writeRaw = (x: Float32Array, file: string) => fs.writeFileSync(file, Buffer.from(x.buffer, x.byteOffset, x.byteLength));
/** Raw PCM to and from disk, for caching work between runs. */
export const load = readRaw;
export const save = writeRaw;
const RAW = ["-f", "f32le", "-ar", String(SR), "-ac", "1"];

/** Runs ffmpeg with no input pipe at all; returns what it printed (loudnorm reports there). */
function ffmpeg(args: string[]): string {
  const r = spawnSync("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", maxBuffer: 1 << 24 });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(" ")}: ${r.stderr || r.error}`);
  return r.stderr;
}

export function decode(file: string): Float32Array {
  const out = scratch();
  try {
    ffmpeg(["-v", "error", "-y", "-i", file, ...RAW, out]);
    return readRaw(out);
  } finally {
    fs.rmSync(out, { force: true });
  }
}

/** Writes PCM to .wav (16-bit) or .m4a (AAC), optionally through an ffmpeg filter chain. */
export function encode(x: Float32Array, file: string, filters?: string, kbps = 96) {
  const raw = scratch();
  writeRaw(x, raw);
  try {
    const args = ["-v", "error", "-y", ...RAW, "-i", raw];
    if (filters) args.push("-af", filters, "-ar", String(SR));
    args.push(...(file.endsWith(".m4a") ? ["-c:a", "aac", "-b:a", `${kbps}k`] : ["-c:a", "pcm_s16le"]), file);
    ffmpeg(args);
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

/** Runs PCM through an ffmpeg filter chain, such as `atempo=1.08` (quicker, same pitch). */
export function filter(x: Float32Array, chain: string): Float32Array {
  const raw = scratch();
  const out = scratch();
  writeRaw(x, raw);
  try {
    ffmpeg(["-v", "error", "-y", ...RAW, "-i", raw, "-af", chain, ...RAW, out]);
    return readRaw(out);
  } finally {
    fs.rmSync(raw, { force: true });
    fs.rmSync(out, { force: true });
  }
}

/** RMS level of each 10 ms frame, in dBFS. */
export function envelope(x: Float32Array): Float32Array {
  const n = Math.ceil(x.length / FRAME);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * FRAME;
    const b = Math.min(x.length, a + FRAME);
    let s = 0;
    for (let j = a; j < b; j++) s += x[j] * x[j];
    e[i] = 10 * Math.log10(s / Math.max(1, b - a) + 1e-12);
  }
  return e;
}

const maxOf = (e: Float32Array) => e.reduce((m, v) => (v > m ? v : m), -Infinity);

/**
 * Where the sound starts and ends (samples): frames within 40 dB of the loudest one (and above −55 dBFS),
 * with a little room before (for the attack) and after (for the decay and a breath).
 */
export function soundBounds(x: Float32Array, pre = 25, post = 70): [number, number] {
  const e = envelope(x);
  const th = Math.max(maxOf(e) - 40, -55);
  let a = -1;
  let b = -1;
  for (let i = 0; i < e.length; i++) if (e[i] > th) { if (a < 0) a = i; b = i; }
  if (a < 0) return [0, 0];
  return [Math.max(0, a * FRAME - ms(pre)), Math.min(x.length, (b + 1) * FRAME + ms(post))];
}

/**
 * Where to split two turns of one take: the middle of the longest quiet stretch between `from` and `to` (seconds),
 * or the quietest moment there if nobody paused. Returns a sample index.
 */
export function quietCut(x: Float32Array, from: number, to: number): number {
  const e = envelope(x);
  const th = Math.max(maxOf(e) - 40, -55);
  const lo = Math.max(0, Math.floor(from * 100));
  const hi = Math.min(e.length - 1, Math.max(lo, Math.ceil(to * 100)));
  let best: [number, number] | null = null;
  let run = -1;
  for (let i = lo; i <= hi + 1; i++) {
    const quiet = i <= hi && e[i] < th;
    if (quiet && run < 0) run = i;
    if (!quiet && run >= 0) {
      if (!best || i - run > best[1] - best[0]) best = [run, i];
      run = -1;
    }
  }
  if (best && best[1] - best[0] >= 3) return Math.round(((best[0] + best[1]) / 2) * FRAME);
  let m = lo;
  for (let i = lo; i <= hi; i++) if (e[i] < e[m]) m = i;
  return m * FRAME;
}

/** Quiet stretches between the first and last sound (seconds); a blip under 40 ms doesn't break a stretch. */
export function pauses(x: Float32Array, minMs = 60): [number, number][] {
  const e = envelope(x);
  const th = Math.max(maxOf(e) - 40, -55);
  let first = -1;
  let last = -1;
  for (let i = 0; i < e.length; i++) if (e[i] > th) { if (first < 0) first = i; last = i; }
  const runs: [number, number][] = [];
  let r = -1;
  for (let i = first; i <= last + 1; i++) {
    const quiet = i <= last && e[i] <= th;
    if (quiet && r < 0) r = i;
    if (!quiet && r >= 0) {
      const prev = runs[runs.length - 1];
      if (prev && r - prev[1] < 4) prev[1] = i;
      else runs.push([r, i]);
      r = -1;
    }
  }
  return runs.filter(([a, b]) => (b - a) * 10 >= minMs).map(([a, b]) => [a / 100, b / 100]);
}

/** Split points (samples) for a take of `n` separate short utterances: the middles of its n − 1 longest pauses. */
export function splitAtPauses(x: Float32Array, n: number): number[] {
  const p = pauses(x)
    .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
    .slice(0, n - 1);
  if (p.length < n - 1) throw new Error(`found ${p.length} pauses, need ${n - 1}`);
  return p.sort((a, b) => a[0] - b[0]).map(([a, b]) => Math.round(((a + b) / 2) * SR));
}

export function fade(x: Float32Array, inMs = 5, outMs = 20): Float32Array {
  const y = x.slice();
  const a = Math.min(y.length, ms(inMs));
  const b = Math.min(y.length, ms(outMs));
  for (let i = 0; i < a; i++) y[i] *= i / a;
  for (let i = 0; i < b; i++) y[y.length - 1 - i] *= i / b;
  return y;
}

/** Trims to the speech (keeping a breath) and fades the ends. */
export function trim(x: Float32Array): Float32Array {
  const [a, b] = soundBounds(x);
  return fade(x.subarray(a, b));
}

/** Cuts a line off part-way, at the quietest moment near `at` (0–1), with the game's 80 ms fade. */
export function cutOff(x: Float32Array, at: number, fadeMs = 80): Float32Array {
  const e = envelope(x);
  const lo = Math.floor(e.length * Math.max(0, at - 0.06));
  const hi = Math.ceil(e.length * Math.min(1, at + 0.06));
  let best = lo;
  for (let i = lo; i < hi; i++) if (e[i] < e[best]) best = i;
  const end = Math.min(x.length, best * FRAME + ms(fadeMs));
  const y = x.slice(0, end);
  const n = Math.min(y.length, ms(fadeMs));
  for (let i = 0; i < n; i++) y[y.length - 1 - i] *= i / n;
  return y;
}

/** Joins parts, each starting `gap` ms after the previous one ends (negative overlaps). */
export function join(parts: { pcm: Float32Array; gap: number }[]): { pcm: Float32Array; starts: number[] } {
  const starts: number[] = [];
  let end = 0;
  for (const [i, p] of parts.entries()) {
    const s = i === 0 ? 0 : Math.max(0, end + ms(p.gap));
    starts.push(s);
    end = s + p.pcm.length;
  }
  const out = new Float32Array(Math.max(1, ...parts.map((p, i) => starts[i] + p.pcm.length)));
  parts.forEach((p, i) => out.set(p.pcm.map((v, j) => v + out[starts[i] + j]), starts[i]));
  return { pcm: out, starts };
}

export const silence = (n: number) => new Float32Array(ms(n));

/** Scales to a peak level (dBFS): for clips too short to measure loudness on. */
export function peakTo(x: Float32Array, db = -3): Float32Array {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  const g = p > 0 ? 10 ** (db / 20) / p : 1;
  return x.map((v) => v * g);
}

/** The broadcast chain: cut the rumble, gentle compression and de-essing. */
export const CHAIN = "highpass=f=70,acompressor=threshold=-20dB:ratio=2.5:attack=5:release=80,deesser=i=0.3";

/** Measures loudness through the chain (ffmpeg loudnorm, first pass). */
export function measure(file: string, target = -18): Record<string, string> {
  const s = ffmpeg(["-hide_banner", "-nostdin", "-i", file, "-af", `${CHAIN},loudnorm=I=${target}:TP=-2:LRA=11:print_format=json`, "-f", "null", "-"]);
  return JSON.parse(s.slice(s.lastIndexOf("{"), s.lastIndexOf("}") + 1));
}

/** Masters a file to the target loudness (two-pass loudnorm, linear) with peaks no higher than −2 dB. */
export function master(inWav: string, outFile: string, target = -18) {
  const m = measure(inWav, target);
  const ln = `loudnorm=I=${target}:TP=-2:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const args = ["-v", "error", "-y", "-nostdin", "-i", inWav, "-af", `${CHAIN},${ln}`, "-ar", String(SR), "-ac", "1"];
  args.push(...(outFile.endsWith(".m4a") ? ["-c:a", "aac", "-b:a", "96k"] : ["-c:a", "pcm_s16le"]), outFile);
  ffmpeg(args);
  return { lufsIn: Number(m.input_i), tpIn: Number(m.input_tp) };
}

export const seconds = (x: Float32Array) => x.length / SR;
