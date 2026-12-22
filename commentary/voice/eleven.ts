// ElevenLabs client for the commentary tools: text to speech and text to dialogue, both with timestamps.
// Every take is cached in commentary/cache/ by its exact request, so a re-run never pays for the same take twice.
// The key comes from .env.elevenlabs (or ELEVENLABS_API_KEY) and is never printed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
export const CACHE = path.join(ROOT, "commentary/cache");

/** The trailer's voices, from the Voice Library. */
export const VOICES = { rick: "DcLiO3XaUWTu3gyon6hW", val: "IDnQ7bZayM4vuzVVjGRe" } as const;
export type Model = "eleven_v4" | "eleven_v3";
const FORMAT = "mp3_44100_128";
const API = "https://api.elevenlabs.io/v1";

function apiKey(): string {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  const file = path.join(ROOT, ".env.elevenlabs");
  const m = existsSync(file) ? readFileSync(file, "utf8").match(/^ELEVENLABS_API_KEY=(.*)$/m) : null;
  if (!m) throw new Error("ELEVENLABS_API_KEY is missing: put it in .env.elevenlabs");
  return m[1].trim().replace(/^["']|["']$/g, "");
}

export interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}
export interface Segment {
  voice_id: string;
  start_time_seconds: number;
  end_time_seconds: number;
  character_start_index: number;
  character_end_index: number;
  dialogue_input_index: number;
}

export interface TtsReq {
  kind: "tts";
  model: Model;
  voice: string;
  text: string;
  stability: number;
  /** Asking again for a take that failed its checks: a new cache entry and a new seed. */
  retake?: number;
}
export interface DialogueReq {
  kind: "dialogue";
  model: Model;
  inputs: { voice: string; text: string }[];
  stability: number;
  retake?: number;
}
export type Req = TtsReq | DialogueReq;

export interface Take {
  id: string;
  /** The audio as delivered (mp3, 44.1 kHz). */
  mp3: string;
  alignment: Alignment | null;
  segments: Segment[] | null;
  chars: number;
  req: Req;
  cached: boolean;
}

/** Characters ElevenLabs bills for a request (tags count). */
export const reqChars = (r: Req) => (r.kind === "tts" ? r.text.length : r.inputs.reduce((s, i) => s + i.text.length, 0));
const hash = (r: Req) => createHash("sha256").update(JSON.stringify([r, FORMAT])).digest("hex");
export const reqId = (r: Req) => hash(r).slice(0, 16);
/** Same request, same seed: ElevenLabs treats the seed as best effort. */
const seedOf = (r: Req) => parseInt(hash(r).slice(16, 24), 16);
export const isCached = (r: Req) => existsSync(path.join(CACHE, `${reqId(r)}.json`));

export async function subscription(): Promise<{ tier: string; used: number; limit: number }> {
  // after a long local step the pooled connection may have been closed: retry it like a busy server
  let res: Response | null = null;
  for (let attempt = 1; !res; attempt++) {
    res = await fetch(`${API}/user/subscription`, { headers: { "xi-api-key": apiKey() } }).catch((e: unknown) => {
      if (attempt >= 5) throw e;
      return null;
    });
    if (!res) await new Promise((ok) => setTimeout(ok, 1500 * attempt));
  }
  if (!res.ok) throw new Error(`ElevenLabs subscription: HTTP ${res.status}`);
  const j = (await res.json()) as { tier: string; character_count: number; character_limit: number };
  return { tier: j.tier, used: j.character_count, limit: j.character_limit };
}

/** Generates one take, or returns it from the cache. */
export async function take(r: Req): Promise<Take> {
  const id = reqId(r);
  mkdirSync(CACHE, { recursive: true });
  const meta = path.join(CACHE, `${id}.json`);
  const mp3 = path.join(CACHE, `${id}.mp3`);
  if (existsSync(meta) && existsSync(mp3)) return { ...JSON.parse(readFileSync(meta, "utf8")), mp3, cached: true };

  const seed = seedOf(r);
  const [url, body] =
    r.kind === "tts"
      ? [
          `${API}/text-to-speech/${r.voice}/with-timestamps?output_format=${FORMAT}`,
          { text: r.text, model_id: r.model, voice_settings: { stability: r.stability, similarity_boost: 0.75 }, seed },
        ]
      : [
          `${API}/text-to-dialogue/with-timestamps?output_format=${FORMAT}`,
          { inputs: r.inputs.map((i) => ({ text: i.text, voice_id: i.voice })), model_id: r.model, settings: { stability: r.stability }, seed },
        ];
  for (let attempt = 1; ; attempt++) {
    // a dropped connection (EPIPE, reset) is retried like a busy server
    const res = await fetch(url, { method: "POST", headers: { "xi-api-key": apiKey(), "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch((e: unknown) => {
      if (attempt >= 5) throw e;
      return null;
    });
    if (!res) {
      await new Promise((ok) => setTimeout(ok, 2000 * attempt));
      continue;
    }
    if (res.ok) {
      const j = (await res.json()) as { audio_base64: string; alignment?: Alignment | null; voice_segments?: Segment[] };
      writeFileSync(mp3, Buffer.from(j.audio_base64, "base64"));
      const out = { id, alignment: j.alignment ?? null, segments: j.voice_segments ?? null, chars: reqChars(r), req: r };
      writeFileSync(meta, JSON.stringify(out));
      return { ...out, mp3, cached: false };
    }
    const msg = (await res.text()).slice(0, 400);
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((ok) => setTimeout(ok, 2000 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${r.kind} HTTP ${res.status}: ${msg}`);
  }
}

/** Runs requests a few at a time (the plan allows a handful of concurrent requests). */
export async function takeAll(reqs: Req[], concurrency = 3, onDone?: (t: Take, i: number) => void): Promise<Take[]> {
  const out: Take[] = new Array(reqs.length);
  let next = 0;
  const worker = async () => {
    while (next < reqs.length) {
      const i = next++;
      out[i] = await take(reqs[i]);
      onDone?.(out[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, reqs.length) }, worker));
  return out;
}
