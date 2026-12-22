// The director: listens to the match, decides what Rick and Val say, and hands lines to the booth.
// Feed it the match screen's messages on the commentary clock (ms after kickoff) and call update() often.
import { CELEBRATE_MS, teamClip, type MatchResult, type MatchView, type Side } from "@tug/shared";
import { BANK } from "./bank";
import { Booth, type Item } from "./booth";
import { CHALLENGERS, COIN_NAMES, HOME_SIDE, NAME_GAP, TEAM_GAP, TEAM_NAMES, TEAM_SLOT, clipGroups, coinLead, coinSay, estimateMs, estimateNameMs, fillNames, groupVoiced, lineClip, nameClip, stripTags, teamParts } from "./names";
import { pick, rng, seedOf, type Ctx, type Memory } from "./select";
import { Story, type LullInfo } from "./story";
import type { HistoryData, HistoryStore, Moment, MomentKind, Pri, Spoken, Unit, Who } from "./types";

/** Something that was said, for transcripts, the talk meter and the text fallback. */
export interface Said {
  at: number;
  who: Who;
  text: string;
  unit: string;
  kind: MomentKind;
  pri: Pri;
  dur: number;
  cut?: number;
}

export interface CommentatorOpts {
  history: HistoryStore;
  /** Real clip lengths (ms) once the voices exist; otherwise lengths are estimated. */
  clipMs?: (id: string) => number | undefined;
  /** The pause before a clip as it was voiced in its take (ms), so exchanges keep their natural rhythm. */
  clipGap?: (id: string) => number | undefined;
  /** Play these turns at these times (commentary clock). */
  onPlay?: (turns: Spoken[], starts: number[], item: Item) => void;
  /** Stop whatever is playing at `at`: fade it if `soft` is false. */
  onCut?: (at: number, item: Item, soft: boolean) => void;
  bank?: readonly Unit[];
  /** Wall-clock ms, for sessions and rematches. */
  wallNow?: () => number;
  /** Debug: every moment and what came of it. */
  onTrace?: (t: number, m: Moment, outcome: string) => void;
}

/** How long a queued line stays worth saying. */
const TTL: Record<Pri, number> = { 0: 1e9, 1: 2000, 2: 1500, 3: 4000 };
/** Chance the other commentator replies. */
const REPLY: Partial<Record<MomentKind, number>> = {
  "intro.val": 1,
  "react.tip": 1,
  "react.comeback": 1,
  "react.edge": 0.9,
  "react.lead": 0.85,
  "react.ten": 0.9,
  verdict: 1,
  "verdict.tip": 1,
  signoff: 1,
};
/** Speak up before a silence reaches 5 s (sooner in the closing seconds). */
const SILENCE_MS = 4300;
const SILENCE_LATE_MS = 3000;
/** Long exchanges only start when nothing is moving. */
const LONG_MS = 5200;
/** Within one tick, the rope matters more than the coin that moved it. */
const URGENCY: Partial<Record<MomentKind, number>> = { comeback: 0, edge: 1, koThreat: 1, lead: 2, escape: 2, heave: 3, slip: 3, dominance: 4 };
const FINISH: MomentKind[] = ["ko", "fulltime", "draw", "verdict", "verdict.tip", "signoff"];

const total = (turns: Spoken[]) => turns.reduce((s, sp, i) => s + sp.dur + (i ? sp.gap : 0), 0);

export class Commentator {
  said: Said[] = [];
  story!: Story;
  readonly booth: Booth;
  private bank: readonly Unit[];
  private rand: () => number = Math.random;
  private mem!: Memory;
  private hist!: HistoryData;
  private flags!: Ctx["hist"];
  private mySide: Side = "A";
  private introDone = false;
  private kickoffDone = false;
  private pickupPending = false;
  private lastLullTry = -1e9;
  private lastCoinCall = 0;
  private closed = false;

  constructor(private o: CommentatorOpts) {
    this.bank = o.bank ?? BANK;
    this.booth = new Booth({
      play: (item, starts) => this.played(item, starts),
      cut: (item, at, soft) => this.cutOff(item, at, soft),
      done: (item, at, cut) => this.done(item, at, cut),
      expired: (item, at) => {
        this.o.onTrace?.(at, item.moment, `expired: ${item.unit.id}`);
        // a danger call that never made it on air comes back while the danger lasts
        if (item.moment.kind === "edge" || item.moment.kind === "koThreat") this.story?.unsaid(item.moment.kind, item.moment.side);
      },
    });
  }

  /**
   * A new match. `t` is the current commentary time (negative before kickoff). `called` says which team names Rick
   * can call out by name: a "Team N" voiced ahead of time, or a typed name the server has voiced. The built-in names
   * are voiced inside whole lines; any other name becomes "the challengers" / "the home side".
   */
  bind(view: MatchView, mySide: Side, t: number, called: (name: string) => boolean = () => false) {
    this.calls = new Set();
    const pick = (name: string | undefined, fallback: string) => {
      if (name && TEAM_NAMES[name]) return name;
      if (name && called(name)) {
        this.calls.add(name);
        return name;
      }
      return fallback;
    };
    const A = pick(view.teams.A.name, view.mode === "pvp" ? HOME_SIDE : CHALLENGERS);
    const B = pick(view.teams.B?.name, CHALLENGERS);
    this.story = new Story(view, { A, B });
    for (const c of Object.values(this.story.coins)) {
      const n = COIN_NAMES[c.id];
      if (n) Object.assign(c, { say: n.say, kind: n.kind, political: n.political });
    }
    this.rand = rng(seedOf(view.id));
    this.hist = this.o.history.load();
    const wall = this.o.wallNow?.() ?? Date.now();
    const rematch = !!this.hist.last && this.hist.last.a === A && this.hist.last.b === B && wall - this.hist.lastAt < 5 * 60_000;
    this.flags = {
      firstMatch: this.hist.matches === 0,
      sessionFirst: this.hist.matches === 0 || wall - this.hist.lastAt > 30 * 60_000,
      rematch,
      revenge: rematch && this.hist.last!.winner !== mySide && this.hist.last!.winner !== "draw",
      streak: this.hist.streak,
    };
    this.mem = { used: new Set(), past: this.hist.used, match: this.hist.matches + 1, topics: new Map() };
    this.mySide = mySide;
    this.said = [];
    this.introDone = t > -1500; // joined late: no intro
    this.kickoffDone = t > 1000;
    this.closed = false;
  }

  /** A price tick, as the match screen receives it. */
  tick(t: number, id: string, z: Record<string, number>, D: number) {
    if (!this.story || this.story.finished || t < 0) return;
    const ms = this.story.tick(t, id, z, D).sort((a, b) => (URGENCY[a.kind] ?? 5) - (URGENCY[b.kind] ?? 5));
    // when a coin's pull swung the lead, the lead call names it: no separate call for the pull
    const swung = new Set(ms.filter((m) => (m.kind === "lead" || m.kind === "comeback") && m.coin).map((m) => m.coin));
    for (const m of ms) if (!((m.kind === "heave" || m.kind === "slip") && swung.has(m.coin))) this.fire(m, t);
  }

  /** The match is over. */
  finish(r: MatchResult, t: number) {
    if (!this.story || this.story.finished) return;
    const fin = this.story.finish(r, t);
    this.fire({ kind: fin.kind, at: t, side: fin.winner ?? undefined }, t);
  }

  /** Call often (every frame is fine). */
  update(t: number) {
    const s = this.story;
    if (!s || this.closed) return;
    // the VS screen comes up about 6 s before kick-off (the on-chain countdown): Rick opens with it
    if (!this.introDone && t >= -6500) {
      this.introDone = true;
      this.fire({ kind: "intro", at: t }, t);
    }
    if (!this.kickoffDone && t >= 0) {
      this.kickoffDone = true;
      this.fire({ kind: "kickoff", at: t }, t);
    }
    if (t >= 0 && !s.finished) {
      const quiet = !this.booth.busy && !this.booth.queue.length && t - Math.max(this.booth.lastEnd, 0) >= 2500;
      for (const m of s.clock(t, quiet)) this.fire(m, t);
      // coin moves are called once they settle, even when no new price arrives to trigger it
      if (t >= 0) for (const m of s.settle(t)) this.fire(m, t);
      const quietFor = t - Math.max(this.booth.lastEnd, 0);
      const wait = t >= 45_000 ? SILENCE_LATE_MS : SILENCE_MS;
      if (t >= 2500 && t < 59_000 && !this.booth.busy && !this.booth.queue.length && quietFor >= wait && t - this.lastLullTry >= 400) {
        this.lastLullTry = t;
        this.fire({ kind: "lull", at: t }, t);
      }
    }
    this.booth.update(t);
    if (s.finished && !this.booth.busy && !this.booth.queue.length && t > s.finished.at + 1000) this.close();
  }

  /** Share of the live minute so far that someone was talking. */
  talkRatio(t: number) {
    if (t < 10_000) return 0.5;
    let talk = 0;
    for (const s of this.said) {
      const a = Math.max(0, s.at);
      const b = Math.min(t, s.cut ?? s.at + s.dur);
      if (b > a) talk += b - a;
    }
    return talk / t;
  }

  // ─────────────────────────────────────────── internals

  private ctx(m: Moment, t: number): Ctx {
    const s = this.story;
    s.t = Math.max(s.t, t);
    return { m, s, phase: s.phaseAt(t), hist: this.flags, lull: m.kind === "lull" ? s.lull(t) : null, fin: s.finished };
  }

  /** Moments big enough to cut into Val's analysis. */
  private isAction(m: Moment, u: Unit) {
    if (u.pri <= 1) return true;
    if (m.kind === "comeback" || (m.kind === "lead" && !!m.count)) return true;
    return (m.kind === "heave" || m.kind === "slip") && (m.size !== "normal" || !!m.tipped || !!m.rescue || !!m.hot);
  }

  /** How long a quiet-spell line may run before it would trample a clock call or the finish. */
  private room(t: number) {
    // short closing calls may run into the whistle: the finish cuts across them, as it would on air
    const marks = [30_000, 50_000, 61_000].filter((ms) => ms > t);
    return Math.min(...marks) - t - 400;
  }

  private fire(m: Moment, t: number, o: { reply?: Item; delay?: number } = {}) {
    const trace = (why: string) => this.o.onTrace?.(t, m, why);
    if (this.closed) return;
    if (this.story.finished && !FINISH.includes(m.kind)) return trace("after the finish");
    // the talk meter: small coin moves wait when the booth is already chatty,
    // unless Rick hasn't named a coin for a while (then the next one gets its call)
    let overdue = false;
    if ((m.kind === "heave" || m.kind === "slip") && !m.tipped && !m.rescue && !m.hot && !m.first) {
      const r = this.talkRatio(t);
      overdue = t - this.lastCoinCall >= 12_000;
      const lull = this.booth.cur?.item.pri === 3;
      if (m.size === "normal" && !overdue && (r > 0.52 || this.booth.remaining(t) > 900)) return trace(`skipped: chatty (${r.toFixed(2)})`);
      if (m.size === "normal" && overdue && this.booth.busy && !(lull && this.booth.turnLeft(t) <= 900)) return trace("skipped: booth busy");
      if (m.size === "big" && r > 0.62) return trace("skipped: chatty");
    }
    if (m.kind === "verdict") this.freshStory(t);
    const c = this.ctx(m, t);
    let allow: ((u: Unit) => boolean) | undefined;
    // Val's word before kickoff may run a moment past the whistle (the whistle itself marks the start), and no
    // longer, so "And we're under way!" still follows straight after it
    if (m.kind === "intro.val") {
      const left = 2200 - (t + 300);
      allow = (u) => {
        const turns = this.render(u, m);
        return !!turns && total(turns) <= left;
      };
    }
    if (m.kind === "lull") {
      const room = this.room(t);
      const quiet = this.story.t - this.story.lastMoveAt >= 3000;
      const late = t >= 48_000;
      allow = (u) => {
        if (late && u.topic !== "status" && u.topic !== "danger") return false;
        const turns = this.render(u, this.bindCoin(u, m, c.lull));
        if (!turns) return false;
        const d = total(turns);
        return d <= room && (d <= LONG_MS || quiet);
      };
    }
    const u = pick(this.bank, m.kind, c, this.mem, this.rand, allow);
    if (!u) return trace("no line fits");
    const moment = this.bindCoin(u, m, c.lull);
    if (u.coin && !moment.coin) return trace("no coin for the line");
    const turns = this.render(u, moment);
    if (!turns) return trace("could not fill the names");

    // Rick hands over to Val before an analysis line, now and then
    if (m.kind === "lull" && turns[0].who === "val" && this.booth.lastWho !== "val" && this.rand() < 0.35) {
      const pu = pick(this.bank, "prompt", c, this.mem, this.rand);
      const pt = pu && this.render(pu, moment);
      if (pu && pt && total(pt) + total(turns) <= this.room(t)) {
        this.mem.used.add(pu.id);
        turns[0].gap = 300;
        turns.unshift(...pt);
      }
    }

    const action = this.isAction(moment, u) || overdue;
    const ttl = o.reply ? 1500 : action && u.pri === 2 ? 2000 : TTL[u.pri];
    const item = this.booth.make(u, moment, turns, t, { ttl, notBefore: t + (o.reply ? turns[0].gap || 300 : o.delay ?? 0), chain: !!o.reply });

    // the action cuts into Val's analysis: at the end of the sentence if it's nearly done,
    // otherwise straight away, with Rick apologising on the way in and Val picking the thread up later
    const cur = this.booth.cur;
    // Rick doesn't talk over his own question: Val answers first, unless it's a major moment
    const asking = this.booth.speakingAt(t) === "rick" && this.booth.nextWho(t) === "val";
    // the mud's edge and a knockout threat also cut into Rick's own smaller calls: they can't wait their turn
    const danger = m.kind === "edge" || m.kind === "koThreat" || m.kind === "comeback";
    const cuttable = cur && (cur.item.pri === 3 || (danger && cur.item.pri >= 2));
    if (!o.reply && u.pri > 0 && cur && cuttable && action && !(asking && u.pri > 1)) {
      const valTalking = this.booth.speakingAt(t) === "val";
      if (this.booth.turnLeft(t) <= 1200) {
        if (valTalking && this.booth.hasMoreAfter(t)) this.pickupPending = true;
        this.booth.cutAfterTurn(t);
      } else {
        if (valTalking && turns[0].who === "rick") {
          const iu = pick(this.bank, "interrupt", c, this.mem, this.rand);
          const it = iu && this.render(iu, moment);
          if (iu && it) {
            this.mem.used.add(iu.id);
            this.booth.apology = { turns: it, at: t };
          }
          this.pickupPending = true;
        }
        this.booth.cut(t);
      }
    }
    this.commit(u, moment, c);
    trace(`→ ${u.id}`);
    this.booth.push(item, t);
  }

  /** Val doesn't repeat what was just said: a comeback called seconds ago makes the verdict tell another story. */
  private freshStory(t: number) {
    const fin = this.story.finished;
    if (!fin) return;
    const recent = (kinds: MomentKind[]) => this.said.some((s) => kinds.includes(s.kind) && t - s.at < 15_000);
    const spent = (st: string) => (st === "comeback" && recent(["comeback", "react.comeback"])) || (st === "seesaw" && recent(["react.lead"]) && this.story.leadChanges < 4);
    fin.story = fin.stories.find((st) => !spent(st)) ?? fin.story;
  }

  /** Lines about "a coin" get theirs here: Val's tip, a price fact, the coin carrying a team, the MVP. */
  private bindCoin(u: Unit, m: Moment, lull: LullInfo | null): Moment {
    const s = this.story;
    let coin = m.coin;
    if (u.coin === "tip") coin = u.on === "lull" ? lull?.tip?.coin : s.tip?.coin;
    else if (u.coin === "fact") coin = lull?.fact[u.when?.fact ?? "up"];
    else if (u.coin === "carry") coin = lull?.carry ?? undefined;
    else if (u.coin === "mvp") coin = s.finished?.mvp ?? undefined;
    return { ...m, coin };
  }

  private commit(u: Unit, m: Moment, c: Ctx) {
    this.mem.used.add(u.id);
    if (u.on === "lull") this.mem.topics.set(u.topic ?? "status", (this.mem.topics.get(u.topic ?? "status") ?? 0) + 1);
    if (u.on === "intro.val" && /^iv\.(mvb|meme|blue)\./.test(u.id)) this.mem.topics.set("matchup", 1);
    if (u.on === "lull" && u.coin === "tip" && c.lull?.tip) this.story.tip = { coin: c.lull.tip.coin, at: m.at, from: c.lull.tip.from, paid: false };
    if (m.coin && u.turns.some((tu) => tu.coin)) this.story.mentioned.add(m.coin);
    if (u.on === "heave" || u.on === "slip" || ((u.on === "lead" || u.on === "comeback") && m.coin)) this.lastCoinCall = m.at;
  }

  /** Team names said as Rick's call plus the line's words (see teamParts), not inside whole lines. */
  private calls = new Set<string>();

  private len(id: string) {
    return this.o.clipMs?.(id);
  }

  private render(u: Unit, m: Moment): Spoken[] | null {
    const s = this.story;
    const fin = s.finished;
    const slots: Record<string, string> = { A: s.names.A, B: s.names.B };
    if (m.side) slots.team = s.names[m.side];
    if (s.leader) slots.leader = s.names[s.leader];
    if (fin?.winner) slots.winner = s.names[fin.winner];
    if (fin?.loser) slots.loser = s.names[fin.loser];
    const out: Spoken[] = [];
    // One spoken turn per clip group: a speaker's back-to-back lines are one clip (see clipGroups).
    for (const [gi, group] of clipGroups(u.turns).entries()) {
      const turn = u.turns[group[0]];
      const prevTurn = u.turns[group[0] - 1];
      const writtenGap = Math.round((turn.gap ?? (gi === 0 ? 0 : prevTurn?.who === turn.who ? 0.15 : 0.3)) * 1000);
      const raw = group.map((k) => u.turns[k].text).join(" ");
      const slot = TEAM_SLOT.exec(raw)?.[1];
      const parts = slot && this.calls.has(slots[slot]) ? teamParts(raw) : null;
      if (parts) {
        // a team called by name: the line's words and Rick's read of the name, each its own clip
        const name = slots[slot!];
        const energy = u.energy ?? (turn.who === "rick" ? 2 : 1);
        const clips: string[] = [];
        const offsets: number[] = [];
        let dur = 0;
        parts.forEach((p, pi) => {
          const more = pi < parts.length - 1;
          offsets.push(dur);
          if ("slot" in p) {
            const id = teamClip(p.tone, name);
            clips.push(id);
            dur += (this.len(id) ?? estimateNameMs("rick", p.tone === "call" ? "hype" : "down", name)) + (more ? TEAM_GAP[p.tone] : 0);
          } else {
            const id = lineClip(turn.who, energy, p.voiced);
            clips.push(id);
            dur += (this.len(id) ?? estimateMs(turn.who, stripTags(p.voiced), energy)) + (more ? 90 : 0);
          }
        });
        out.push({ who: turn.who, text: stripTags(fillNames(raw, slots)), clips, offsets, dur, gap: writtenGap });
        continue;
      }
      const voiced = groupVoiced(u.turns, group, slots);
      if (/\{[^}]*\}/.test(voiced)) return null;
      const shown = stripTags(voiced);
      const energy = u.energy ?? (turn.who === "rick" ? 2 : 1);
      const clips: string[] = [];
      const offsets: number[] = [];
      let dur = 0;
      let text = shown;
      if (turn.coin) {
        if (!m.coin) return null;
        const sym = s.coins[m.coin]?.sym;
        const nid = nameClip(turn.who, turn.coin, m.coin);
        clips.push(nid);
        offsets.push(0);
        dur += (this.len(nid) ?? estimateNameMs(turn.who, turn.coin, coinSay(m.coin, sym))) + NAME_GAP[turn.coin];
        text = `${coinLead(m.coin, turn.coin, sym)} ${shown}`;
      }
      const lid = lineClip(turn.who, energy, voiced);
      clips.push(lid);
      offsets.push(dur);
      dur += this.len(lid) ?? estimateMs(turn.who, shown, energy);
      const prev = u.turns[group[0] - 1];
      const written = Math.round((turn.gap ?? (gi === 0 ? 0 : prev?.who === turn.who ? 0.15 : 0.3)) * 1000);
      // The take's own pause wins (clamped to something sane); for a reply, it's how quickly it came in.
      const natural = this.o.clipGap?.(lid);
      const gap = natural === undefined ? written : Math.min(700, Math.max(60, natural));
      out.push({ who: turn.who, text, clips, offsets, dur, gap });
    }
    return out;
  }

  /** Every clip this match could need, most urgent first, so the game can fetch them before they're wanted. */
  clipsFor(): string[] {
    const s = this.story;
    if (!s) return [];
    return matchClips(this.bank, [s.names.A, s.names.B], this.calls, Object.keys(s.coins));
  }

  private played(item: Item, starts: number[]) {
    item.turns.forEach((sp, i) => this.said.push({ at: starts[i], who: sp.who, text: sp.text, unit: item.unit.id, kind: item.moment.kind, pri: item.pri, dur: sp.dur }));
    this.o.onPlay?.(item.turns, starts, item);
  }

  private cutOff(item: Item, at: number, soft: boolean) {
    // a tip that got cut off before Val finished it doesn't count
    if (!soft && item.unit.coin === "tip" && item.unit.on === "lull") this.story.tip = null;
    this.said = this.said.filter((s) => !(s.unit === item.unit.id && s.at >= at));
    for (const s of this.said) if (s.unit === item.unit.id && s.at < at && s.at + s.dur > at) s.cut = at;
    this.o.onCut?.(at, item, soft);
  }

  private done(item: Item, at: number, cut: boolean) {
    const u = item.unit;
    const fin = this.story.finished;
    let next = cut ? undefined : u.invites;
    if (next === "signoff" && this.story.tipState() === "missed" && u.on === "verdict") next = "verdict.tip";
    if (next && (next === "signoff" || next === "verdict.tip") && (!fin || at + 1600 > fin.at + CELEBRATE_MS)) next = undefined;
    if (next) {
      let p = REPLY[next];
      if (p === undefined) {
        const big = item.moment.size === "big" || item.moment.size === "monster";
        p = next === "react.heave" ? (big ? 0.65 : 0.2) : next === "react.slip" ? (big ? 0.55 : 0.15) : 0.5;
      }
      if (next.startsWith("react.") && next !== "react.tip" && next !== "react.comeback" && this.talkRatio(at) > 0.66) p *= 0.4;
      if (this.rand() < p) this.fire({ ...item.moment, kind: next, at }, at, { reply: item });
    }
    if (this.pickupPending && !this.booth.queue.length && !fin && at < 48_000 && item.pri <= 2) {
      this.pickupPending = false;
      this.fire({ kind: "pickup", at }, at, { delay: 1200 });
    }
  }

  /** The match is done and the booth is quiet: remember it for next time. */
  private close() {
    if (this.closed) return;
    this.closed = true;
    const fin = this.story.finished!;
    const h = this.hist;
    const wall = this.o.wallNow?.() ?? Date.now();
    h.session = this.flags.sessionFirst ? 1 : h.session + 1;
    h.matches += 1;
    h.lastAt = wall;
    h.streak = fin.winner === this.mySide ? h.streak + 1 : 0;
    h.last = { a: this.story.names.A, b: this.story.names.B, winner: fin.winner ?? "draw" };
    for (const id of this.mem.used) h.used[id] = h.matches;
    this.o.history.save(h);
  }
}

/** Every clip a match with these team names (and coins) can use, the opening ones first.
 *  `calls`: team names Rick reads from their own clips (typed names and "Team N"). */
export function matchClips(bank: readonly Unit[], teamNames: string[], calls: Set<string>, coins: string[], only?: (u: Unit) => boolean): string[] {
  const names = [...new Set(teamNames)];
  const ids: string[] = [];
  const first = (on: MomentKind) => ["intro", "intro.val", "kickoff", "heave", "slip", "lead"].includes(on);
  for (const u of [...bank].filter((x) => !only || only(x)).sort((a, b) => Number(first(b.on)) - Number(first(a.on)))) {
    for (const g of clipGroups(u.turns)) {
      const t = u.turns[g[0]];
      const energy = u.energy ?? (t.who === "rick" ? 2 : 1);
      const raw = g.map((k) => u.turns[k].text).join(" ");
      const slot = TEAM_SLOT.exec(raw)?.[1];
      for (const n of slot ? names : [""]) {
        const parts = slot && calls.has(n) ? teamParts(raw) : null;
        if (parts) for (const p of parts) ids.push("slot" in p ? teamClip(p.tone, n) : lineClip(t.who, energy, p.voiced));
        else ids.push(lineClip(t.who, energy, groupVoiced(u.turns, g, slot ? { [slot]: n } : {})));
      }
      if (t.coin) for (const c of coins) ids.push(nameClip(t.who, t.coin, c));
    }
  }
  return [...new Set(ids)];
}
