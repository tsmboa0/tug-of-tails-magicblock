// Day 2: voices the whole line bank with ElevenLabs, checks every clip, masters it and writes it where the game
// loads it: apps/web/public/commentary/<clip>.m4a plus manifest.json. See docs/COMMENTARY.md §9.
// Settled at the voice test: Eleven v4, exchanges in one take, Val with no delivery cue (version F).
//   - An exchange (a unit with both voices) is one take, cut where the speaker changes or a coin's name goes in.
//   - A reply (Val after a heave, a verdict, Rick's sign-off…) is voiced straight after a sample of what it
//     answers, then cut out, so it sounds like a reply.
//   - A call is its own take; a speaker's back-to-back lines are one clip (clipGroups).
//   - Coin names are voiced in runs of 24 per tone and split at the pauses between them.
// Every take is cached (commentary/cache/), so a re-run only pays for what changed. Clips that fail the checks are
// voiced again, up to twice; whatever still fails is listed in commentary/out/generate-report.md.
// Run: pnpm commentary:generate [--dry]
import fs from "node:fs";
import path from "node:path";
import { BANK } from "../apps/web/src/commentary/bank.ts";
import { COIN_NAMES, TEAM_NAMES, clipGroups, coinLead, estimateMs, fillNames, groupVoiced, lineClip, nameClip, stripTags, teamParts, tickerWord } from "../apps/web/src/commentary/names.ts";
import { TEAM_NUMBERS, TEAM_TONES, teamClip, type TeamTone } from "../packages/shared/src/index.ts";
import type { MomentKind, Tone, Unit, Who } from "../apps/web/src/commentary/types.ts";
import { LINE_OK, NAME_OK, lineScore, nameScore, timeWords, transcribe, transcribeWords, type Heard } from "./voice/check.ts";
import { STABILITY, lineText, nameText, speakable } from "./voice/delivery.ts";
import { VOICES, isCached, reqChars, subscription, takeAll, type DialogueReq, type Take } from "./voice/eleven.ts";
import * as pcm from "./voice/pcm.ts";
import { alignedCuts, pauseCuts, region, type Cut } from "./voice/takes.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PUBLIC = path.join(ROOT, "apps/web/public/commentary");
const WORK = path.join(ROOT, "commentary/out/generate");
const REPORT = path.join(ROOT, "commentary/out/generate-report.md");
const MODEL = "eleven_v4" as const;
const DRY = process.argv.includes("--dry");
const MAX_RETAKES = 2;
const SLOTS = ["team", "A", "B", "winner", "loser", "leader"];
const TEAMS = Object.keys(TEAM_NAMES);
const KBPS = 64;

/** What a reply answers: voiced first in the same take, so the reply sounds like one, then cut away. */
const CONTEXT: Partial<Record<MomentKind, { who: Who; text: string }>> = {
  "intro.val": { who: "rick", text: "[excited] Sticky Fingers… against Steady Stella!" },
  "react.heave": { who: "rick", text: "[excited] What a heave!" },
  "react.slip": { who: "rick", text: "[excited] Big slip!" },
  "react.lead": { who: "rick", text: "[excited] Lead change! Sticky Fingers in front!" },
  "react.edge": { who: "rick", text: "[tense] Sliding… sliding… Steady Stella at the edge of the mud!" },
  "react.tip": { who: "rick", text: "[excited] There it is! You called it, Val!" },
  "react.comeback": { who: "rick", text: "[excited] What a turnaround! Captain Grip is back in front!" },
  "react.ten": { who: "rick", text: "[excited] Ten seconds! Dig those toes in!" },
  verdict: { who: "rick", text: "[excited] That's full time! Sticky Fingers win it!" },
  "verdict.tip": { who: "rick", text: "[excited] That's full time! Sticky Fingers win it!" },
  signoff: { who: "val", text: "That could've gone either way." },
  pickup: { who: "rick", text: "[excited] Sorry, Val! To the rescue!" },
  interrupt: { who: "val", text: "So, wild memecoins against steady blue chips. One of these plans is about to—" },
};

// ───────────────────────────────────────────── the plan
interface ClipPlan {
  id: string;
  who: Who;
  kind: "line" | "name";
  /** What should be heard (for the check), and accepted spellings for names. */
  expect: string;
  /** The words the caption shows. */
  show: string;
  forms?: string[];
  laughs: boolean;
  /** The take that voices it (its first appearance). */
  src: number;
  /** Where it comes from in the bank, for the report. */
  where: string;
}
interface TakePlan {
  key: string;
  req: DialogueReq;
  /** The clip each input belongs to (a clip can span several inputs), or null for a reply's context. */
  owner: (string | null)[];
  kind: "line" | "names";
}
const clips = new Map<string, ClipPlan>();
const takes: TakePlan[] = [];

/** `{wins/win}` agrees with the team name before it, so that name has to be in the same line. */
function checkAgreement(u: Unit, text: string) {
  const at = text.search(/\{[^}]*\/[^}]*\}/);
  if (at >= 0 && !/\{\w+\}/.test(text.slice(0, at))) throw new Error(`${u.id}: "${text}" needs a team name before its {x/y}`);
}

function planTake(u: Unit, seg: number[][], fill: Record<string, string>, withContext: boolean) {
  const energyOf = (who: Who) => u.energy ?? (who === "rick" ? 2 : 1);
  const here = seg.map((g) => {
    const who = u.turns[g[0]].who;
    const voiced = groupVoiced(u.turns, g, fill);
    return { g, who, voiced, id: lineClip(who, energyOf(who), voiced) };
  });
  // Clips already voiced elsewhere aren't voiced again at the end of a take (Val's reply after each team's
  // "{leader} in control!" is needed once).
  while (here.length && clips.has(here[here.length - 1].id)) here.pop();
  if (!here.length) return;
  const ti = takes.length;
  const inputs: DialogueReq["inputs"] = [];
  const owner: (string | null)[] = [];
  const ctx = withContext ? CONTEXT[u.on] : undefined;
  if (ctx) {
    inputs.push({ voice: VOICES[ctx.who], text: ctx.text });
    owner.push(null);
  }
  for (const h of here) {
    for (const [n, k] of h.g.entries()) {
      const t = u.turns[k];
      checkAgreement(u, t.text);
      // A line that continues in the same breath keeps the delivery it's in; only the first gets the default cue.
      const filled = fillNames(t.text, fill);
      inputs.push({ voice: VOICES[t.who], text: n === 0 ? lineText(t.who, u, filled) : speakable(filled) });
      owner.push(h.id);
    }
    if (!clips.has(h.id))
      clips.set(h.id, { id: h.id, who: h.who, kind: "line", expect: stripTags(h.voiced), show: stripTags(h.voiced), laughs: /\[(laugh|chuckl|giggl)/i.test(h.voiced), src: ti, where: u.id });
  }
  const name = Object.values(fill)[0];
  takes.push({ key: `${u.id}${name ? ` (${name})` : ""}`, req: { kind: "dialogue", model: MODEL, stability: STABILITY, inputs }, owner, kind: "line" });
}

for (const u of BANK) {
  const groups = clipGroups(u.turns);
  // One take per segment: a new segment starts where one speaker's lines were split only to keep two team names
  // apart (there's no pause to cut at there).
  const segs: number[][][] = [];
  groups.forEach((g, gi) => {
    const prev = groups[gi - 1];
    if (!prev || (u.turns[prev[0]].who === u.turns[g[0]].who && !u.turns[g[0]].coin)) segs.push([g]);
    else segs[segs.length - 1].push(g);
  });
  segs.forEach((seg, si) => {
    const raw = seg.flat().map((k) => u.turns[k].text).join(" ");
    const keys = SLOTS.filter((s) => raw.includes(`{${s}}`));
    if (keys.length > 1) throw new Error(`${u.id}: one take can't carry two team names (${keys.join(", ")})`);
    const fills = keys.length ? TEAMS.map((n) => ({ [keys[0]]: n })) : [{}];
    for (const fill of fills) planTake(u, seg, fill, si === 0);
  });
}

// The words around a team's name when Rick calls it out ("Team 12", a typed name): each voiced once, on its own.
for (const u of BANK)
  for (const g of clipGroups(u.turns)) {
    const parts = teamParts(g.map((k) => u.turns[k].text).join(" "));
    if (!parts) continue;
    const who = u.turns[g[0]].who;
    const energy = u.energy ?? (who === "rick" ? 2 : 1);
    for (const p of parts) {
      if ("slot" in p) continue;
      const id = lineClip(who, energy, p.voiced);
      if (clips.has(id)) continue;
      const ti = takes.length;
      clips.set(id, { id, who, kind: "line", expect: stripTags(p.voiced), show: stripTags(p.voiced), laughs: false, src: ti, where: `${u.id} (around a team name)` });
      takes.push({ key: `${u.id} words`, req: { kind: "dialogue", model: MODEL, stability: STABILITY, inputs: [{ voice: VOICES[who], text: lineText(who, u, p.voiced) }] }, owner: [id], kind: "line" });
    }
  }

// Default team names, "Team 1" to "Team ${TEAM_NUMBERS}": Rick's shout and his build-up, 24 a take like the coins.
const TEAM_READ: Record<TeamTone, (n: string) => string> = { call: (n) => `[excited] ${n}!`, intro: (n) => `${n}…` };
const NUMBERED = Array.from({ length: TEAM_NUMBERS }, (_, i) => `Team ${i + 1}`);
for (const tone of TEAM_TONES)
  for (let i = 0; i < NUMBERED.length; i += 24) {
    const batch = NUMBERED.slice(i, i + 24);
    const ti = takes.length;
    const owner = batch.map((n) => teamClip(tone, n));
    batch.forEach((n, j) => clips.set(owner[j], { id: owner[j], who: "rick", kind: "name", expect: n, show: `${n}${tone === "call" ? "!" : "…"}`, forms: [n], laughs: false, src: ti, where: `${n} (${tone})` }));
    takes.push({ key: `teams ${tone} ${i / 24 + 1}`, req: { kind: "dialogue", model: MODEL, stability: STABILITY, inputs: batch.map((n) => ({ voice: VOICES.rick, text: TEAM_READ[tone](n) })) }, owner, kind: "names" });
  }
// Numbers Rick read digit by digit in their batch ("Team one two one"): voiced again on their own, spelled out. Their
// batch keeps its request (so it stays cached) but gives these clips up.
const SPELL_OUT = [121, 123, 156];
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const inWords = (n: number): string => {
  const under100 = (k: number) => (k < 20 ? ONES[k] : `${TENS[Math.floor(k / 10)]}${k % 10 ? `-${ONES[k % 10]}` : ""}`);
  return n < 100 ? under100(n) : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${under100(n % 100)}` : ""}`;
};
for (const n of SPELL_OUT)
  for (const tone of TEAM_TONES) {
    const name = `Team ${n}`;
    const id = teamClip(tone, name);
    const plan = clips.get(id);
    if (!plan) continue;
    const old = takes[plan.src];
    old.owner = old.owner.map((o) => (o === id ? null : o));
    plan.src = takes.length;
    takes.push({ key: `${name} ${tone}, spelled out`, req: { kind: "dialogue", model: MODEL, stability: STABILITY, inputs: [{ voice: VOICES.rick, text: TEAM_READ[tone](`Team ${inWords(n)}`) }] }, owner: [id], kind: "names" });
  }

// Coin names: one run per voice and tone the bank uses, 24 names a take.
const nameTones = [...new Set(BANK.flatMap((u) => u.turns.filter((t) => t.coin).map((t) => `${t.who}:${t.coin}`)))];
const COINS = Object.keys(COIN_NAMES);
for (const key of nameTones) {
  const [who, tone] = key.split(":") as [Who, Tone];
  for (let i = 0; i < COINS.length; i += 24) {
    const batch = COINS.slice(i, i + 24);
    const ti = takes.length;
    const owner = batch.map((c) => nameClip(who, tone, c));
    batch.forEach((c, j) => {
      const n = COIN_NAMES[c];
      clips.set(owner[j], { id: owner[j], who, kind: "name", expect: n.say, show: coinLead(c, tone, n.sym), forms: [n.say, n.tts ?? "", n.sym], laughs: false, src: ti, where: `${n.sym} (${tone})` });
    });
    const inputs = batch.map((c) => ({ voice: VOICES[who], text: nameText(COIN_NAMES[c].tts ?? COIN_NAMES[c].say, tone) }));
    takes.push({ key: `names ${who} ${tone} ${i / 24 + 1}`, req: { kind: "dialogue", model: MODEL, stability: STABILITY, inputs }, owner, kind: "names" });
  }
}

// ───────────────────────────────────────────── cost, then voicing
const fresh = takes.filter((t) => !isCached(t.req));
const cost = fresh.reduce((s, t) => s + reqChars(t.req), 0);
const lineTakes = takes.filter((t) => t.kind === "line");
console.log(`Plan: ${clips.size} clips from ${takes.length} takes (${lineTakes.length} line takes, ${takes.length - lineTakes.length} name takes).`);
console.log(`  replies with a sample before them: ${takes.filter((t) => t.owner[0] === null).length}`);
// ElevenLabs has billed about 40% of the characters sent on every run so far; budget 60% to be safe.
const BILLED = 0.6;
const expected = Math.round(cost * BILLED);
console.log(`Characters to send now: ${cost} (${fresh.length} takes not yet voiced); budgeting ${expected} credits.`);
const before = await subscription();
console.log(`Account: ${before.used} of ${before.limit} used, ${before.limit - before.used} left.`);
if (expected > before.limit - before.used) throw new Error("Not enough credits for this run.");
if (DRY) process.exit(0);

fs.mkdirSync(WORK, { recursive: true });
let done = 0;
const progress = (t: Take) => {
  done++;
  if (!t.cached && done % 10 === 0) process.stdout.write(`  voiced ${done}/${takes.length}\r`);
};
const result = await takeAll(
  takes.map((t) => t.req),
  3,
  progress,
);
// Let the last download's callback finish before the long synchronous work starts.
await new Promise((ok) => setImmediate(ok));

// ───────────────────────────────────────────── cutting, mastering, checking
interface Got {
  pcm: Float32Array;
  /** The take it was cut from. */
  take: string;
  /** The pause before it in its take (ms), when something came before it. */
  gap?: number;
  heard?: string;
  score?: number;
  problems: string[];
}

/**
 * Masters a whole take (so every clip in it shares one gain), returning PCM at the same positions. Mastered takes
 * are kept in commentary/out/generate/mastered/, so a re-run only masters new takes.
 */
const MASTERED = path.join(WORK, "mastered");
function masterTake(t: Take): { raw: Float32Array; m: Float32Array } {
  const raw = pcm.decode(t.mp3);
  const kept = path.join(MASTERED, `${t.id}.f32`);
  if (fs.existsSync(kept)) return { raw, m: pcm.load(kept) };
  const inWav = path.join(WORK, `take-${t.id}.wav`);
  const outWav = path.join(WORK, `take-${t.id}-m.wav`);
  pcm.encode(raw, inWav);
  try {
    pcm.master(inWav, outWav);
  } catch {
    pcm.encode(pcm.peakTo(raw, -3), outWav, pcm.CHAIN);
  }
  const m = pcm.decode(outWav);
  fs.rmSync(inWav, { force: true });
  fs.rmSync(outWav, { force: true });
  fs.mkdirSync(MASTERED, { recursive: true });
  pcm.save(m, kept);
  return { raw, m };
}

/** Cuts one take into the clips it owns. Split points come from the raw take; the sound from the mastered one. */
function cutTake(ti: number, t: Take): Map<string, Got> {
  const plan = takes[ti];
  const { raw, m } = masterTake(t);
  const from = (r: Cut) => pcm.fade(m.subarray(r.start, Math.min(m.length, r.end)));
  const got = new Map<string, Got>();
  if (plan.kind === "names") {
    // Split at the pauses between names; if a run has too few pauses, the timings are a rough fallback and the
    // check will catch any name that landed in the wrong clip.
    let cuts: number[];
    try {
      cuts = pauseCuts(raw, plan.owner.length);
    } catch {
      cuts = alignedCuts(t, raw);
    }
    plan.owner.forEach((id, k) => id && got.set(id, { pcm: from(region(raw, cuts[k], cuts[k + 1])), take: t.id, problems: [] }));
    return got;
  }
  const cuts = alignedCuts(t, raw);
  let prevEnd: number | null = null;
  for (let k = 0; k < plan.owner.length; ) {
    let j = k;
    while (j + 1 < plan.owner.length && plan.owner[j + 1] === plan.owner[k]) j++;
    const r = region(raw, cuts[k], cuts[j + 1]);
    const id = plan.owner[k];
    if (id) got.set(id, { pcm: from(r), take: t.id, gap: prevEnd === null ? undefined : Math.round(((r.start - prevEnd) / pcm.SR) * 1000), problems: [] });
    prevEnd = r.end;
    k = j + 1;
  }
  return got;
}

/** Everything but the words: length against what the line should take, and no long silence inside. */
function soundProblems(c: ClipPlan, x: Float32Array): string[] {
  const p: string[] = [];
  const ms = pcm.seconds(x) * 1000;
  if (c.kind === "line") {
    const est = estimateMs(c.who, c.expect);
    if (ms > est * 2.4 + 600) p.push(`too long (${Math.round(ms)} ms, expected about ${est})`);
    if (ms < est * 0.4) p.push(`too short (${Math.round(ms)} ms, expected about ${est})`);
  } else if (ms > 2600) p.push(`name too long (${Math.round(ms)} ms)`);
  const longest = pcm.pauses(x, 900);
  if (longest.length) p.push(`a ${Math.round((longest[0][1] - longest[0][0]) * 1000)} ms silence inside`);
  return p;
}

/** What Whisper heard, per take and clip, kept between runs so only new clips are listened to. */
const HEARD = path.join(WORK, "heard.json");
const heardKept: Record<string, string> = fs.existsSync(HEARD) ? JSON.parse(fs.readFileSync(HEARD, "utf8")) : {};

function check(ids: string[], got: Map<string, Got>) {
  const key = (id: string) => `${got.get(id)!.take}:${id}`;
  const fresh = ids.filter((id) => heardKept[key(id)] === undefined);
  if (fresh.length) {
    console.log(`  listening to ${fresh.length} clips (${ids.length - fresh.length} already heard)…`);
    const heard = transcribe(
      fresh.map((id) => ({ id, pcm: got.get(id)!.pcm })),
      path.join(WORK, "stt"),
    );
    for (const id of fresh) heardKept[key(id)] = heard[id] ?? "";
    fs.writeFileSync(HEARD, JSON.stringify(heardKept));
  }
  for (const id of ids) {
    const c = clips.get(id)!;
    const g = got.get(id)!;
    g.heard = heardKept[key(id)];
    g.score = c.kind === "name" ? nameScore(c.forms!, g.heard) : lineScore(c.expect, g.heard, c.laughs);
    g.problems = soundProblems(c, g.pcm);
    if (g.score < (c.kind === "name" ? NAME_OK : LINE_OK)) g.problems.unshift(`heard "${g.heard}"`);
  }
}

const final = new Map<string, Got>();
const cutAll = (ts: Take[], which: number[]) => {
  const got = new Map<string, Got>();
  which.forEach((ti, n) => {
    for (const [id, g] of cutTake(ti, ts[ti])) if (clips.get(id)!.src === ti) got.set(id, g);
    if ((n + 1) % 50 === 0) console.log(`  cut ${n + 1}/${which.length}`);
  });
  return got;
};
console.log(`\nCutting and mastering ${takes.length} takes…`);
let got = cutAll(
  result,
  takes.map((_, i) => i),
);
console.log(`Checking ${got.size} clips…`);
check([...got.keys()], got);
for (const [id, g] of got) final.set(id, g);

// ───────────────────────────────────────────── the game's files and the report
// Written after the first pass and again after each round of retakes, so a failure later never leaves the game
// without voices.
fs.mkdirSync(PUBLIC, { recursive: true });
const manifest: Record<string, [number] | [number, number]> = {};
function writeClips(ids: Iterable<string>) {
  for (const id of ids) {
    const g = final.get(id)!;
    pcm.encode(g.pcm, path.join(PUBLIC, `${id}.m4a`), undefined, KBPS);
    const ms = Math.round(pcm.seconds(g.pcm) * 1000);
    manifest[id] = g.gap === undefined ? [ms] : [ms, g.gap];
  }
  for (const f of fs.readdirSync(PUBLIC)) if (f.endsWith(".m4a") && !final.has(f.slice(0, -4))) fs.rmSync(path.join(PUBLIC, f));
  fs.writeFileSync(path.join(PUBLIC, "manifest.json"), JSON.stringify({ v: 1, model: MODEL, made: new Date().toISOString(), clips: manifest }));
}
async function report(rounds: number) {
  const after = await subscription();
  const bytes = fs.readdirSync(PUBLIC).reduce((s, f) => s + fs.statSync(path.join(PUBLIC, f)).size, 0);
  const flagged = [...final].filter(([, g]) => g.problems.length);
  const rows = flagged.map(([id, g]) => {
    const c = clips.get(id)!;
    return `| \`${id}\` | ${c.who} | ${c.where} | ${c.expect.replace(/\|/g, "/")} | ${g.problems.join("; ").replace(/\|/g, "/")} |`;
  });
  fs.writeFileSync(
    REPORT,
    [
      `# Voice generation report`,
      ``,
      `Made ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC with ${MODEL}.`,
      ``,
      `- Clips: ${final.size} (${[...clips.values()].filter((c) => c.kind === "line").length} lines, ${[...clips.values()].filter((c) => c.kind === "name").length} coin names), ${(bytes / 1e6).toFixed(1)} MB in \`apps/web/public/commentary/\``,
      `- ElevenLabs: ${after.used - before.used} credits this run; ${after.used} of ${after.limit} used.`,
      `- Still flagged after ${rounds} of ${MAX_RETAKES} rounds of retakes: ${flagged.length}`,
      ``,
      flagged.length ? `| Clip | Who | Where | Line | Why |\n|---|---|---|---|---|\n${rows.join("\n")}` : `Nothing flagged.`,
      ``,
    ].join("\n"),
  );
  console.log(`Wrote ${final.size} clips (${(bytes / 1e6).toFixed(1)} MB), ${flagged.length} flagged. Credits this run: ${after.used - before.used}. Report: ${REPORT}`);
}
writeClips(final.keys());
await report(0);

// Retakes: voice a failing clip's take again (new seed) and keep whichever version checks out best.
for (let round = 1; round <= MAX_RETAKES; round++) {
  const failing = [...final].filter(([, g]) => g.problems.length).map(([id]) => id);
  if (!failing.length) break;
  const redo = [...new Set(failing.map((id) => clips.get(id)!.src))];
  console.log(`Retake ${round}: ${failing.length} clips fail, voicing ${redo.length} takes again…`);
  const again = await takeAll(
    redo.map((ti) => ({ ...takes[ti].req, retake: round })),
    3,
  );
  await new Promise((ok) => setImmediate(ok));
  const retaken = new Map<string, Got>();
  redo.forEach((ti, i) => {
    for (const [id, g] of cutTake(ti, again[i])) if (clips.get(id)!.src === ti && failing.includes(id)) retaken.set(id, g);
  });
  check([...retaken.keys()], retaken);
  const changed: string[] = [];
  for (const [id, g] of retaken) {
    const old = final.get(id)!;
    const better = g.problems.length < old.problems.length || (g.problems.length === old.problems.length && (g.score ?? 0) > (old.score ?? 0));
    if (better) {
      final.set(id, g);
      changed.push(id);
    }
  }
  writeClips(changed);
  await report(round);
}

// ───────────────────────────────────────────── hand fixes
// Cuts that kept the tail of the line voiced just before them in the same take ("…fetch a towel." then "Good dog."):
// everything up to the clip's first real pause goes. Listed by hand once the check flags them; the trimmed clip gets
// its own take label, so Whisper hears it again and the captions time it again.
// "Good dog." and "What a frog." (verdict praise) each kept "…towel" from the KO verdict voiced before them
const LEAD_BLEED = ["ln3bo8s", "lw10v3g"];
const trimmed: string[] = [];
for (const id of LEAD_BLEED) {
  const g = final.get(id);
  if (!g) continue;
  const gap = pcm.pauses(g.pcm, 250).find(([a]) => a > 0.05 && a < 1.5);
  if (!gap) continue;
  final.set(id, { ...g, pcm: g.pcm.subarray(Math.round(Math.max(gap[0], gap[1] - 0.12) * pcm.SR)), take: `${g.take}~lead`, problems: [] });
  trimmed.push(id);
}
if (trimmed.length) {
  check(trimmed, final);
  writeClips(trimmed);
  await report(MAX_RETAKES);
}

// ───────────────────────────────────────────── captions: when each word is said
// Whisper listens to every final clip for word timings (kept between runs), lined up with the script's own words.
const WORDS_KEPT = path.join(WORK, "words.json");
const wordsKept: Record<string, Heard> = fs.existsSync(WORDS_KEPT) ? JSON.parse(fs.readFileSync(WORDS_KEPT, "utf8")) : {};
const wkey = (id: string) => `${final.get(id)!.take}:${id}`;
const untimed = [...final.keys()].filter((id) => !wordsKept[wkey(id)]);
if (untimed.length) {
  console.log(`Timing the words of ${untimed.length} clips for the captions…`);
  const heardWords = transcribeWords(
    untimed.map((id) => ({ id, pcm: final.get(id)!.pcm })),
    path.join(WORK, "stt-words"),
  );
  for (const id of untimed) wordsKept[wkey(id)] = heardWords[id] ?? { text: "", words: [] };
  fs.writeFileSync(WORDS_KEPT, JSON.stringify(wordsKept));
}
const captions: Record<string, [string, number, number][]> = {};
for (const [id, g] of final) {
  const script = clips.get(id)!.show.split(/\s+/).filter(Boolean).map(tickerWord);
  captions[id] = timeWords(script, wordsKept[wkey(id)], Math.round(pcm.seconds(g.pcm) * 1000));
}
fs.writeFileSync(path.join(PUBLIC, "captions.json"), JSON.stringify({ v: 1, clips: captions }));
console.log(`Captions: ${Object.keys(captions).length} clips timed.`);
console.log("Done.");
