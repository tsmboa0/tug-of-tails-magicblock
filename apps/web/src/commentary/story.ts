// The story of a match: what the commentators know, and the moments worth talking about.
// Fed with the same messages the match screen gets (every coin's pull, the score gap D, the clock).
import { animalOf, KO_GRACE_SECONDS, type Animal, type MatchResult, type MatchView, type Side } from "@tug/shared";
import type { CoinInfo, FinishStory, Herd, Matchup, Moment, Pair, Phase } from "./types";

/** Score gap (D) thresholds. KO is at 5.5. The arena eases the rope (|rope|^0.72), so a side already looks
 *  at the mud's edge from about 3.2: that's when Rick calls it. */
export const EDGE_D = 3.2;
export const ESCAPE_D = 2.2;
export const KO_THREAT_D = 4.5;
export const LEAD_D = 0.5;
export const CLOSE_D = 1.0;
export const DOMINANT_D = 2.5;
/** How far one coin's pull (z) moved: within a few seconds, from its low (or high) to where it settled.
 *  Prices can arrive several times a second (one tick carries a sliver of a move) or every few seconds (one tick
 *  carries all of it); measuring over a short window reads both the same way. */
export const MOVE = { any: 0.25, normal: 0.45, big: 0.9, monster: 1.6 } as const;
/** The window a move is measured over, and how long a move may keep growing before it's called. */
const MOVE_WINDOW_MS = 6000;
const MOVE_SETTLE_MS = 450;
const MOVE_HOLD_MS = 1300;
/** A settled move must hold this long (no fall back past halfway) before it's called: a price that flickers
 *  between two levels cancels itself. A coin that flips back and forth is noise for a while, not news. */
const MOVE_CONFIRM_MS = 600;
const MONSTER_CONFIRM_MS = 1200;
/** How long a new leader, the mud's edge and an escape must hold before they're called (a twitching rope). */
const LEAD_HOLD_MS = 700;
const EDGE_HOLD_MS = 500;
const ESCAPE_HOLD_MS = 800;
/** A flickering coin counts towards the score gap the commentators follow with its smoothed pull. */
const STEADY_TAU_MS = 1500;
const COIN_CALL_GAP_MS = 4000;
const JITTER_FLIPS = 2;
const JITTER_QUIET_MS = 10_000;
/** Seconds of rope (D) history for telling a moving match from a quiet one. */
const QUIET_WINDOW_MS = 3000;
const QUIET_D = 0.35;
type Sample = { t: number; z: number };
type Pending = { up: boolean; base: number; peak: number; crossedAt: number; grewAt: number; settledAt?: number };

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
  /** Each coin's recent pulls, and a move in progress (called once it settles). */
  private hist: Record<string, Sample[]> = {};
  private pending: Record<string, Pending | undefined> = {};
  /** When each coin was last called, and coins muted as noise. */
  private calledAt: Record<string, number> = {};
  private jitterUntil: Record<string, number> = {};
  private dirs: Record<string, { t: number; up: boolean }[]> = {};
  private leadPending: { side: Side; at: number } | null = null;
  private ema: Record<string, number> = {};
  private emaAt = -Infinity;
  private edgeSince: Record<Side, number | null> = { A: null, B: null };
  private escapeSince: Record<Side, number | null> = { A: null, B: null };
  private dHist: Sample[] = [];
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

  /** A price tick: new pulls (one coin's, or every coin's at once), plus the new score gap. */
  tick(t: number, _id: string, z: Record<string, number>, D: number): Moment[] {
    this.advance(t);
    const out: Moment[] = [];
    this.z = { ...z };
    // every coin against its own recent pulls: an update may move several at once
    for (const cid of Object.keys(this.coins)) this.track(cid, t, z[cid] ?? 0);
    out.push(...this.settle(t));
    this.trackD(t, D);
    // the gap the commentators follow: a coin flagged as flickering counts with its smoothed pull
    const a = this.emaAt === -Infinity ? 1 : 1 - Math.exp(-(t - this.emaAt) / STEADY_TAU_MS);
    this.emaAt = t;
    let steady = 0;
    for (const cid of Object.keys(this.coins)) {
      const zc = z[cid] ?? 0;
      this.ema[cid] = this.ema[cid] === undefined ? zc : this.ema[cid] + a * (zc - this.ema[cid]);
      const v = (this.jitterUntil[cid] ?? 0) > t ? this.ema[cid] : zc;
      steady += this.coins[cid].side === "A" ? v : -v;
    }
    D = steady;
    this.D = D;
    this.worst.A = Math.max(this.worst.A, -D);
    this.worst.B = Math.max(this.worst.B, D);
    const want: Side | null = D >= LEAD_D ? "A" : D <= -LEAD_D ? "B" : null;
    if (want && want !== this.leader) {
      if (!this.leadPending || this.leadPending.side !== want) this.leadPending = { side: want, at: t };
    } else if (this.leadPending && want !== this.leadPending.side) {
      this.leadPending = null; // it fell back before it held
    }
    out.push(...this.confirmLead(t));
    for (const s of ["A", "B"] as Side[]) {
      const behind = s === "A" ? -D : D;
      const e = this.edge[s];
      this.edgeSince[s] = behind >= EDGE_D ? (this.edgeSince[s] ?? t) : null;
      this.escapeSince[s] = behind < ESCAPE_D ? (this.escapeSince[s] ?? t) : null;
      if (!e.on && this.edgeSince[s] !== null && t - this.edgeSince[s]! >= EDGE_HOLD_MS && t - e.at > 4000) {
        e.on = true;
        e.ever = true;
        e.at = t;
        out.push({ kind: "edge", at: t, side: s });
      } else if (e.on && this.escapeSince[s] !== null && t - this.escapeSince[s]! >= ESCAPE_HOLD_MS) {
        e.on = false;
        if (t - e.at > 1500) out.push({ kind: "escape", at: t, side: s });
      }
      if (t >= KO_GRACE_SECONDS * 1000 && behind >= KO_THREAT_D && t - this.koThreatAt[s] > 6000) {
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


  /** Record a coin's pull and start (or grow) a move once it has gone far enough within the window. */
  private track(cid: string, t: number, zc: number) {
    const h = (this.hist[cid] ??= []);
    if (!h.length || h[h.length - 1].z !== zc) h.push({ t, z: zc });
    // keep the pull the coin had when the window opened: a coin that sat still and then jumps is measured from there
    while (h.length > 2 && t - h[1].t > MOVE_WINDOW_MS) h.shift();
    const p = this.pending[cid];
    if (p) {
      if (p.up ? zc > p.peak : zc < p.peak) {
        p.peak = zc;
        p.grewAt = t;
      } else if (Math.abs(zc - p.base) < Math.abs(p.peak - p.base) / 2) {
        // it fell back: a flicker, not a pull (the move and its reversal both count)
        this.direction(cid, p.crossedAt, p.up);
        this.direction(cid, t, !p.up);
        this.consume(cid, t, zc);
      }
      return;
    }
    let low = Infinity;
    let high = -Infinity;
    for (const x of h) {
      if (x.z < low) low = x.z;
      if (x.z > high) high = x.z;
    }
    if (zc - low >= MOVE.normal) this.pending[cid] = { up: true, base: low, peak: zc, crossedAt: t, grewAt: t };
    else if (high - zc >= MOVE.normal) this.pending[cid] = { up: false, base: high, peak: zc, crossedAt: t, grewAt: t };
    let rl = Infinity;
    let rh = -Infinity;
    for (const x of h) {
      if (t - x.t > QUIET_WINDOW_MS) continue;
      if (x.z < rl) rl = x.z;
      if (x.z > rh) rh = x.z;
    }
    if (rh - rl >= MOVE.any) this.lastMoveAt = t;
  }

  private trackD(t: number, D: number) {
    const h = this.dHist;
    if (!h.length || h[h.length - 1].z !== D) h.push({ t, z: D });
    while (h.length > 1 && t - h[0].t > QUIET_WINDOW_MS) h.shift();
    let low = Infinity;
    let high = -Infinity;
    for (const x of h) {
      if (x.z < low) low = x.z;
      if (x.z > high) high = x.z;
    }
    if (high - low >= QUIET_D) this.lastMoveAt = t;
  }

  /** A new leader that has held long enough is called. */
  private confirmLead(t: number): Moment[] {
    const p = this.leadPending;
    if (!p || t - p.at < LEAD_HOLD_MS) return [];
    this.leadPending = null;
    const want = p.side;
    if (want === this.leader) return [];
    if (!this.leader) {
      this.leader = want;
      this.leaderSince = t;
      this.firstLeadAt = t;
      return [{ kind: "lead", at: t, side: want, count: 0 }];
    }
    this.leadChanges++;
    this.lastLeadChangeAt = t;
    this.leader = want;
    this.leaderSince = t;
    const comeback = !this.comebackDone[want] && (this.edge[want].ever || this.worst[want] >= ESCAPE_D);
    if (comeback) this.comebackDone[want] = true;
    // a pull by one of the new leader's coins swung it: one call covers both (and no separate call for the pull)
    const by = this.swingCoin(want, t);
    if (by) this.consume(by, t);
    return [{ kind: comeback ? "comeback" : "lead", at: t, side: want, count: this.leadChanges, coin: by }];
  }

  /** Moves that have stopped growing (or grown for long enough) become heave and slip calls. */
  settle(t: number): Moment[] {
    const out: Moment[] = [];
    if (this.finished) return out;
    out.push(...this.confirmLead(t));
    for (const [cid, p] of Object.entries(this.pending)) {
      if (!p) continue;
      const size = Math.abs(p.peak - p.base);
      if (p.settledAt === undefined) {
        if (t - p.grewAt < MOVE_SETTLE_MS && t - p.crossedAt < MOVE_HOLD_MS && size < MOVE.monster) continue;
        p.settledAt = t;
      }
      if (t - p.settledAt < (size >= MOVE.monster ? MONSTER_CONFIRM_MS : MOVE_CONFIRM_MS)) continue;
      this.consume(cid, t, p.peak);
      this.direction(cid, t, p.up);
      if ((this.jitterUntil[cid] ?? 0) > t) continue;
      if (t - (this.calledAt[cid] ?? -1e9) < COIN_CALL_GAP_MS) continue;
      this.calledAt[cid] = t;
      out.push(this.moveMoment(cid, t, p.up, size));
    }
    return out;
  }

  /** A coin that keeps changing direction is flickering: it's noise for a while, not news. */
  private direction(cid: string, t: number, up: boolean) {
    const d = (this.dirs[cid] ??= []).filter((x) => t - x.t <= MOVE_WINDOW_MS + 4000);
    d.push({ t, up });
    this.dirs[cid] = d;
    let flips = 0;
    for (let i = 1; i < d.length; i++) if (d[i].up !== d[i - 1].up) flips++;
    if (flips >= JITTER_FLIPS) this.jitterUntil[cid] = t + JITTER_QUIET_MS;
  }

  /** A move is over: the next one is measured from here. */
  private consume(cid: string, t: number, z = this.z[cid] ?? 0) {
    this.pending[cid] = undefined;
    this.hist[cid] = [{ t, z }];
  }

  /** The new leader's coin that pulled hardest in the last couple of seconds, if any pulled enough. */
  private swingCoin(side: Side, t: number): string | undefined {
    let best: string | undefined;
    let bestUp: number = MOVE.normal;
    for (const cid of this.team[side]) {
      const h = this.hist[cid];
      if (!h?.length || (this.jitterUntil[cid] ?? 0) > t) continue;
      const from = h.find((x) => t - x.t <= 2500) ?? h[h.length - 1];
      const up = (this.z[cid] ?? 0) - Math.min(from.z, ...h.filter((x) => t - x.t <= 2500).map((x) => x.z));
      if (up >= bestUp) {
        bestUp = up;
        best = cid;
      }
    }
    return best;
  }

  private moveMoment(id: string, t: number, up: boolean, dz: number): Moment {
    const c = this.coins[id];
    const size = dz >= MOVE.monster ? "monster" : dz >= MOVE.big ? "big" : "normal";
    const first = !this.firstMove;
    this.firstMove = true;
    this.lastMoveAt = t;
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
    return { kind: up ? "heave" : "slip", at: t, side: c.side, coin: id, size, first, hot, rescue, tipped, bounce };
  }

  /** A danger call never made it on air (the booth was busy until it went stale): call it again while it lasts. */
  unsaid(kind: string, side: Side | undefined) {
    if (!side) return;
    if (kind === "edge" && this.edge[side].on) {
      this.edge[side].on = false;
      this.edge[side].at = -1e9;
    }
    if (kind === "koThreat") this.koThreatAt[side] = -1e9;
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
