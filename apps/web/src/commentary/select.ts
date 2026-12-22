// Picking what to say: every unit lists its conditions; the most specific one that fits wins,
// favouring lines this player hasn't heard lately. Quiet spells pick a topic first, then a line.
import { COIN_NAMES } from "./names";
import { CLOSE_D, type FinishInfo, type LullInfo, type Story } from "./story";
import type { Cond, Moment, MomentKind, Phase, Unit } from "./types";

export interface Ctx {
  m: Moment;
  s: Story;
  phase: Phase;
  hist: { firstMatch: boolean; sessionFirst: boolean; rematch: boolean; revenge: boolean; streak: number };
  lull: LullInfo | null;
  fin: FinishInfo | null;
}

const is = <T,>(v: T | T[], x: T | undefined) => (Array.isArray(v) ? x !== undefined && v.includes(x) : v === x);
const coin = (c: Ctx) => (c.m.coin ? c.s.coins[c.m.coin] : undefined);
/** Political tokens only ever get neutral calls: no memecoin jokes. */
const political = (id?: string) => !!id && !!COIN_NAMES[id]?.political;

type Checks = { [K in keyof Required<Cond>]: (c: Ctx, v: Required<Cond>[K]) => boolean };
const CHECK: Checks = {
  phase: (c, v) => is(v, c.phase),
  size: (c, v) => is(v, c.m.size),
  first: (c, v) => !!c.m.first === v,
  hot: (c, v) => !!c.m.hot === v,
  rescue: (c, v) => !!c.m.rescue === v,
  tipped: (c, v) => !!c.m.tipped === v,
  bounce: (c, v) => !!c.m.bounce === v,
  byCoin: (c, v) => !!c.m.coin === v,
  danger: (c, v) => !!c.s.danger() === v,
  edgeEver: (c, v) => !!c.m.side && c.s.edge[c.m.side].ever === v,
  coinBlue: (c, v) => !!coin(c) && coin(c)!.blue === v,
  coinMeme: (c, v) => !!coin(c) && (coin(c)!.meme && !political(c.m.coin)) === v,
  close: (c, v) => Math.abs(c.s.D) < CLOSE_D === v,
  quiet: (c, v) => c.s.t - c.s.lastMoveAt >= 4000 === v,
  lcMin: (c, v) => (c.m.count ?? c.s.leadChanges) >= v,
  lcMax: (c, v) => (c.m.count ?? c.s.leadChanges) <= v,
  persona: (c, v) => c.s.persona === v,
  personaState: (c, v) => c.lull?.personaState === v,
  mode: (c, v) => c.s.mode === v,
  staked: (c, v) => c.s.staked === v,
  firstMatch: (c, v) => c.hist.firstMatch === v,
  sessionFirst: (c, v) => c.hist.sessionFirst === v,
  rematch: (c, v) => c.hist.rematch === v,
  revenge: (c, v) => c.hist.revenge === v,
  streakMin: (c, v) => c.hist.streak >= v,
  matchup: (c, v) => is(v, c.s.matchup),
  tip: (c, v) => c.s.tipState() === v && (v !== "none" || !!c.lull?.tip),
  tipFrom: (c, v) => c.lull?.tip?.from === v,
  fact: (c, v) => !!c.lull?.fact[v],
  carrying: (c, v) => !!c.lull?.carry === v,
  blueHeave: (c, v) => c.s.t - c.s.blueHeaveAt <= 12_000 === v,
  story: (c, v) => !!c.fin && is(v, c.fin.story),
  narrow: (c, v) => !!c.fin && c.fin.narrow === v,
  bonk: (c, v) => "bonk" in c.s.coins === v,
  memeHeavy: (c, v) => c.s.memeHeavy === v,
  mvp: (c, v) => !!c.fin?.mvp === v,
  firstLead: (c, v) => (c.m.kind === "lead" && c.m.count === 0) === v,
  herd: (c, v) => is(v, c.s.herd),
  pair: (c, v) => c.s.pair === v,
  sideAnimal: (c, v) => !!c.m.side && c.s.animal[c.m.side] === v,
  winnerAnimal: (c, v) => !!c.fin?.winner && c.s.animal[c.fin.winner] === v,
};

export function fits(when: Cond | undefined, c: Ctx): boolean {
  if (!when) return true;
  for (const k of Object.keys(when) as (keyof Cond)[]) {
    const check = CHECK[k] as (c: Ctx, v: unknown) => boolean;
    if (!check(c, when[k])) return false;
  }
  return true;
}
/** Conditions that only make a line's words true ("geckos" vs "dogs"): they choose between twins, so they don't
 *  make a line more specific than it was. */
const WORDING = new Set<string>(["herd", "pair", "sideAnimal"]);
const spec = (u: Unit) => (u.rank ?? 0) * 10 + (u.when ? Object.keys(u.when).filter((k) => !WORDING.has(k)).length : 0);

/** Seeded random numbers, so a match's commentary can be reproduced. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const seedOf = (s: string) => [...s].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) >>> 0;

/** Weighted random pick. */
function choose<T>(items: T[], weight: (t: T) => number, rand: () => number): T | null {
  const total = items.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  if (total <= 0) return items[0] ?? null;
  let r = rand() * total;
  for (const t of items) {
    r -= Math.max(0, weight(t));
    if (r <= 0) return t;
  }
  return items[items.length - 1] ?? null;
}

/** How highly each quiet-spell topic ranks when it's available, and how often it may come back in a match. */
const TOPIC: Record<string, { w: number; max: number }> = {
  tip: { w: 10, max: 1 },
  rule: { w: 8, max: 1 },
  persona: { w: 6, max: 1 },
  fact: { w: 5, max: 2 },
  carry: { w: 5, max: 2 },
  matchup: { w: 4, max: 1 },
  close: { w: 3, max: 2 },
  danger: { w: 7, max: 2 },
  banter: { w: 2.5, max: 1 },
  status: { w: 1, max: 6 },
};

export interface Memory {
  /** Unit ids already used this match. */
  used: Set<string>;
  /** Unit id → the match number it was last used in (across matches, on this device). */
  past: Record<string, number>;
  match: number;
  topics: Map<string, number>;
}

/** How many matches a unit is held back after it plays. */
const holdFor = (u: Unit) => (u.pri >= 3 || u.on === "intro.val" || u.on === "verdict" || u.turns.length > 1 ? 5 : 2);

export function pick(bank: readonly Unit[], kind: MomentKind, c: Ctx, mem: Memory, rand: () => number, allow?: (u: Unit) => boolean): Unit | null {
  let cands = bank.filter((u) => u.on === kind && fits(u.when, c) && (!allow || allow(u)));
  if (!cands.length) return null;
  if (kind === "lull") {
    const byTopic = new Map<string, Unit[]>();
    for (const u of cands) {
      const t = u.topic ?? "status";
      if ((mem.topics.get(t) ?? 0) >= (TOPIC[t]?.max ?? 1)) continue;
      byTopic.set(t, [...(byTopic.get(t) ?? []), u]);
    }
    const topics = [...byTopic.keys()].filter((t) => byTopic.get(t)!.some((u) => !mem.used.has(u.id)));
    const stale = (t: string) => byTopic.get(t)!.every((u) => mem.match - (mem.past[u.id] ?? -99) <= holdFor(u));
    const topic = choose(topics, (t) => (TOPIC[t]?.w ?? 1) * (mem.topics.has(t) ? 0.25 : 1) * (stale(t) ? 0.2 : 1), rand);
    if (!topic) return null;
    cands = byTopic.get(topic)!;
  }
  // never twice in a match while something else fits
  const unused = cands.filter((u) => !mem.used.has(u.id));
  if (unused.length) cands = unused;
  else if (kind === "lull" || kind.startsWith("react.") || kind === "pickup") return null;
  // most specific first, but a line heard in the last few matches gives way to a fresh, slightly more general one
  const age = (u: Unit) => mem.match - (mem.past[u.id] ?? -99);
  const levels = [...new Set(cands.map(spec))].sort((a, b) => b - a);
  const top = cands.filter((u) => spec(u) === levels[0]);
  // a ranked line (a rescue, a paid-off tip…) is never traded for a fresher generic one
  const floor = (levels[0] >= 10 ? 10 : 0) + 0;
  for (const lvl of levels) {
    if (lvl < floor || lvl < levels[0] - 2) break;
    const fresh = cands.filter((u) => spec(u) === lvl && age(u) > holdFor(u));
    if (fresh.length) return choose(fresh, (u) => (u.weight ?? 1) * Math.min(6, age(u)), rand);
  }
  return choose(top, (u) => (u.weight ?? 1) * Math.min(6, age(u)), rand);
}
