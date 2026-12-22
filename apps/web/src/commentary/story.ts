// The story of a match: what the commentators know, and the moments worth talking about.
// Fed with the same messages the match screen gets (every coin's pull, the score gap D, the clock).
import { animalOf, KO_GRACE_SECONDS, type Animal, type MatchResult, type MatchView, type Side } from "@tug/shared";
import type { CoinInfo, FinishStory, Herd, Matchup, Moment, Pair, Phase } from "./types";

/** Score gap (D) thresholds. KO is at 5.5; the rope reads as "at the mud's edge" from about 3.5. */
export const EDGE_D = 3.5;
export const ESCAPE_D = 2.5;
export const KO_THREAT_D = 4.5;
export const LEAD_D = 0.5;
export const CLOSE_D = 1.0;
export const DOMINANT_D = 2.5;
/** Change in one coin's pull (z) between its ticks. */
export const MOVE = { any: 0.25, normal: 0.45, big: 0.9, monster: 1.6 } as const;

const other = (s: Side): Side => (s === "A" ? "B" : "A");

export interface LullInfo {
  tip: { coin: string; from: "1h" | "24h" } | null;
  fact: Partial<Record<"up" | "down" | "quiet" | "biggest" | "smallest", string>>;
  carry: string | null;
  personaState: "working" | "struggling" | "even" | null;
}

export interface FinishInfo {
  kind: "ko" | "fulltime" | "draw";
  story: FinishStory;
  /** Every story this finish could tell, best first. */
  stories: FinishStory[];
  winner: Side | null;
  loser: Side | null;
  narrow: boolean;
  mvp: string | null;
  at: number;
}

export class Story {
  coins: Record<string, CoinInfo> = {};
  team: { A: string[]; B: string[] } = { A: [], B: [] };
  /** Voiced team names. */
  names: { A: string; B: string };
  mode: "cpu" | "pvp";
  persona: string | null;
  staked: boolean;
  matchup: Matchup = "mixed";
  memeHeavy = false;
  /** Each side's animal, and the pair of them. */
  animal: Record<Side, Animal>;
  herd: Herd;
  pair: Pair | null;

  t = -Infinity;
  z: Record<string, number> = {};
  D = 0;
  leader: Side | null = null;
  leaderSince = 0;
  firstLeadAt = -1;
  leadChanges = 0;
  lastLeadChangeAt = -1e9;
  firstMove = false;
  edge: Record<Side, { on: boolean; ever: boolean; at: number }> = { A: { on: false, ever: false, at: -1e9 }, B: { on: false, ever: false, at: -1e9 } };
  /** How far each side has trailed at worst (positive = behind by that much). */
  worst: Record<Side, number> = { A: 0, B: 0 };
  heaves: Record<string, number> = {};
  private lastMove: Record<string, { t: number; up: boolean }> = {};
  lastMoveAt = 0;
  /** When a blue chip last made a big pull (Val explains the rule right after one). */
  blueHeaveAt = -1e9;
  tip: { coin: string; at: number; from: "1h" | "24h"; paid: boolean } | null = null;
  mentioned = new Set<string>();
  ahead: Record<Side, number> = { A: 0, B: 0 };
  private koThreatAt: Record<Side, number> = { A: -1e9, B: -1e9 };
  private dominanceFor = -1;
  private comebackDone: Record<Side, boolean> = { A: false, B: false };
  private once = new Set<string>();
  finished: FinishInfo | null = null;

  constructor(view: MatchView, names: { A: string; B: string }) {
    this.names = names;
    this.mode = view.mode;
    this.persona = view.teams.B?.persona ?? null;
    this.staked = !!view.escrow && view.escrow.stakeLamports > 0;
    this.team = { A: view.teams.A.tokens, B: view.teams.B?.tokens ?? [] };
    this.animal = { A: animalOf(view.teams.A), B: animalOf(view.teams.B) };
    this.herd = this.animal.A !== this.animal.B ? "mixed" : (`${this.animal.A}s` as Herd);
    this.pair = this.animal.A !== this.animal.B ? ([this.animal.A, this.animal.B].sort().join("+") as Pair) : null;
    for (const side of ["A", "B"] as Side[])
      for (const id of this.team[side]) {
        const t = view.tokens[id];
        if (!t) continue;
        this.coins[id] = {
          id,
          sym: t.symbol,
          say: t.symbol,
          kind: "other",
          meme: t.tags?.includes("meme") ?? false,
          blue: t.tags?.includes("bluechip") ?? false,
          mcap: t.mcap,
          ch1h: t.ch1h,
          ch24h: t.ch24h,
          sigma1m: t.sigma1m,
          side,
        };
      }
    this.matchup = this.readMatchup();
  }

  private readMatchup(): Matchup {
    const count = (s: Side, f: (c: CoinInfo) => boolean) => this.team[s].filter((id) => this.coins[id] && f(this.coins[id])).length;
    const memeA = count("A", (c) => c.meme) >= 3;
    const memeB = count("B", (c) => c.meme) >= 3;
    const blueA = count("A", (c) => c.blue) >= 3;
    const blueB = count("B", (c) => c.blue) >= 3;
    this.memeHeavy = memeA || memeB;
    if ((memeA && blueB) || (memeB && blueA)) return "memeVsBlue";
    if (memeA && memeB) return "allMeme";
    if (blueA && blueB) return "allBlue";
    const median = (s: Side) => {
      const m = this.team[s].map((id) => this.coins[id]?.mcap ?? 0).sort((a, b) => a - b);
      return m[Math.floor(m.length / 2)] || 1;
    };
    const r = median("A") / median("B");
    return r >= 30 || r <= 1 / 30 ? "bigVsSmall" : "mixed";
  }

  phaseAt(t: number): Phase {
    if (this.finished) return "post";
    if (t < 0) return "pre";
    if (t < 15_000) return "opening";
    if (t < 45_000) return "middle";
    return "closing";
  }

  /** Which side is at the mud's edge right now, if any. */
  danger(): Side | null {
    return this.edge.A.on ? "A" : this.edge.B.on ? "B" : null;
  }

  private advance(t: number) {
    if (t > this.t && this.t >= 0 && this.leader) this.ahead[this.leader] += t - this.t;
    this.t = Math.max(this.t, t);
  }

  /** A price tick: one coin's new pull, plus the new score gap. */
  tick(t: number, id: string, z: Record<string, number>, D: number): Moment[] {
    this.advance(t);
    const out: Moment[] = [];
    const prev = this.z[id] ?? 0;
    const next = z[id] ?? 0;
    this.z = { ...z };
    const dz = next - prev;
    if (Math.abs(dz) >= MOVE.any) this.lastMoveAt = t;
    const c = this.coins[id];
    if (c && Math.abs(dz) >= MOVE.normal) {
      const size = Math.abs(dz) >= MOVE.monster ? "monster" : Math.abs(dz) >= MOVE.big ? "big" : "normal";
      const up = dz > 0;
      const first = !this.firstMove;
      this.firstMove = true;
      let hot = false;
      if (up) {
        this.heaves[id] = (this.heaves[id] ?? 0) + 1;
        hot = this.heaves[id] === 3;
      }
      const rescue = up && this.danger() === c.side;
      const lm = this.lastMove[id];
      const bounce = !!lm && lm.up !== up && t - lm.t <= 8000;
      this.lastMove[id] = { t, up };
      const tipped = !!this.tip && this.tip.coin === id && !this.tip.paid && size !== "normal";
      if (tipped) this.tip!.paid = true;
      if (up && c.blue && size !== "normal") this.blueHeaveAt = t;
      out.push({ kind: up ? "heave" : "slip", at: t, side: c.side, coin: id, size, first, hot, rescue, tipped, bounce });
    }

    this.D = D;
    this.worst.A = Math.max(this.worst.A, -D);
    this.worst.B = Math.max(this.worst.B, D);
    const want: Side | null = D >= LEAD_D ? "A" : D <= -LEAD_D ? "B" : null;
    if (want && want !== this.leader) {
      if (!this.leader) {
        this.leader = want;
        this.leaderSince = t;
        this.firstLeadAt = t;
        out.push({ kind: "lead", at: t, side: want, count: 0 });
      } else {
        this.leadChanges++;
        this.lastLeadChangeAt = t;
        this.leader = want;
        this.leaderSince = t;
        const comeback = !this.comebackDone[want] && (this.edge[want].ever || this.worst[want] >= ESCAPE_D);
        if (comeback) this.comebackDone[want] = true;
        // a pull by one of the new leader's coins swung it: one call covers both
        const by = c && c.side === want && dz >= MOVE.normal ? id : undefined;
        out.push({ kind: comeback ? "comeback" : "lead", at: t, side: want, count: this.leadChanges, coin: by });
      }
    }
    for (const s of ["A", "B"] as Side[]) {
      const behind = s === "A" ? -D : D;
      const e = this.edge[s];
      if (!e.on && behind >= EDGE_D && t - e.at > 8000) {
        e.on = true;
        e.ever = true;
        e.at = t;
        out.push({ kind: "edge", at: t, side: s });
      } else if (e.on && behind < ESCAPE_D) {
        e.on = false;
        if (t - e.at > 1500) out.push({ kind: "escape", at: t, side: s });
      }
      if (t >= KO_GRACE_SECONDS * 1000 && behind >= KO_THREAT_D && t - this.koThreatAt[s] > 10_000) {
        this.koThreatAt[s] = t;
        out.push({ kind: "koThreat", at: t, side: s });
      }
    }
    if (this.leader && t < 50_000 && Math.abs(D) >= DOMINANT_D && t - this.leaderSince >= 8000 && this.dominanceFor !== this.leaderSince) {
      this.dominanceFor = this.leaderSince;
      out.push({ kind: "dominance", at: t, side: this.leader });
    }
    return out;
  }

  /**
   * The clock: halfway, ten seconds, the final scramble. When the booth has gone quiet, "halfway" and "ten seconds"
   * may come a moment early rather than leave dead air (nobody hears "halfway" a second before the clock does).
   */
  clock(t: number, quiet = false): Moment[] {
    this.advance(t);
    const out: Moment[] = [];
    const at = (key: string, ms: number, ok = true) => {
      if (t >= ms && !this.once.has(key) && ok) {
        this.once.add(key);
        return true;
      }
      return false;
    };
    const early = quiet ? 1200 : 0;
    if (at("half", 30_000 - early)) out.push({ kind: "halfway", at: t });
    if (at("ten", 50_000 - early)) out.push({ kind: "ten", at: t });
    if (t >= 55_000 && t < 58_000 && at("scramble", 55_000)) out.push({ kind: "scramble", at: t });
    return out;
  }

  /** What Val could talk about right now. */
  lull(t: number): LullInfo {
    const ids = [...this.team.A, ...this.team.B].filter((id) => this.coins[id]);
    let tip: LullInfo["tip"] = null;
    if (!this.tip && t >= 2500 && t <= 20_000) {
      let best = 0;
      for (const id of ids) {
        const c = this.coins[id];
        const h1 = c.ch1h != null ? Math.abs(c.ch1h) / 100 / (c.sigma1m * Math.sqrt(60)) : 0;
        const d1 = c.ch24h != null ? Math.abs(c.ch24h) / 100 / (c.sigma1m * Math.sqrt(1440)) : 0;
        const [score, from] = h1 >= d1 ? [h1, "1h" as const] : [d1, "24h" as const];
        if (score > best && score >= 0.8) {
          best = score;
          tip = { coin: id, from };
        }
      }
    }
    const fresh = (id: string) => !this.mentioned.has(id);
    const fact: LullInfo["fact"] = {};
    // facts are about the whole field: the biggest coin is the biggest, whether or not it's been mentioned
    const top = (f: (c: CoinInfo) => number) => ids.slice().sort((a, b) => f(this.coins[b]) - f(this.coins[a]))[0];
    const up = top((c) => c.ch24h ?? -1e9);
    if (up && (this.coins[up].ch24h ?? 0) >= 8 && fresh(up)) fact.up = up;
    const down = top((c) => -(c.ch24h ?? 1e9));
    if (down && (this.coins[down].ch24h ?? 0) <= -8 && fresh(down)) fact.down = down;
    const quiet = ids.find((id) => fresh(id) && this.coins[id].ch24h != null && Math.abs(this.coins[id].ch24h!) < 0.8 && Math.abs(this.z[id] ?? 0) < 0.2);
    if (quiet) fact.quiet = quiet;
    const caps = ids.map((id) => this.coins[id].mcap).filter((m) => m > 0);
    if (caps.length && Math.max(...caps) / Math.min(...caps) >= 50) {
      const big = top((c) => c.mcap);
      const small = top((c) => -c.mcap);
      if (big && fresh(big)) fact.biggest = big;
      if (small && fresh(small)) fact.smallest = small;
    }
    let carry: string | null = null;
    if (this.leader) {
      const pull = this.team[this.leader].reduce((s, id) => s + (this.z[id] ?? 0), 0);
      const top = this.team[this.leader].filter(fresh).sort((a, b) => (this.z[b] ?? 0) - (this.z[a] ?? 0))[0];
      if (top && (this.z[top] ?? 0) >= 1.2 && (this.z[top] ?? 0) >= 0.45 * pull) carry = top;
    }
    const personaState = this.mode === "cpu" && this.persona ? (this.D <= -1 ? "working" : this.D >= 1 ? "struggling" : "even") : null;
    return { tip, fact, carry, personaState };
  }

  /** The match is over: how it ended and what story it told. */
  finish(r: MatchResult, t: number): FinishInfo {
    this.advance(t);
    this.D = r.D;
    const winner = r.winner === "draw" ? null : r.winner;
    const loser = winner ? other(winner) : null;
    const narrow = Math.abs(r.D) < 0.6;
    const stories: FinishStory[] = [];
    if (!winner) stories.push("draw");
    else {
      if (r.reason === "ko") stories.push("ko");
      if (this.edge[winner].ever || this.worst[winner] >= ESCAPE_D) stories.push("comeback");
      if (this.lastLeadChangeAt >= t - 6000 && this.leader === winner) stories.push("lastgasp");
      if (this.leadChanges >= 3) stories.push("seesaw");
      if (this.leadChanges === 0 && this.firstLeadAt >= 0 && this.firstLeadAt <= 12_000 && this.ahead[winner] >= 0.85 * Math.max(1, t - this.firstLeadAt)) stories.push("wire");
      if (narrow) stories.push("narrow");
      if (Math.abs(r.D) >= 3) stories.push("dominant");
      stories.push("plain");
    }
    const story = stories[0];
    const kind = !winner ? "draw" : r.reason === "ko" ? "ko" : "fulltime";
    const mvp = r.mvp && this.coins[r.mvp] ? r.mvp : null;
    this.finished = { kind, story, stories, winner, loser, narrow, mvp, at: t };
    return this.finished;
  }

  tipState(): "none" | "open" | "paid" | "missed" {
    if (!this.tip) return "none";
    if (this.tip.paid) return "paid";
    return this.finished ? "missed" : "open";
  }
}
