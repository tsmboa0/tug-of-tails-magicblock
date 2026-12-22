// Director: maps server match data onto the arena (you are always on the left) and writes commentary.
import { ArenaEngine, type GeckoSpec } from "./engine";
import { paletteForToken, fallbackPalette, type GeckoPalette } from "./palette";
import { animalOf, fmtPct, MATCH_SECONDS, type Animal, type MatchView, type MatchResult, type Side, type TokenMeta } from "@tug/shared";

export interface CommentaryLine {
  id: number;
  text: string;
  tone: "jade" | "ember" | "neutral" | "gold";
}

export function scaleForMcap(mcap: number) {
  const k = Math.min(1, Math.max(0, (Math.log10(Math.max(mcap, 1)) - 7) / 3.5));
  return 0.98 + k * 0.2;
}

const whose = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export class Director {
  readonly engine = new ArenaEngine();
  private leftIds: string[] = [];
  private rightIds: string[] = [];
  private lineupKey = "";
  private lastZ: Record<string, number> = {};
  private tokens: Record<string, TokenMeta> = {};
  private mySide: Side = "A";
  private leadSign = 0;
  private saidTen = false;
  private saidDanger = { L: 0, R: 0 };
  private finished = false;
  private lineId = 0;
  private lastLineAt = 0;
  onLine: ((l: CommentaryLine) => void) | null = null;
  names = { left: "Jade", right: "Ember" };

  mount(svg: SVGSVGElement) {
    this.engine.mount(svg);
    this.engine.start();
  }

  palette(t: TokenMeta): Promise<GeckoPalette> {
    return paletteForToken(t.id, t.image);
  }

  /** Put tokens on the field, each team as its animal. Missing right team = empty side (drafting). */
  setLineup(left: TokenMeta[], right: TokenMeta[], phase: "idle" | "ready" = "idle", animals: { left: Animal; right: Animal } = { left: "gecko", right: "gecko" }) {
    const key = `${animals.left}:${left.map((t) => t.id).join(",")}|${animals.right}:${right.map((t) => t.id).join(",")}`;
    if (key === this.lineupKey) return;
    this.lineupKey = key;
    this.leftIds = left.map((t) => t.id);
    this.rightIds = right.map((t) => t.id);
    for (const t of [...left, ...right]) this.tokens[t.id] = t;
    const spec = (animal: Animal) => (t: TokenMeta): GeckoSpec => ({ id: t.id, symbol: t.symbol, image: t.image, palette: fallbackPalette(t.id), scale: scaleForMcap(t.mcap), animal });
    try {
      this.engine.setTeams(left.map(spec(animals.left)), right.map(spec(animals.right)));
    } catch (e) {
      console.error("[arena] setTeams", e);
      return;
    }
    this.engine.setPhase(phase);
    left.forEach((t) => this.palette(t).then((p) => this.engine.setPalette(t.id, -1, p)));
    right.forEach((t) => this.palette(t).then((p) => this.engine.setPalette(t.id, 1, p)));
    left.forEach((t, i) => this.engine.setLabelText(-1, i, t.symbol, 0));
    right.forEach((t, i) => this.engine.setLabelText(1, i, t.symbol, 0));
  }

  /** New match: reset per-match state. */
  bindMatch(m: MatchView, mySide: Side) {
    this.mySide = mySide;
    this.lastZ = {};
    this.leadSign = 0;
    this.saidTen = false;
    this.saidDanger = { L: 0, R: 0 };
    this.finished = false;
    const mine = m.teams[mySide];
    const theirs = m.teams[mySide === "A" ? "B" : "A"];
    this.names = { left: mine?.name ?? "You", right: theirs?.name ?? "Rival" };
    const L = (mine?.tokens ?? []).map((id) => m.tokens[id]).filter(Boolean);
    const R = (theirs?.tokens ?? []).map((id) => m.tokens[id]).filter(Boolean);
    this.lineupKey = "";
    this.setLineup(L, R, "idle", { left: animalOf(mine), right: animalOf(theirs) });
    this.engine.setRope(0);
  }

  private sideOf(id: string): { side: -1 | 1; index: number } | null {
    let i = this.leftIds.indexOf(id);
    if (i >= 0) return { side: -1, index: i };
    i = this.rightIds.indexOf(id);
    if (i >= 0) return { side: 1, index: i };
    return null;
  }

  /** Rope from my perspective: + means my team (left) is winning.
   *  Visual-only easing so small leads still read in calm markets (KO stays at ±1). */
  ropeFor(rope: number) {
    const r = this.mySide === "A" ? rope : -rope;
    return Math.sign(r) * Math.pow(Math.min(1, Math.abs(r)), 0.72);
  }

  applyState(m: MatchView, serverNow: number) {
    if (m.phase === "countdown") {
      const toStart = (m.startAt ?? 0) - serverNow;
      this.engine.setPhase(toStart <= 3000 ? "ready" : "idle");
    } else if (m.phase === "live") {
      if (this.engine.phase !== "live") this.engine.setPhase("live");
      this.applyZ(m.z, m.baseline, m.prices, false);
      this.engine.setRope(this.ropeFor(m.rope));
    } else if (m.phase === "done" && m.result && !this.finished) {
      this.applyZ(m.z, m.baseline, m.prices, false);
      this.engine.setRope(this.ropeFor(m.rope));
      this.finish(m.result);
    }
  }

  /** Called every frame-ish with the server clock to drive phase changes locally. */
  clock(m: MatchView, serverNow: number) {
    if (m.phase === "countdown" && m.startAt) {
      const toStart = m.startAt - serverNow;
      if (toStart <= 3000 && this.engine.phase === "idle") this.engine.setPhase("ready");
    }
    if (m.phase === "live" && m.endAt) {
      const remaining = (m.endAt - serverNow) / 1000;
      this.engine.intensityFor(remaining);
      if (remaining <= 10 && !this.saidTen) {
        this.saidTen = true;
        this.say("Ten seconds! Dig those toes in!", "gold", true);
      }
    }
  }

  applyTick(m: MatchView, tick: { id: string; z: Record<string, number>; rope: number; D: number }) {
    this.applyZ(tick.z, m.baseline, m.prices, true, tick.id);
    const u = this.ropeFor(tick.rope);
    this.engine.setRope(u);
    // lead changes
    const sign = Math.abs(u) < 0.06 ? 0 : Math.sign(u);
    if (sign !== 0 && sign !== this.leadSign) {
      if (this.leadSign !== 0) this.say(`Lead change! ${sign > 0 ? this.names.left : this.names.right} pulls ahead.`, sign > 0 ? "jade" : "ember", true);
      this.leadSign = sign;
    }
    // danger
    const now = performance.now();
    if (u < -0.72 && now - this.saidDanger.L > 8000) {
      this.saidDanger.L = now;
      this.say(`${whose(this.names.left)} geckos are one step from the mud!`, "ember", true);
    }
    if (u > 0.72 && now - this.saidDanger.R > 8000) {
      this.saidDanger.R = now;
      this.say(`${whose(this.names.right)} geckos are teetering on the edge!`, "jade", true);
    }
  }

  private applyZ(z: Record<string, number>, baseline: Record<string, number>, prices: Record<string, number>, impulses: boolean, onlyId?: string) {
    for (const id of onlyId ? [onlyId] : [...this.leftIds, ...this.rightIds]) {
      const pos = this.sideOf(id);
      if (!pos) continue;
      const zz = z[id] ?? 0;
      const prev = this.lastZ[id] ?? 0;
      const dz = impulses ? zz - prev : 0;
      this.lastZ[id] = zz;
      const t = this.tokens[id];
      const move = baseline[id] && prices[id] ? prices[id] / baseline[id] - 1 : 0;
      this.engine.setPull(pos.side, pos.index, zz, dz, `${t?.symbol ?? id} ${fmtPct(move)}`);
      if (impulses && Math.abs(dz) > 0.45 && t) {
        const mine = pos.side < 0;
        // the % shown is the move since kickoff, so a rebound can still be below zero
        if (dz > 0) {
          const lines = move > 0 ? [`${t.symbol} gecko surges, ${fmtPct(move)}!`, `${t.symbol} digs in, ${fmtPct(move)}!`, `Huge heave from ${t.symbol}!`] : [`${t.symbol} claws its way back!`, `${t.symbol} finds its grip again!`];
          this.say(pick(lines), mine ? "jade" : "ember");
        } else {
          const lines = move < 0 ? [`${t.symbol} gecko loses its footing!`, `${t.symbol} slips, ${fmtPct(move)}.`, `Uh oh, ${t.symbol} is sliding!`] : [`${t.symbol} gives some ground back.`, `${t.symbol} loosens its grip!`];
          this.say(pick(lines), mine ? "ember" : "jade");
        }
      }
    }
  }

  finish(r: MatchResult) {
    if (this.finished) return;
    this.finished = true;
    const myWin = r.winner === "draw" ? 0 : r.winner === this.mySide ? 1 : -1;
    this.engine.finish(myWin === 0 ? 0 : myWin > 0 ? -1 : 1);
    if (r.reason === "ko") this.say(myWin > 0 ? "KO! Straight into the mud!" : "KO! Mud bath for your geckos.", myWin > 0 ? "gold" : "ember", true);
    else if (myWin === 0) this.say("The rope snapped! It's a draw.", "neutral", true);
    else this.say(myWin > 0 ? "Full time! You win!" : "Full time. Into the mud they go.", myWin > 0 ? "gold" : "ember", true);
  }

  private say(text: string, tone: CommentaryLine["tone"], force = false) {
    const now = performance.now();
    if (!force && now - this.lastLineAt < 2200) return;
    this.lastLineAt = now;
    this.onLine?.({ id: ++this.lineId, text, tone });
  }

  matchSeconds() {
    return MATCH_SECONDS;
  }
}
