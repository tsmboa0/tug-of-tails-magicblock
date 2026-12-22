// The booth: one voice at a time. Decides when each queued line starts, drops lines that are too late,
// and lets big moments cut in. Times are commentary-clock ms (ms after kickoff; negative before it).
import type { Moment, Pri, Spoken, Unit, Who } from "./types";

export interface Item {
  n: number;
  unit: Unit;
  moment: Moment;
  pri: Pri;
  turns: Spoken[];
  created: number;
  expires: number;
  notBefore: number;
  /** A reply to the line before it: starts right after, no extra spacing. */
  chain: boolean;
}

interface Live {
  item: Item;
  starts: number[];
  ends: number[];
  end: number;
  cutAt: number | null;
}

export interface BoothEvents {
  /** The item starts now; turn i begins at starts[i]. */
  play(item: Item, starts: number[]): void;
  /** Stop the item at `at`: a fade if `soft` is false, a clean stop after a sentence if true. */
  cut(item: Item, at: number, soft: boolean): void;
  /** The item finished (or was cut) at `at`. May push follow-ups. */
  done(item: Item, at: number, cut: boolean): void;
  /** A queued item got too late to say. */
  expired?(item: Item, at: number): void;
}

/** Fade length when a line is cut off. */
export const CUT_FADE = 80;

export class Booth {
  queue: Item[] = [];
  cur: Live | null = null;
  lastEnd = -1e9;
  lastWho: Who | null = null;
  lastPri: Pri = 3;
  /** Rick's apology after cutting Val off: said before whatever Rick says next, if it comes right away. */
  apology: { turns: Spoken[]; at: number } | null = null;
  private n = 0;

  constructor(private ev: BoothEvents) {}

  get busy() {
    return !!this.cur;
  }

  /** Who is speaking at time t, if anyone. */
  speakingAt(t: number): Who | null {
    const c = this.cur;
    if (!c) return null;
    for (let i = c.starts.length - 1; i >= 0; i--) if (c.starts[i] <= t && t < c.ends[i] && (c.cutAt === null || t < c.cutAt)) return c.item.turns[i].who;
    return null;
  }

  /** Time left in the current item. */
  remaining(t: number) {
    return this.cur ? Math.max(0, this.cur.end - t) : 0;
  }

  make(unit: Unit, moment: Moment, turns: Spoken[], now: number, o: { pri?: Pri; ttl: number; notBefore?: number; chain?: boolean }): Item {
    return { n: ++this.n, unit, moment, pri: o.pri ?? unit.pri, turns, created: now, expires: now + o.ttl, notBefore: o.notBefore ?? now, chain: !!o.chain };
  }

  push(item: Item, now: number) {
    const coinCall = (q: Item) => !q.chain && (q.moment.kind === "heave" || q.moment.kind === "slip");
    const ropeCall = (q: Item) => !q.chain && (q.moment.kind === "lead" || q.moment.kind === "comeback");
    if (item.pri === 0) {
      this.queue = this.queue.filter((q) => q.pri === 0);
      if (this.cur && this.cur.item.pri !== 0) this.cut(now);
    } else if (coinCall(item) || ropeCall(item)) {
      // only the newest call of each kind waits in line: older ones are stale by the time the booth is free
      const same = coinCall(item) ? coinCall : ropeCall;
      this.queue = this.queue.filter((q) => !same(q));
    }
    this.queue.push(item);
    // same priority: the rope before the coin that moved it, then first come first served
    const rank = (q: Item) => (q.chain ? 0 : ropeCall(q) ? 1 : coinCall(q) ? 2 : 3);
    this.queue.sort((a, b) => a.pri - b.pri || rank(a) - rank(b) || a.n - b.n);
  }

  /** How long until the sentence being spoken right now ends (0 between sentences). */
  turnLeft(now: number) {
    const c = this.cur;
    if (!c) return 0;
    for (let i = 0; i < c.starts.length; i++) if (c.starts[i] <= now && now < c.ends[i]) return c.ends[i] - now;
    return 0;
  }

  /** Who speaks the next sentence of the current item, if any. */
  nextWho(now: number): Who | null {
    const c = this.cur;
    if (!c) return null;
    const i = c.starts.findIndex((s) => s > now);
    return i >= 0 ? c.item.turns[i].who : null;
  }

  /** Does the current item have sentences still to come after the one being spoken? */
  hasMoreAfter(now: number) {
    const c = this.cur;
    return !!c && c.starts.some((s) => s > now);
  }

  /** Stop now, with a short fade. */
  cut(now: number) {
    this.stop(now + CUT_FADE, false);
  }

  /** Let the sentence being spoken finish, then stop. */
  cutAfterTurn(now: number) {
    this.stop(now + this.turnLeft(now), true);
  }

  private stop(at: number, soft: boolean) {
    const c = this.cur;
    if (!c || c.cutAt !== null) return;
    c.cutAt = at;
    c.end = Math.min(c.end, at);
    this.ev.cut(c.item, at, soft);
  }

  update(now: number) {
    if (this.cur && now >= this.cur.end) {
      const c = this.cur;
      this.cur = null;
      this.lastEnd = c.end;
      const spoken = c.starts.filter((s) => s < c.end).length;
      this.lastWho = c.item.turns[Math.max(0, spoken - 1)].who;
      this.lastPri = c.item.pri;
      this.ev.done(c.item, c.end, c.cutAt !== null);
    }
    this.queue = this.queue.filter((q) => {
      if (q.expires >= now) return true;
      this.ev.expired?.(q, now);
      return false;
    });
    if (this.cur || !this.queue.length) return;
    const next = this.queue[0];
    const space = next.chain ? 0 : this.lastWho === next.turns[0].who ? 450 : 300;
    const breathe = !next.chain && this.lastPri <= 1 && next.pri === 3 ? 1200 : 0;
    if (now < Math.max(next.notBefore, this.lastEnd + Math.max(space, breathe))) return;
    this.queue.shift();
    this.start(next, now);
  }

  private start(item: Item, now: number) {
    if (this.apology) {
      if (!item.chain && item.turns[0].who === "rick" && now - this.apology.at <= 900) {
        item.turns[0] = { ...item.turns[0], gap: 120 };
        item.turns = [...this.apology.turns, ...item.turns];
      }
      this.apology = null;
    }
    const starts: number[] = [];
    const ends: number[] = [];
    item.turns.forEach((sp, i) => {
      const s = i === 0 ? now : ends[i - 1] + sp.gap;
      starts.push(s);
      ends.push(s + sp.dur);
    });
    this.cur = { item, starts, ends, end: Math.max(...ends), cutAt: null };
    this.ev.play(item, starts);
  }
}
