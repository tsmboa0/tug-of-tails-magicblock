// Gate 3, the voice test (docs/COMMENTARY.md §11): 10 exchanges voiced several ways, the pronunciation sheet,
// and a page to listen to it all: commentary/out/voice-test/index.html.
//   A  Eleven v4, one take: each exchange in a single Text to Dialogue request, cut into its turns. (The winner.)
//   B  Eleven v4, separate lines: every turn on its own, joined with the game's gaps.
//   C  Eleven v3, one take: as A, on the model the trailer script asked for.
//   D  As A, with Val's second take: a delivery cue per line instead of a blanket [deadpan], and lines written
//      for the ear (the user found Val too slow and flat next to Rick).
//   E  D's takes with Val 8% quicker (pitch unchanged).
// Coin names are always their own clips (§8), voiced in one take per tone; team names are voiced inside the line.
// Run: pnpm commentary:voicetest [--dry] [--probe=<item>:<A-D>]
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { BANK } from "../apps/web/src/commentary/bank.ts";
import { COIN_NAMES, NAME_GAP, TEAM_NAMES, coinLead, fillNames, stripTags } from "../apps/web/src/commentary/names.ts";
import type { Tone, Unit, Who } from "../apps/web/src/commentary/types.ts";
import { VOICES, isCached, reqChars, subscription, takeAll, type DialogueReq, type Model, type Req, type Take } from "./voice/eleven.ts";
import { NAME_VOICE, STABILITY, lineText, nameText, speakable } from "./voice/delivery.ts";
import * as pcm from "./voice/pcm.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OUT = path.join(ROOT, "commentary/out/voice-test");
const AUDIO = path.join(OUT, "audio");
const WORK = path.join(OUT, "work");
const argv = process.argv.slice(2);
const DRY = argv.includes("--dry");
const PROBE = argv.find((a) => a.startsWith("--probe="))?.slice(8);

// ───────────────────────────────────────────── what we voice
interface Part {
  unit: string;
  coin?: string;
  slots?: Record<string, string>;
  /** ms between the previous unit ending and this one starting, as the booth would play it. */
  gap?: number;
  /** Cut this unit off part-way (0–1), as an interruption does. */
  cut?: number;
}
interface Item {
  id: string;
  title: string;
  note: string;
  parts: Part[];
  /** Timing set by the game (an interruption), not by the take. */
  engineGaps?: boolean;
}

const ITEMS: Item[] = [
  {
    id: "intro",
    title: "Before kickoff: the intro",
    note: "A team-name intro, then Val's take on the matchup.",
    parts: [{ unit: "intro.open.1", slots: { A: "Sticky Fingers", B: "Steady Stella" } }, { unit: "iv.mvb.1", gap: 300 }],
  },
  { id: "heave", title: "A big heave, and Val's reply", note: "A coin's name clip joined to Rick's call.", parts: [{ unit: "hv.b.1", coin: "bonk" }, { unit: "rh.meme.1", gap: 300 }] },
  { id: "tip", title: "Val's tip", note: "Val names the coin to watch in the opening seconds.", parts: [{ unit: "tip.1h.1", coin: "dogwifcoin" }] },
  { id: "rule", title: "The scoring rule, explained", note: "The game's rule in plain words, in a quiet spell.", parts: [{ unit: "rule.1" }] },
  {
    id: "lead",
    title: "A late lead change",
    note: "Top energy in the closing seconds; Val keeps count.",
    parts: [{ unit: "ld.late.1", slots: { team: "Captain Grip" } }, { unit: "rl.3.1", gap: 300 }],
  },
  { id: "edge", title: "The edge of the mud", note: "Tension, then Val's reply.", parts: [{ unit: "edge.1", slots: { team: "Steady Stella" } }, { unit: "re.1", gap: 300 }] },
  { id: "banter", title: "Banter", note: "A laugh between the two.", parts: [{ unit: "banter.pick.1" }] },
  {
    id: "interrupt",
    title: "Rick cuts in; Val picks it up",
    note: "Val's analysis is cut off by a big moment, exactly as the game times it.",
    engineGaps: true,
    parts: [
      { unit: "mu.mvb.1", cut: 0.55 },
      { unit: "int.1", gap: 300 },
      { unit: "hv.rescue.1", coin: "jupiter-exchange-solana", gap: 120 },
      { unit: "pick.1", gap: 1200 },
    ],
  },
  { id: "slip", title: "A slip, and Val's reply", note: "The dismayed name tone.", parts: [{ unit: "sl.b.1", coin: "fartcoin" }, { unit: "rs.1", gap: 300 }] },
  {
    id: "finish",
    title: "Full time, the verdict and the sign-off",
    note: "The finish call, Val's verdict with the player of the match, Rick's sign-off.",
    parts: [{ unit: "ft.narrow.1", slots: { winner: "Sticky Fingers" } }, { unit: "v.narrow.mvp.1", coin: "pudgy-penguins", gap: 300 }, { unit: "signoff.1", gap: 400 }],
  },
];

type Version = "A" | "B" | "C" | "D" | "E" | "F" | "G";
type Script = "v1" | "v2" | "calm" | "wry";
interface VersionSpec {
  model: Model;
  oneTake: boolean;
  label: string;
  script: Script;
  /** Shown on the listening page (B and C were settled at the first listen: v4, one take). */
  page: boolean;
  /** Speed Val up by this factor after voicing, pitch unchanged. */
  valTempo?: number;
  /** Reuse another version's takes instead of voicing again. */
  takesOf?: Version;
}
const VERSIONS: Record<Version, VersionSpec> = {
  A: { model: "eleven_v4", oneTake: true, label: "first take (flat)", script: "v1", page: true },
  B: { model: "eleven_v4", oneTake: false, label: "v4 · separate lines", script: "v1", page: false },
  C: { model: "eleven_v3", oneTake: true, label: "v3 · one take", script: "v1", page: false },
  D: { model: "eleven_v4", oneTake: true, label: "lively", script: "v2", page: true },
  E: { model: "eleven_v4", oneTake: true, label: "lively, 8% quicker", script: "v2", page: false, valTempo: 1.08, takesOf: "D" },
  F: { model: "eleven_v4", oneTake: true, label: "calm", script: "calm", page: true },
  G: { model: "eleven_v4", oneTake: true, label: "wry", script: "wry", page: true },
};
const VKEYS = Object.keys(VERSIONS) as Version[];

/**
 * Val's second take, for the test only until approved: a delivery cue for each line instead of a blanket
 * [deadpan], and lines written for the ear, with joining words, a nod to Rick and the odd chuckle.
 * Keyed by unit, then turn index.
 */
const VAL_V2: Record<string, Record<number, string>> = {
  "iv.mvb.1": { 0: "[amused] Memecoins against blue chips. It's chaos versus a spreadsheet. [chuckles]" },
  "rh.meme.1": { 0: "[laughs] That's memecoins for you, Rick. Never boring." },
  "tip.1h.1": { 0: "[knowingly] Keep an eye on that one, Rick. It's been jumpy all hour." },
  "rule.1": { 1: "[warmly] Ah, it's not the size of the move, Rick, it's the surprise! When a sleepy coin wakes up, it pulls." },
  "rl.3.1": { 0: "[impressed] That's the third lead change already! Neither side's giving an inch." },
  "re.1": { 0: "[tense] Oh, they need a hero now. Anyone!" },
  "banter.pick.1": { 1: "[laughs] I never pick, Rick. That's how I stay right." },
  "mu.mvb.1": { 0: "[intrigued] So, wild memecoins against steady blue chips. One of these plans is about to look very smart." },
  "pick.1": { 0: "[chuckles] Anyway. As I was saying." },
  "rs.1": { 0: "[wincing] Oof. That'll sting." },
  "v.narrow.mvp.1": { 0: "[impressed] Ooh, that could've gone either way!", 1: "[warmly] Take a bow." },
};

/**
 * Val's third take: D's words, calmer. D sounded too close to Rick (a laugh on 4 of 12 lines, exclamation marks,
 * a new emotion every line), so Val gets full stops, two chuckles in ten exchanges, and one steady delivery:
 * no cue at all (F) or a dry [wry] throughout (G).
 */
const VAL_LINES: Record<string, Record<number, string>> = {
  "iv.mvb.1": { 0: "Memecoins against blue chips. It's chaos versus a spreadsheet. [chuckles]" },
  "rh.meme.1": { 0: "That's memecoins for you, Rick. Never boring." },
  "tip.1h.1": { 0: "Keep an eye on that one, Rick. It's been jumpy all hour." },
  "rule.1": { 1: "Ah, it's not the size of the move, Rick. It's the surprise. When a sleepy coin wakes up, it pulls." },
  "rl.3.1": { 0: "That's the third lead change already. Neither side's giving an inch." },
  "re.1": { 0: "They need a hero now. Anyone." },
  "banter.pick.1": { 1: "I never pick, Rick. That's how I stay right." },
  "mu.mvb.1": { 0: "So, wild memecoins against steady blue chips. One of these plans is about to look very smart." },
  "pick.1": { 0: "[chuckles] Anyway. As I was saying." },
  "rs.1": { 0: "Oof. That'll sting." },
  "v.narrow.mvp.1": { 0: "That could've gone either way.", 1: "Take a bow." },
};
/** G's cue is [wry], except where dry would undercut the moment. Keyed by `${unit}.${turn}`. */
const WRY_EXCEPT: Record<string, string> = { "re.1.0": "calmly", "v.narrow.mvp.1.1": "warmly" };

const unitById = new Map(BANK.map((u) => [u.id, u]));
interface Turn {
  who: Who;
  unit: Unit;
  shown: string;
  text: string;
  /** The first take's words, when the second take changed them. */
  was?: string;
  coin?: { id: string; tone: Tone };
  gap: number;
  cut?: number;
}
function turnsOf(item: Item, script: Script): Turn[] {
  const out: Turn[] = [];
  item.parts.forEach((p, pi) => {
    const u = unitById.get(p.unit);
    if (!u) throw new Error(`no unit ${p.unit}`);
    u.turns.forEach((t, i) => {
      let raw = t.text;
      // F and G set Val's delivery themselves, so the default cue (the flat [deadpan]) is not added.
      let ownCue = false;
      if (script === "v2") raw = VAL_V2[u.id]?.[i] ?? t.text;
      else if ((script === "calm" || script === "wry") && VAL_LINES[u.id]?.[i] !== undefined) {
        const words = VAL_LINES[u.id][i];
        const cue = script === "wry" && !/^\s*\[/.test(words) ? `[${WRY_EXCEPT[`${u.id}.${i}`] ?? "wry"}] ` : "";
        raw = cue + words;
        ownCue = true;
      }
      const voiced = fillNames(raw, p.slots ?? {});
      if (/\{[^}]*\}/.test(voiced)) throw new Error(`${p.unit}: unfilled name in "${voiced}"`);
      if (t.coin && !p.coin) throw new Error(`${p.unit} needs a coin`);
      const inner = i === 0 ? null : t.gap ?? (u.turns[i - 1].who === t.who ? 0.15 : 0.3);
      out.push({
        who: t.who,
        unit: u,
        shown: stripTags(voiced),
        text: ownCue ? speakable(voiced) : lineText(t.who, u, voiced),
        was: raw !== t.text ? stripTags(fillNames(t.text, p.slots ?? {})) : undefined,
        coin: t.coin ? { id: p.coin!, tone: t.coin } : undefined,
        gap: inner === null ? (pi === 0 ? 0 : p.gap ?? 300) : Math.round(inner * 1000),
        cut: i === u.turns.length - 1 ? p.cut : undefined,
      });
    });
  });
  return out;
}
const TURNS: Record<Script, Map<string, Turn[]>> = {
  v1: new Map(ITEMS.map((it) => [it.id, turnsOf(it, "v1")])),
  v2: new Map(ITEMS.map((it) => [it.id, turnsOf(it, "v2")])),
  calm: new Map(ITEMS.map((it) => [it.id, turnsOf(it, "calm")])),
  wry: new Map(ITEMS.map((it) => [it.id, turnsOf(it, "wry")])),
};
const turnsFor = (v: Version, item: string) => TURNS[VERSIONS[v].script].get(item)!;

const dialogue = (model: Model, inputs: { who: Who; text: string }[]): DialogueReq => ({
  kind: "dialogue",
  model,
  stability: STABILITY,
  inputs: inputs.map((i) => ({ voice: VOICES[i.who], text: i.text })),
});
const tts = (model: Model, who: Who, text: string): Req => ({ kind: "tts", model, voice: VOICES[who], text, stability: STABILITY });

// ───────────────────────────────────────────── the plan: every request, labelled
interface Job {
  label: string;
  req: Req;
}
const jobs: Job[] = [];
const itemJobs = new Map<string, Job[]>(); // `${item}:${version}` → its requests, in turn order for B
for (const it of ITEMS)
  for (const v of VKEYS) {
    const { model, oneTake, takesOf } = VERSIONS[v];
    if (takesOf) {
      itemJobs.set(`${it.id}:${v}`, itemJobs.get(`${it.id}:${takesOf}`)!);
      continue;
    }
    const turns = turnsFor(v, it.id);
    const js = oneTake ? [{ label: `${it.id}:${v}`, req: dialogue(model, turns) }] : turns.map((t, i) => ({ label: `${it.id}:${v}:${i}`, req: tts(model, t.who, t.text) }));
    itemJobs.set(`${it.id}:${v}`, js);
    jobs.push(...js);
  }

// Coin names, one take per tone, in batches (v4: every coin; v3: the coins the exchanges use).
const TONES: Tone[] = ["hype", "down", "calm"];
interface NameIn {
  coin: string;
  tone: Tone;
  spoken: string;
  form: "sheet" | "asWritten";
}
const nameBatches: { model: Model; ins: NameIn[]; job: Job }[] = [];
function addNames(model: Model, ins: NameIn[], tag: string) {
  for (let i = 0; i < ins.length; i += 24) {
    const batch = ins.slice(i, i + 24);
    const job = { label: `names:${tag}:${i / 24 + 1}`, req: dialogue(model, batch.map((n) => ({ who: NAME_VOICE[n.tone], text: nameText(n.spoken, n.tone) }))) };
    nameBatches.push({ model, ins: batch, job });
    jobs.push(job);
  }
}
const COINS = Object.keys(COIN_NAMES);
const spokenOf = (id: string) => COIN_NAMES[id].tts ?? COIN_NAMES[id].say;
for (const tone of TONES) addNames("eleven_v4", COINS.map((coin) => ({ coin, tone, spoken: spokenOf(coin), form: "sheet" })), `v4-${tone}`);
addNames(
  "eleven_v4",
  COINS.filter((c) => COIN_NAMES[c].tts).map((coin) => ({ coin, tone: "calm" as Tone, spoken: COIN_NAMES[coin].say, form: "asWritten" })),
  "v4-as-written",
);
const used = [...TURNS.v1.values()].flat().filter((t) => t.coin).map((t) => t.coin!);
addNames("eleven_v3", used.map(({ id, tone }) => ({ coin: id, tone, spoken: spokenOf(id), form: "sheet" })), "v3");

// Team names inside a real line ("{team} in front!"), as separate takes.
const teamUnit = unitById.get("ld.first.1")!;
const teamJobs = Object.keys(TEAM_NAMES).map((team) => {
  const voiced = fillNames(teamUnit.turns[0].text, { team });
  return { team, shown: stripTags(voiced), job: { label: `team:${team}`, req: tts("eleven_v4", "rick", lineText("rick", teamUnit, voiced)) } };
});
jobs.push(...teamJobs.map((t) => t.job));

// ───────────────────────────────────────────── run
const todo = PROBE ? itemJobs.get(PROBE) ?? [] : jobs;
if (PROBE && !todo.length) throw new Error(`no such item:version ${PROBE}`);
const fresh = todo.filter((j) => !isCached(j.req));
const cost = fresh.reduce((s, j) => s + reqChars(j.req), 0);
const group = (pre: string) => {
  const js = jobs.filter((j) => j.label.startsWith(pre));
  return `${js.length} requests, ${js.reduce((s, j) => s + reqChars(j.req), 0)} characters`;
};
console.log(`Voice test plan (${todo.length} requests, ${fresh.length} not yet generated):`);
if (!PROBE) {
  for (const v of VKEYS.filter((k) => !VERSIONS[k].takesOf)) {
    const js = jobs.filter((j) => /^[a-z]+:[A-G]/.test(j.label) && j.label.split(":")[1] === v);
    console.log(`  ${v} ${VERSIONS[v].label.padEnd(22)} ${js.length} requests, ${js.reduce((s, j) => s + reqChars(j.req), 0)} characters`);
  }
  console.log(`  coin names (v4, 3 tones)      ${group("names:v4-hype")} + ${group("names:v4-down")} + ${group("names:v4-calm")}`);
  console.log(`  names as written (v4)         ${group("names:v4-as-written")}`);
  console.log(`  coin names (v3)               ${group("names:v3")}`);
  console.log(`  team names (v4)               ${group("team:")}`);
}
console.log(`Characters to spend now: ${cost}`);
const sub = await subscription();
console.log(`Account: ${sub.tier}, ${sub.used} of ${sub.limit} used, ${sub.limit - sub.used} left.`);
if (cost > sub.limit - sub.used) throw new Error("Not enough credits for this run.");
if (DRY) process.exit(0);

let done = 0;
const takes = await takeAll(
  todo.map((j) => j.req),
  3,
  (t) => {
    done++;
    if (!t.cached) process.stdout.write(`  ${done}/${todo.length}\r`);
  },
);
const byLabel = new Map(todo.map((j, i) => [j.label, takes[i]]));
const after = await subscription();
console.log(`\nGenerated. Account now: ${after.used} of ${after.limit} used.`);

if (PROBE) {
  const t = takes[0];
  console.log(JSON.stringify({ id: t.id, segments: t.segments, alignmentChars: t.alignment?.characters.join("") ?? null }, null, 1));
  process.exit(0);
}

// ───────────────────────────────────────────── cutting takes into clips
fs.rmSync(AUDIO, { recursive: true, force: true });
for (const d of [AUDIO, WORK, path.join(AUDIO, "names"), path.join(AUDIO, "teams")]) fs.mkdirSync(d, { recursive: true });

interface Cut {
  pcm: Float32Array;
  start: number;
  end: number;
}
/** The sound between two split points, trimmed, and where it starts and ends in the take. */
function region(x: Float32Array, from: number, to: number): Cut {
  const r = x.subarray(from, to);
  const [sa, sb] = pcm.soundBounds(r);
  return { pcm: pcm.fade(r.subarray(sa, sb)), start: from + sa, end: from + sb };
}

/**
 * Where to split a dialogue take between its inputs (samples, from 0 to the end). The character timings say
 * roughly where one turn ends and the next begins (they drift, and the segment boundaries simply touch), so each
 * split goes in the middle of the real pause near there.
 */
function alignedCuts(t: Take, x: Float32Array): number[] {
  const inputs = (t.req as DialogueReq).inputs;
  const a = t.alignment;
  const segs = t.segments ?? [];
  let off = 0;
  const range = inputs.map((inp) => {
    const lead = inp.text.match(/^(\s*\[[^\]]*\]\s*)*/)![0].length;
    const r = { first: off + lead, last: off + inp.text.length - 1 };
    off += inp.text.length;
    return r;
  });
  // The alignment covers the inputs' text exactly; if the API ever normalises it, fall back to the segments.
  const aligned = !!a && a.characters.length === off;
  if (a && !aligned) console.warn(`  take ${t.id}: alignment length differs, splitting on segments`);
  const cuts = [0];
  for (let k = 1; k < inputs.length; k++) {
    let from: number;
    let to: number;
    if (aligned && a) {
      from = a.character_end_times_seconds[range[k - 1].last] - 0.2;
      to = a.character_start_times_seconds[range[k].first] + 0.15;
    } else {
      const s = segs.find((g) => g.dialogue_input_index === k);
      if (!s) throw new Error(`take ${t.id}: no timing for input ${k}`);
      [from, to] = [s.start_time_seconds - 0.5, s.start_time_seconds + 0.8];
    }
    from = Math.max(from, cuts[k - 1] / pcm.SR + 0.05);
    cuts.push(pcm.quietCut(x, from, Math.max(from + 0.05, to)));
  }
  cuts.push(x.length);
  return cuts;
}

// Name clips: each take is a run of separate names, so it splits at its longest pauses (the timings drift too far).
const names = new Map<string, Float32Array>(); // `${model}|${form}|${tone}|${coin}`
for (const b of nameBatches) {
  const x = pcm.decode(byLabel.get(b.job.label)!.mp3);
  const cuts = [0, ...pcm.splitAtPauses(x, b.ins.length), x.length];
  b.ins.forEach((n, k) => names.set(`${b.model}|${n.form}|${n.tone}|${n.coin}`, region(x, cuts[k], cuts[k + 1]).pcm));
}

// Line clips for each item and version, plus the joined exchange.
interface Clip {
  id: string;
  who: Who;
  expect: string;
  laughs: boolean;
  pcm: Float32Array;
}
const lineClips: Clip[] = [];
const results: Record<string, Record<string, { file: string; secs: number; gaps: number[] | null; lufs: number }>> = {};
for (const it of ITEMS) {
  results[it.id] = {};
  for (const v of VKEYS) {
    const { model, oneTake, valTempo, takesOf } = VERSIONS[v];
    const turns = turnsFor(v, it.id);
    const js = itemJobs.get(`${it.id}:${v}`)!;
    const quicker = (x: Float32Array, who: Who) => (valTempo && who === "val" ? pcm.filter(x, `atempo=${valTempo}`) : x);
    // A one-take exchange is split only where the game needs separate clips: between speakers, before a coin's
    // name, and around an interruption. Rick running two of his lines together stays as he said it.
    let groups: { first: number; last: number; cut: Cut }[];
    if (oneTake) {
      const t = byLabel.get(js[0].label)!;
      const x = pcm.decode(t.mp3);
      const cuts = alignedCuts(t, x);
      const firsts = turns.map((_, k) => k).filter((k) => k === 0 || !!it.engineGaps || turns[k].who !== turns[k - 1].who || !!turns[k].coin);
      groups = firsts.map((first, g) => {
        const last = (firsts[g + 1] ?? turns.length) - 1;
        return { first, last, cut: region(x, cuts[first], cuts[last + 1]) };
      });
    } else groups = turns.map((_, k) => ({ first: k, last: k, cut: { pcm: pcm.trim(pcm.decode(byLabel.get(js[k].label)!.mp3)), start: 0, end: 0 } }));

    const natural: number[] = [];
    const parts: { pcm: Float32Array; gap: number }[] = [];
    groups.forEach((g, i) => {
      const t0 = turns[g.first];
      const span = turns.slice(g.first, g.last + 1);
      const nat = i === 0 ? 0 : Math.round(((g.cut.start - groups[i - 1].cut.end) / pcm.SR) * 1000);
      natural.push(nat);
      // A version reusing another's takes has the same words, so the speech check skips it.
      if (!takesOf) lineClips.push({ id: `${it.id}-${v}-${i}`, who: t0.who, expect: span.map((t) => t.shown).join(" "), laughs: span.some((t) => /\[(laugh|chuckl|giggl)/i.test(t.text)), pcm: g.cut.pcm });
      const gap = oneTake && !it.engineGaps ? Math.min(700, Math.max(40, nat)) : t0.gap;
      const cutAt = turns[g.last].cut;
      const line = quicker(cutAt !== undefined ? pcm.cutOff(g.cut.pcm, cutAt) : g.cut.pcm, t0.who);
      if (t0.coin) {
        const nm = names.get(`${model}|sheet|${t0.coin.tone}|${t0.coin.id}`);
        if (!nm) throw new Error(`missing name clip ${model} ${t0.coin.tone} ${t0.coin.id}`);
        parts.push({ pcm: quicker(nm, t0.who), gap }, { pcm: line, gap: NAME_GAP[t0.coin.tone] });
      } else parts.push({ pcm: line, gap });
    });
    const joined = pcm.join(parts).pcm;
    const wav = path.join(WORK, `${it.id}-${v}.wav`);
    pcm.encode(joined, wav);
    const file = `audio/${it.id}-${v}.m4a`;
    const m = pcm.master(wav, path.join(OUT, file));
    results[it.id][v] = { file, secs: +pcm.seconds(joined).toFixed(2), gaps: oneTake ? natural : null, lufs: m.lufsIn };
  }
}

// Name and team clips for the sheet.
const nameFile = (model: Model, form: string, tone: Tone, coin: string) => `audio/names/${model === "eleven_v3" ? "v3-" : ""}${form === "asWritten" ? "written-" : ""}${tone}-${coin}.m4a`;
for (const [key, x] of names) {
  const [model, form, tone, coin] = key.split("|") as [Model, string, Tone, string];
  pcm.encode(pcm.peakTo(x, -3), path.join(OUT, nameFile(model, form, tone, coin)), "highpass=f=70");
}
const teamFiles: Record<string, string> = {};
for (const t of teamJobs) {
  const x = pcm.trim(pcm.decode(byLabel.get(t.job.label)!.mp3));
  const wav = path.join(WORK, `team-${t.team}.wav`);
  pcm.encode(x, wav);
  teamFiles[t.team] = `audio/teams/${t.team.toLowerCase().replace(/[^a-z]+/g, "-")}.m4a`;
  pcm.master(wav, path.join(OUT, teamFiles[t.team]));
}

// The trailer's own recordings, for reference.
const trailer: { file: string; who: string; line: string }[] = [];
for (const [n, who, line] of [
  ["01", "Rick", "They're slipping… they're slipping… INTO THE MUD!"],
  ["02", "Val", "That's what happens when your coins dump."],
  ["11", "Val", "Degen Dex only drafts memecoins. Bold strategy."],
  ["13", "Rick", "Fartcoin with the early surge!"],
] as const) {
  const src = path.join(ROOT, `video/vo/${n}.wav`);
  if (!fs.existsSync(src)) continue;
  const file = `audio/trailer-${n}.m4a`;
  pcm.master(src, path.join(OUT, file));
  trailer.push({ file, who, line });
}

// ───────────────────────────────────────────── the automatic check: what Whisper hears
const sttIn: { id: string; wav: string }[] = [];
const pad = (x: Float32Array) => pcm.join([{ pcm: pcm.silence(300), gap: 0 }, { pcm: x, gap: 0 }, { pcm: pcm.silence(300), gap: 0 }]).pcm;
for (const c of lineClips) {
  const wav = path.join(WORK, `stt-${c.id}.wav`);
  pcm.encode(pad(c.pcm), wav);
  sttIn.push({ id: c.id, wav });
}
for (const [key, x] of names) {
  const wav = path.join(WORK, `stt-${key.replace(/\|/g, "_")}.wav`);
  pcm.encode(pad(x), wav);
  sttIn.push({ id: key, wav });
}
fs.writeFileSync(path.join(WORK, "stt-in.json"), JSON.stringify(sttIn));
console.log(`Checking ${sttIn.length} clips with Whisper…`);
const py = spawnSync("python3", [path.join(ROOT, "commentary/voice/stt.py"), path.join(WORK, "stt-in.json"), path.join(WORK, "stt-out.json")], { stdio: "inherit" });
if (py.status !== 0) throw new Error("speech-to-text failed");
const heard: Record<string, string> = JSON.parse(fs.readFileSync(path.join(WORK, "stt-out.json"), "utf8"));

function lev(a: string, b: string) {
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
const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** How close what was heard is to any accepted form of the name (1 = identical letters). */
function nameScore(coin: string, got: string): number {
  const g = letters(got);
  const c = COIN_NAMES[coin];
  return Math.max(...[c.say, c.tts ?? "", c.sym].filter(Boolean).map((f) => 1 - lev(letters(f), g) / Math.max(letters(f).length, g.length, 1)));
}
/**
 * How close what was heard is to the script, letter by letter (so "meme coins" matches "memecoins"); a laugh the
 * line asked for doesn't count against it.
 */
function lineScore(expect: string, got: string, laughs: boolean): number {
  const g = laughs ? got.replace(/\b(?:ha)+h?\b|\bhe(?:h|he)\b/gi, " ") : got;
  const a = letters(expect);
  const b = letters(g);
  return 1 - lev(a, b) / Math.max(a.length, b.length, 1);
}
const LINE_OK = 0.85;
const lineCheck = lineClips.map((c) => ({ ...c, heard: heard[c.id] ?? "", score: lineScore(c.expect, heard[c.id] ?? "", c.laughs) }));
const nameCheck = [...names.keys()].map((key) => {
  const [model, form, tone, coin] = key.split("|");
  return { key, model, form, tone, coin, heard: heard[key] ?? "", score: nameScore(coin, heard[key] ?? "") };
});

// ───────────────────────────────────────────── the page
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const btn = (file: string, label: string, extra = "") => `<button class="play" data-src="${file}"${extra}>${label}</button>`;
const who = (w: Who) => (w === "rick" ? "Rick" : "Val");

const itemHtml = ITEMS.map((it, n) => {
  const turns = TURNS.calm.get(it.id)!;
  const script = turns
    .map((t) => {
      const sym = t.coin ? COIN_NAMES[t.coin.id]?.sym : undefined;
      const lead = t.coin ? `<b>${esc(coinLead(t.coin.id, t.coin.tone, sym))}</b> ` : "";
      const tag = t.text.match(/^\s*\[([^\]]*)\]/)?.[1];
      const cue = t.who === "val" && t.was && tag ? `<i class="cue">${esc(tag)}</i> ` : "";
      const was = t.was ? `<div class="was">A said: ${esc(t.was)}</div>` : "";
      return `<div class="turn ${t.who}${t.cut !== undefined ? " cut" : ""}"><span class="who">${who(t.who)}</span><span>${cue}${lead}${esc(t.shown)}${t.cut !== undefined ? ' <i class="muted">(cut off)</i>' : ""}${was}</span></div>`;
    })
    .join("");
  const vers = VKEYS.filter((v) => VERSIONS[v].page).map((v) => {
    const r = results[it.id][v];
    const checks = lineCheck.filter((c) => c.id.startsWith(`${it.id}-${v}-`));
    const bad = checks.filter((c) => c.score < LINE_OK);
    const flag = bad.length ? ` <span class="flag" title="${esc(bad.map((b) => `heard: ${b.heard}`).join("\n"))}">check words</span>` : "";
    return `<div class="ver">${btn(r.file, `<span class="k">${v}</span> ${VERSIONS[v].label}`)}<span class="muted">${r.secs.toFixed(1)} s</span>${flag}</div>`;
  }).join("");
  return `<section class="item"><h3><span class="n">${n + 1}</span>${esc(it.title)}</h3><p class="muted">${esc(it.note)}</p><div class="script">${script}</div><div class="vers">${vers}</div></section>`;
}).join("");

const nameRows = COINS.map((coin) => {
  const c = COIN_NAMES[coin];
  const cell = (tone: Tone) => {
    const chk = nameCheck.find((x) => x.key === `eleven_v4|sheet|${tone}|${coin}`)!;
    const warn = chk.score < 0.6;
    return `<td class="${warn ? "warn" : ""}">${btn(nameFile("eleven_v4", "sheet", tone, coin), tone === "hype" ? "Rick !" : tone === "down" ? "Rick …" : "Val .")}<div class="heard" title="What Whisper heard">${esc(chk.heard || "—")}</div></td>`;
  };
  const alt = c.tts
    ? (() => {
        const chk = nameCheck.find((x) => x.key === `eleven_v4|asWritten|calm|${coin}`)!;
        return `<td>${btn(nameFile("eleven_v4", "asWritten", "calm", coin), `“${esc(c.say)}”`)}<div class="heard">${esc(chk.heard || "—")}</div></td>`;
      })()
    : `<td class="muted">—</td>`;
  return `<tr><td><b>${esc(c.sym)}</b>${c.political ? ' <span class="muted">(neutral only)</span>' : ""}</td><td>${esc(c.say)}${c.tts ? `<div class="muted">sent as “${esc(c.tts)}”</div>` : ""}</td>${cell("hype")}${cell("down")}${cell("calm")}${alt}</tr>`;
}).join("");

const teamRows = teamJobs.map((t) => `<div class="team">${btn(teamFiles[t.team], esc(t.shown))}${TEAM_NAMES[t.team].tts ? `<span class="muted">sent as “${esc(TEAM_NAMES[t.team].tts!)}”</span>` : ""}</div>`).join("");
const trailerRows = trailer.map((t) => `<div class="team">${btn(t.file, `${t.who}: ${esc(t.line)}`)}</div>`).join("");

const spent = after.used - sub.used;
/** What the whole test sends to ElevenLabs (ElevenLabs bills somewhat less). */
const sentAll = new Map(jobs.map((j) => [JSON.stringify(j.req), reqChars(j.req)]));
const sentTotal = [...sentAll.values()].reduce((s, n) => s + n, 0);
const flaggedNames = nameCheck.filter((x) => x.model === "eleven_v4" && x.form === "sheet" && x.score < 0.6);
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Voice test · Rick &amp; Val</title>
<style>
:root{--bg:#f7f5f0;--card:#fff;--ink:#1d1b16;--muted:#6f6a5f;--line:#e4dfd3;--rick:#c2410c;--val:#1d4ed8;--accent:#0f766e;--warn:#b45309;--warnbg:#fef3c7}
@media (prefers-color-scheme:dark){:root{--bg:#14130f;--card:#1d1c17;--ink:#ece8de;--muted:#a39d8f;--line:#34322a;--rick:#fb923c;--val:#93b4ff;--accent:#2dd4bf;--warn:#fbbf24;--warnbg:#3b2f12}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:980px;margin:0 auto;padding:32px 16px 80px}h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:40px 0 8px}h3{font-size:16px;margin:0 0 2px;display:flex;gap:10px;align-items:center}
.muted{color:var(--muted)}.n{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--ink);color:var(--bg);font-size:12px}
.decide{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px}.decide li{margin:4px 0}
.item{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin:12px 0}
.script{margin:10px 0;display:grid;gap:4px}.turn{display:grid;grid-template-columns:44px 1fr;gap:8px}.who{font-weight:600;font-size:13px;padding-top:1px}.rick .who{color:var(--rick)}.val .who{color:var(--val)}
.vers{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:10px}.ver{display:flex;align-items:center;gap:8px}
button.play{font:inherit;font-size:14px;border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:999px;padding:6px 14px;cursor:pointer}
button.play:hover{border-color:var(--accent)}button.play.on{background:var(--accent);border-color:var(--accent);color:#fff}
.k{font-weight:700;margin-right:4px}.flag{font-size:12px;color:var(--warn);border:1px solid var(--warn);border-radius:6px;padding:0 6px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top;font-size:14px}th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
td button.play{padding:3px 10px;font-size:13px}.heard{font-size:12px;color:var(--muted);margin-top:3px}td.warn{background:var(--warnbg)}td.warn .heard{color:var(--warn)}
.team{margin:6px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.wrap{overflow-x:auto}
.cue{color:var(--muted);font-size:13px}.was{color:var(--muted);font-size:12px}
</style></head><body><main>
<h1>Voice test · Rick &amp; Val</h1>
<p class="muted">Gate 3 of the live commentary. Best on headphones. Click a button to play it, and click again to stop. Every clip has been through the game's mastering: loudness evened out, rumble cut. Made ${new Date().toISOString().slice(0, 10)} from ${sentTotal.toLocaleString("en")} characters of text sent to ElevenLabs.</p>
<div class="decide"><b>What to decide</b><ol>
<li><b>Val, third take:</b> somewhere between A (too flat) and D (too lively, too close to Rick). F and G use D's words, with full stops instead of exclamation marks and two chuckles in ten exchanges. F has no delivery cue at all; G has a dry <i>[wry]</i> throughout. The lines below are F and G's words; “A said” is the original. Pick one, or tell me which way to nudge it.</li>
<li><b>Names:</b> any coin or team name that sounds wrong, and whether the name joins (“BONK! What a heave!”) sound natural.</li>
<li><b>Anything else</b> about pace, energy or tone, for either voice.</li></ol>
<p class="muted">Settled at the first listen: Eleven v4, with each exchange voiced as one take.</p></div>
<h2>The exchanges</h2>${itemHtml}
${trailer.length ? `<h2>The trailer, for reference</h2><p class="muted">The same two voices as you recorded them for the demo video.</p>${trailerRows}` : ""}
<h2>Coin names</h2>
<p class="muted">Each name is its own clip in three tones. Under each button is what a speech-to-text model heard; amber means it didn't recognise the name, so listen to those first${flaggedNames.length ? ` (${flaggedNames.length})` : ""}. For names sent with a special spelling, the last column has the name as written, so you can pick whichever sounds right.</p>
<div class="wrap"><table><thead><tr><th>Coin</th><th>Said as</th><th>Rick, excited</th><th>Rick, dismayed</th><th>Val, calm</th><th>As written</th></tr></thead><tbody>${nameRows}</tbody></table></div>
<h2>Team names</h2><p class="muted">Each team name in one of Rick's lines.</p>${teamRows}
</main>
<script>
const audio = new Audio(); let on = null;
const stop = () => { audio.pause(); if (on) on.classList.remove("on"); on = null; };
audio.addEventListener("ended", stop);
document.addEventListener("click", (e) => {
  const b = e.target.closest("button.play"); if (!b) return;
  if (on === b) return stop();
  stop(); audio.src = b.dataset.src; audio.currentTime = 0; audio.play(); on = b; b.classList.add("on");
});
</script></body></html>`;
fs.writeFileSync(path.join(OUT, "index.html"), html);
fs.writeFileSync(
  path.join(OUT, "results.json"),
  JSON.stringify({ spent, results, lines: lineCheck.map(({ pcm: _p, ...c }) => c), names: nameCheck }, null, 1),
);

// ───────────────────────────────────────────── summary
console.log(`\nSpent ${spent} characters (account: ${after.used} of ${after.limit}).`);
for (const it of ITEMS) console.log(`  ${it.id.padEnd(10)} ${VKEYS.map((v) => `${v} ${results[it.id][v].secs.toFixed(1)}s${results[it.id][v].gaps ? ` gaps ${results[it.id][v].gaps!.slice(1).join("/")}ms` : ""}`).join("   ")}`);
const badLines = lineCheck.filter((c) => c.score < LINE_OK);
console.log(`Lines Whisper didn't match (score < ${LINE_OK}): ${badLines.length} of ${lineCheck.length}`);
for (const c of badLines) console.log(`  ${c.id}: "${c.expect}" → heard "${c.heard}" (${c.score.toFixed(2)})`);
console.log(`Names Whisper didn't recognise (v4 sheet): ${flaggedNames.length} of ${nameCheck.filter((x) => x.model === "eleven_v4" && x.form === "sheet").length}`);
for (const x of flaggedNames) console.log(`  ${x.tone.padEnd(4)} ${COIN_NAMES[x.coin].sym.padEnd(10)} → "${x.heard}"`);
console.log(`\nOpen: ${path.join(OUT, "index.html")}`);
