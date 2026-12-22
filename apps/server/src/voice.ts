// Team names Rick says out loud. Every player starts as "Team N" (a number nobody else has); the first TEAM_NUMBERS
// of those and the built-in names ship with the game. A name a player types is voiced here, once, with ElevenLabs:
// Rick's shout ("Mud Wizards!") and his build-up ("Mud Wizards…"), kept for good in data/voices/.
// Typed names cost credits, so voicing is capped per day and per address, and stops when the plan runs low; the
// game then calls that team "the challengers" as before.
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { TEAM_NUMBERS, TEAM_TONES, cleanTeamName, teamClip, teamNameProblem, teamNumber, type TeamTone, type VoiceStatus } from "@tug/shared";
import { TEAM_NAMES } from "../../web/src/commentary/names";

const KEY = process.env.ELEVENLABS_API_KEY ?? "";
const API = "https://api.elevenlabs.io/v1";
/** Rick: "Ninja - Engaging Sports Commentator", as in the voiced lines. */
const RICK = "DcLiO3XaUWTu3gyon6hW";
const MODEL = "eleven_v4";
const FORMAT = "mp3_44100_64";
const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../data");
const DIR = path.join(DATA, "voices");
const INDEX = path.join(DIR, "index.json");
const NUMBERS = path.join(DATA, "team-numbers.json");
/** New names voiced per day, and per address per day. */
const PER_DAY = 120;
const PER_ADDRESS = 6;
/** Characters left on the plan below which voicing stops. */
const FLOOR = 2000;
/** The same reads as the names voiced ahead of time. */
const READ: Record<TeamTone, (n: string) => string> = { call: (n) => `[excited] ${n}!`, intro: (n) => `${n}…` };
const END: Record<TeamTone, string> = { call: "!", intro: "…" };

interface Clip {
  id: string;
  tone: TeamTone;
  /** Where Rick starts speaking in the file (s), and for how long (ms). */
  lead: number;
  ms: number;
  /** The caption's words, in ms from `lead`. */
  words: [string, number, number][];
}
interface Entry {
  name: string;
  at: number;
  clips: Clip[];
}

fs.mkdirSync(DIR, { recursive: true });
const index: Record<string, Entry> = readJson(INDEX, {});
const inflight = new Map<string, Promise<void>>();
const perDay = new Map<string, number>();
let plan = { left: Infinity, at: 0 };

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}
function writeJson(file: string, data: unknown) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}
const keyOf = (name: string) => cleanTeamName(name).toLowerCase();

/** Where a name stands, without starting anything. */
export function voiceStatus(raw: string): VoiceStatus {
  const name = cleanTeamName(raw);
  if (teamNameProblem(name)) return "blocked";
  const n = teamNumber(name);
  if (TEAM_NAMES[name] || (n !== null && n >= 1 && n <= TEAM_NUMBERS)) return "static";
  const key = keyOf(name);
  if (index[key]) return "ready";
  if (inflight.has(key)) return "pending";
  return KEY ? "none" : "off";
}

/** Starts voicing a typed name if it needs it and the caps allow; returns where it stands. */
export function ensureVoice(raw: string, address: string): VoiceStatus {
  const status = voiceStatus(raw);
  if (status !== "none") return status;
  const day = new Date().toISOString().slice(0, 10);
  const all = perDay.get(day) ?? 0;
  const mine = perDay.get(`${day}:${address}`) ?? 0;
  if (all >= PER_DAY || mine >= PER_ADDRESS || plan.left < FLOOR) return "off";
  perDay.set(day, all + 1);
  perDay.set(`${day}:${address}`, mine + 1);
  const name = cleanTeamName(raw);
  const key = keyOf(name);
  const job = voiceName(name)
    .then((clips) => {
      index[key] = { name, at: Date.now(), clips };
      writeJson(INDEX, index);
    })
    .catch((e) => console.warn("[voice]", (e as Error).message))
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  void refreshPlan();
  return "pending";
}

/** Rick's two reads of a name, side by side. */
async function voiceName(name: string): Promise<Clip[]> {
  return Promise.all(TEAM_TONES.map((tone) => voiceOne(name, tone)));
}

async function voiceOne(name: string, tone: TeamTone): Promise<Clip> {
  const text = READ[tone](name);
  let res: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = await fetch(`${API}/text-to-dialogue/with-timestamps?output_format=${FORMAT}`, {
      method: "POST",
      headers: { "xi-api-key": KEY, "content-type": "application/json" },
      body: JSON.stringify({ inputs: [{ text, voice_id: RICK }], model_id: MODEL, settings: { stability: 0.5 } }),
    }).catch(() => null);
    if (res?.ok || (res && res.status < 500 && res.status !== 429)) break;
    await new Promise((ok) => setTimeout(ok, 1500 * attempt));
  }
  if (!res?.ok) throw new Error(`ElevenLabs HTTP ${res?.status ?? "unreachable"} for a team name`);
  const j = (await res.json()) as { audio_base64: string; alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | null };
  const id = teamClip(tone, name);
  fs.writeFileSync(path.join(DIR, `${id}.mp3`), Buffer.from(j.audio_base64, "base64"));
  return { id, tone, ...timing(name, tone, j.alignment ?? null) };
}

/** Where the name is spoken in the take, from the character timings, and when each of its words is said. */
function timing(name: string, tone: TeamTone, al: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | null) {
  const words = name.split(" ");
  if (!al?.characters.length) {
    const ms = 300 + name.length * 70;
    const step = ms / words.length;
    return { lead: 0, ms, words: words.map((w, i) => [i === words.length - 1 ? w + END[tone] : w, Math.round(i * step), Math.round((i + 1) * step)] as [string, number, number]) };
  }
  const said = al.characters.join("");
  let at = said.indexOf(name);
  if (at < 0) at = said.toLowerCase().indexOf(name.toLowerCase());
  if (at < 0) at = Math.max(0, said.indexOf("]") + 1);
  while (at < said.length && said[at] === " ") at++;
  const last = Math.min(said.length - 1, at + name.length - 1);
  const t0 = al.character_start_times_seconds[at] ?? 0;
  // to the name's last letter: the "!" or "…" after it is stretched out in the timings, though it's barely a sound
  const tEnd = al.character_end_times_seconds[last] ?? t0 + 0.6;
  const lead = Math.max(0, t0 - 0.05);
  const ms = Math.round((tEnd + 0.14 - lead) * 1000);
  let pos = at;
  const timed = words.map((w, i) => {
    const s = al.character_start_times_seconds[pos] ?? t0;
    const e = al.character_end_times_seconds[Math.min(said.length - 1, pos + w.length - 1)] ?? s + 0.3;
    pos += w.length + 1;
    return [i === words.length - 1 ? w + END[tone] : w, Math.round((s - lead) * 1000), Math.round((e - lead) * 1000)] as [string, number, number];
  });
  return { lead, ms, words: timed };
}

/** Characters left on the plan, checked at most every 10 minutes. */
async function refreshPlan() {
  if (!KEY || Date.now() - plan.at < 10 * 60_000) return;
  plan.at = Date.now();
  try {
    const r = await fetch(`${API}/user/subscription`, { headers: { "xi-api-key": KEY } });
    if (r.ok) {
      const j = (await r.json()) as { character_count: number; character_limit: number };
      plan.left = j.character_limit - j.character_count;
    }
  } catch {
    /* keep the last reading */
  }
}

/** The next "Team N": numbers are never reused. */
function nextNumber(): number {
  const state = readJson(NUMBERS, { next: 1 });
  const n = state.next;
  writeJson(NUMBERS, { next: n + 1 });
  return n;
}

type Limiter = (key: string, max: number, windowMs: number) => boolean;
type AddressOf = (c: { req: { header: (k: string) => string | undefined } }) => string;

export function voiceRoutes(app: Hono, limited: Limiter, addressOf: AddressOf) {
  void refreshPlan();

  // a new player's default name
  app.post("/api/profile", (c) => {
    if (limited(`p:${addressOf(c)}`, 12, 60 * 60_000)) return c.json({ error: "Slow down a little." }, 429);
    const n = nextNumber();
    return c.json({ n, name: `Team ${n}` });
  });

  // a player sets their team name: checked, then voiced in the background
  app.post("/api/team-name", async (c) => {
    if (limited(`tn:${addressOf(c)}`, 20, 60 * 60_000)) return c.json({ error: "Slow down a little." }, 429);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanTeamName(body.name);
    const problem = teamNameProblem(name);
    if (problem) return c.json({ error: problem }, 400);
    return c.json({ name, status: ensureVoice(name, addressOf(c)) });
  });

  // the game asks for a team's voice when a match starts
  app.get("/api/voice", (c) => {
    const name = cleanTeamName(c.req.query("name"));
    const status = ensureVoice(name, addressOf(c));
    const e = status === "ready" ? index[keyOf(name)] : null;
    if (!e) return c.json({ status });
    return c.json({ status, clips: e.clips.map((k) => ({ ...k, url: `/api/voice/${k.id}.mp3` })) });
  });

  app.get("/api/voice/:file", (c) => {
    const id = /^(t[a-z0-9]{1,12})\.mp3$/.exec(c.req.param("file"))?.[1];
    const file = id ? path.join(DIR, `${id}.mp3`) : "";
    if (!id || !fs.existsSync(file)) return c.body(null, 404);
    return c.body(new Uint8Array(fs.readFileSync(file)), 200, { "content-type": "audio/mpeg", "cache-control": "public, max-age=31536000, immutable" });
  });
}
