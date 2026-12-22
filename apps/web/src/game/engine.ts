// ArenaEngine: owns the SVG scene, geckos, rope, particles, camera and the finish cinematic.
import { el, g, set } from "./svg";
import { Gecko, GROUND, type GeckoMode } from "./gecko";
import { RIGS } from "./rigs";
import type { Animal } from "@tug/shared";
import { Rope, type PinSpec } from "./rope";
import { Particles } from "./particles";
import { Environment, PIT_X, PIT_HALF, type EnvLayers } from "./env";
import { damp, clamp, lerp, Spring, noise1, f1, easeInOutCubic, easeOutCubic, smoothstep } from "./math";
import { emotionForZ, type Emotion } from "./face";
import type { GeckoPalette } from "./palette";

export const FRONT_GAP = 300;
export const SPACING = 112;
export const FOOT_FWD = 31;
export const MAX_SHIFT = FRONT_GAP - FOOT_FWD - PIT_HALF + 8; // rope position ±1 ↔ front feet at the pit edge
export const ROPE_Y = GROUND - 80;
const PIVOT_Y = 780;

export interface GeckoSpec {
  id: string;
  symbol: string;
  image?: string;
  palette: GeckoPalette;
  scale: number;
  /** Gecko unless said otherwise. */
  animal?: Animal;
}

export type ArenaPhase = "idle" | "ready" | "live" | "finish";
export interface EngineEvent {
  kind: "heave" | "slip" | "splash" | "whistle" | "snap" | "thud" | "cheer" | "dive" | "celebrate";
  side?: -1 | 1;
  strength?: number;
}

interface Slot {
  gk: Gecko;
  side: -1 | 1;
  index: number;
  z: number;
  emotion: Emotion;
  flashEmo: Emotion | null;
  flashT: number;
  dive: number;
  diveTarget: number;
  sink: number;
}

const PARTY = ["#19c3b1", "#ffc93c", "#ff6a4d", "#fff4de", "#7a86f5"];
/** Confetti runs until this point of the finish, a little past when the results appear. */
const PARTY_SECONDS = 9;

const TEAM = {
  L: { color: "#19c3b1", dark: "#0b7f73" },
  R: { color: "#ff6a4d", dark: "#b8402a" },
};

export class ArenaEngine {
  svg!: SVGSVGElement;
  defs!: SVGDefsElement;
  private layers!: EnvLayers & { stage: SVGGElement; shadow: SVGGElement; back: SVGGElement; rope: SVGGElement; front: SVGGElement; fx: SVGGElement; labels: SVGGElement; world: SVGGElement };
  private parallax: [SVGGElement, number][] = [];
  env!: Environment;
  fx!: Particles;
  rope!: Rope;
  slots: Slot[] = [];
  phase: ArenaPhase = "idle";
  ropeTarget = 0;
  private ropeSpring = new Spring(0, 22, 8.5);
  shift = 0;
  private finishShift = 0;
  private cam = { x: 0, zoom: 1, targetZoom: 1, focus: 0, trauma: 0, sx: 0, sy: 0, baseZoom: 1 };
  private timeScale = 1;
  private targetTimeScale = 1;
  t = 0;
  private raf = 0;
  private last = 0;
  private listeners = new Set<(e: EngineEvent) => void>();
  private fin: null | { w: -1 | 0 | 1; t: number; stage: number; startShift: number } = null;
  intensity = 0;
  private cheer = { L: 0, R: 0, all: 0 };
  private letterbox = 0;
  private flash = 0;
  reducedMotion = false;
  showLabels = true;
  private hint: { focus: number; zoom: number } | null = null;
  private labelScale = 1;

  /** Phones: larger name tags and a lighter scene (fewer spectators, no blended light beams). */
  setPhone(v: boolean) {
    this.labelScale = v ? 1.6 : 1;
    for (const s of this.slots) s.gk.setLabelScale(this.labelScale);
    this.env.setLite(v);
    this.fx.scale = this.reducedMotion ? 0.5 : v ? 0.7 : 1;
  }

  /** Frame a part of the arena (e.g. your bench while drafting). null = automatic. */
  setCameraHint(h: { focus: number; zoom: number } | null) {
    this.hint = h;
  }
  running = false;
  private warned = false;

  mount(svg: SVGSVGElement) {
    this.svg = svg;
    svg.setAttribute("viewBox", "0 0 1920 1080");
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    this.defs = el("defs", {}, svg);
    const sky = g(svg);
    const world = g(svg);
    const mk = (p: number, parent: SVGGElement = world) => {
      const layer = g(parent);
      this.parallax.push([layer, p]);
      return layer;
    };
    const sun = mk(0.04);
    const clouds = mk(0.08);
    const mtnFar = mk(0.12);
    const mtnNear = mk(0.2);
    const jungle = mk(0.36);
    const arena = mk(0.72);
    const motes = mk(0.9);
    const stage = mk(1);
    const ground = g(stage);
    const shadow = g(stage);
    const back = g(stage);
    const pitFront = g(stage);
    const rope = g(stage);
    const front = g(stage);
    const fx = g(stage);
    const labels = g(stage);
    const fg = mk(1.22);
    const overlay = g(svg);
    this.layers = { sky, sun, clouds, mtnFar, mtnNear, jungle, arena, ground, pitFront, fg, motes, overlay, stage, shadow, back, rope, front, fx, labels, world };
    this.env = new Environment(this.defs, this.layers);
    this.fx = new Particles(fx);
    this.rope = new Rope(rope, shadow);
    this.reducedMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (this.reducedMotion) this.fx.scale = 0.5;
    this.applyCamera();
  }

  on(fn: (e: EngineEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: EngineEvent) {
    for (const f of this.listeners) f(e);
    window.dispatchEvent(new CustomEvent("tot:engine", { detail: e })); // lets recordings sync sound to the action
  }

  baseX(side: -1 | 1, i: number) {
    return PIT_X + side * (FRONT_GAP + i * SPACING);
  }

  setTeams(left: GeckoSpec[], right: GeckoSpec[]) {
    for (const s of this.slots) s.gk.destroy();
    this.slots = [];
    const make = (spec: GeckoSpec, side: -1 | 1, i: number) => {
      const team = side < 0 ? TEAM.L : TEAM.R;
      const Rig = RIGS[spec.animal ?? "gecko"];
      const gk = new Rig({
        id: spec.id,
        symbol: spec.symbol,
        image: spec.image,
        palette: spec.palette,
        side,
        index: i,
        scale: spec.scale,
        teamColor: team.color,
        teamDark: team.dark,
        layers: { shadow: this.layers.shadow, back: this.layers.back, front: this.layers.front, label: this.layers.labels },
        defs: this.defs,
        seed: (i + 1) * 7919 + (side < 0 ? 13 : 101),
      });
      gk.setLabelScale(this.labelScale);
      gk.place(this.baseX(side, i) + this.shift);
      return { gk, side, index: i, z: 0, emotion: "idle" as Emotion, flashEmo: null, flashT: 0, dive: 0, diveTarget: 0, sink: 0 } satisfies Slot;
    };
    // draw order: back geckos first so front ones overlap
    const order: Slot[] = [];
    for (let i = 4; i >= 0; i--) {
      if (left[i]) order.push(make(left[i], -1, i));
      if (right[i]) order.push(make(right[i], 1, i));
    }
    this.slots = order;
    this.layoutRope();
    this.fin = null;
    this.finishShift = 0;
  }

  setPalette(id: string, side: -1 | 1, p: GeckoPalette) {
    for (const s of this.slots) if (s.gk.id === id && s.side === side) s.gk.setPalette(p);
  }

  private pinOrder(): { slot: Slot; hand: 0 | 1 }[] {
    const L = this.slots.filter((s) => s.side < 0).sort((a, b) => b.index - a.index);
    const R = this.slots.filter((s) => s.side > 0).sort((a, b) => a.index - b.index);
    const out: { slot: Slot; hand: 0 | 1 }[] = [];
    for (const s of L) out.push({ slot: s, hand: 1 }, { slot: s, hand: 0 });
    for (const s of R) out.push({ slot: s, hand: 0 }, { slot: s, hand: 1 });
    return out;
  }

  private layoutRope() {
    const pins: PinSpec[] = this.pinOrder().map(({ slot, hand }) => {
      const x = slot.gk.x + (slot.side < 0 ? 1 : -1) * (hand === 0 ? 29 : 17) * slot.gk.s;
      return { x, y: ROPE_Y };
    });
    const centerPair = this.slots.filter((s) => s.side < 0).length * 2 - 1;
    this.rope.layout(pins, centerPair, 130);
  }

  setPhase(p: ArenaPhase) {
    this.attract = false;
    this.phase = p;
    if (p === "idle") {
      this.ropeTarget = 0;
      this.fin = null;
      this.finishShift = 0;
      this.targetTimeScale = 1;
      this.rope.cutAt = -1;
      for (const s of this.slots) {
        s.gk.setMode("idle");
        s.gk.grip = true;
        s.dive = 0;
        s.sink = 0;
        s.gk.mud = 0;
        s.gk.splashed = false;
      }
    } else if (p === "ready") {
      for (const s of this.slots) {
        s.gk.setMode("ready");
        s.gk.grip = true;
      }
      this.emit({ kind: "thud" });
    } else if (p === "live") {
      for (const s of this.slots) s.gk.setMode("pull");
    }
  }

  private attract = false;
  private attractT = 0;
  private nextNudge = 0;

  /**
   * Homepage: both teams grip the rope in a friendly tug that sways back and forth forever.
   * It never ends, makes no sounds, and stays clear of the mud.
   */
  setAttract(on: boolean) {
    if (on === this.attract) return;
    this.setPhase("idle"); // clears any finished match
    if (!on) return;
    this.setPhase("live");
    this.attract = true;
    this.attractT = Math.random() * 20;
    this.nextNudge = 1;
    this.intensity = 0;
  }

  private driveAttract(dt: number) {
    const t = (this.attractT += dt);
    const u = clamp(0.36 * Math.sin(t * 0.4) + 0.14 * Math.sin(t * 1.03 + 1.3) + 0.06 * noise1(t * 0.6), -0.55, 0.55);
    this.ropeTarget = u;
    // faces follow the swing: the side gaining ground grins, the other side strains
    for (const s of this.slots) {
      const lead = s.side < 0 ? u : -u;
      s.z = lead * 2.2 + noise1(t * 0.5 + s.index * 3.1 + (s.side < 0 ? 0 : 50)) * 0.6;
    }
    // now and then one gecko heaves or slips, so the pull never looks frozen
    this.nextNudge -= dt;
    if (this.nextNudge > 0 || !this.slots.length) return;
    this.nextNudge = 0.6 + Math.random() * 1.1;
    const s = this.slots[Math.floor(Math.random() * this.slots.length)];
    const lead = s.side < 0 ? u : -u;
    if (Math.random() < 0.5 + lead * 0.5) {
      s.gk.doHeave(0.25 + Math.random() * 0.35);
      this.ropeSpring.v += -s.side * 0.12;
      this.rope.pluck(0.3);
    } else {
      s.gk.doSlip(0.2 + Math.random() * 0.3);
      this.ropeSpring.v += s.side * 0.1;
    }
  }

  /** Rope position: −1 (right team wins) … +1 (left team wins). */
  setRope(u: number) {
    this.ropeTarget = clamp(u, -1.1, 1.1);
  }

  /** Update one gecko's pull; dz drives heave/slip impulses. */
  setPull(side: -1 | 1, index: number, z: number, dz: number, label?: string) {
    const s = this.slots.find((q) => q.side === side && q.index === index);
    if (!s) return;
    s.z = z;
    if (label) s.gk.setLabel(label, Math.sign(z) * (Math.abs(z) > 0.05 ? 1 : 0));
    if (this.phase !== "live") return;
    const k = clamp(Math.abs(dz) * 1.4, 0.15, 1.2);
    if (dz > 0.02) {
      s.gk.doHeave(k);
      if (dz > 0.45) this.flashEmotion(s, "beast", 0.7);
      this.ropeSpring.v += -side * 0.32 * k;
      this.rope.pluck(k);
      this.emit({ kind: "heave", side, strength: k });
      if (k > 0.6) this.addTrauma(0.18 * k);
      for (let i = 0; i < 3; i++) this.fx.sparkle(s.gk.x + side * -6, s.gk.y - 30 * s.gk.s);
    } else if (dz < -0.02) {
      s.gk.doSlip(k);
      this.flashEmotion(s, dz < -0.45 ? "panic" : "worried", 0.6);
      this.ropeSpring.v += side * 0.26 * k;
      this.rope.pluck(k * 0.7);
      this.emit({ kind: "slip", side, strength: k });
      if (k > 0.6) this.addTrauma(0.14 * k);
    }
  }

  setLabelText(side: -1 | 1, index: number, text: string, dir: number) {
    const s = this.slots.find((q) => q.side === side && q.index === index);
    s?.gk.setLabel(text, dir);
  }

  private flashEmotion(s: Slot, e: Emotion, dur: number) {
    s.flashEmo = e;
    s.flashT = dur;
  }

  addTrauma(a: number) {
    if (this.reducedMotion) return;
    this.cam.trauma = clamp(this.cam.trauma + a, 0, 1);
  }

  /** Final whistle. w: −1 left wins, +1 right wins, 0 draw. */
  finish(w: -1 | 0 | 1) {
    this.phase = "finish";
    this.fin = { w, t: 0, stage: 0, startShift: this.shift };
    this.emit({ kind: "whistle" });
    this.targetTimeScale = this.reducedMotion ? 1 : 0.36;
    this.flash = 0.5;
    if (w === 0) {
      this.rope.cut();
      this.emit({ kind: "snap" });
      this.addTrauma(0.6);
      for (const s of this.slots) {
        s.gk.setMode("sit");
        s.gk.grip = false;
      }
      return;
    }
    const ls = -w as -1 | 1;
    for (const s of this.slots) {
      if (s.side === ls) {
        s.gk.setMode("dragged");
        // how far each loser slides: front two end up in the mud
        const target = s.index === 0 ? PIT_X + ls * 6 : s.index === 1 ? PIT_X + ls * 86 : null;
        const cur = this.baseX(s.side, s.index) + this.shift + w * 70;
        s.diveTarget = target === null ? 70 + (4 - s.index) * 6 : Math.abs(cur - target);
      } else {
        s.gk.doHeave(1.2);
      }
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const realDt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      try {
        this.frame(realDt);
      } catch (e) {
        if (!this.warned) console.error("[arena]", e);
        this.warned = true;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Advance one frame (also usable for offline rendering). */
  frame(realDt: number) {
    this.timeScale = damp(this.timeScale, this.targetTimeScale, 8, realDt);
    const dt = realDt * this.timeScale;
    this.t += dt;
    const t = this.t;

    // --- rope position
    let tension = 0.25;
    if (this.phase === "live" || this.phase === "ready") {
      this.ropeSpring.step(this.phase === "live" ? this.ropeTarget : 0, dt);
      tension = this.phase === "live" ? clamp(0.6 + Math.abs(this.ropeSpring.x) * 0.3 + this.intensity * 0.15, 0, 1) : 0.5;
    }
    const u = this.ropeSpring.x;

    // --- finish choreography
    if (this.attract && this.phase === "live") this.driveAttract(dt);
    if (this.fin) this.updateFinish(dt);
    this.shift = -u * MAX_SHIFT + this.finishShift;

    // --- crowd excitement
    const lead = clamp(u, -1, 1);
    this.cheer.L = damp(this.cheer.L, this.phase === "live" ? clamp(0.25 + lead * 0.9, 0, 1) : this.phase === "finish" ? (this.fin && this.fin.w < 0 ? 1 : 0.2) : 0.1, 3, dt);
    this.cheer.R = damp(this.cheer.R, this.phase === "live" ? clamp(0.25 - lead * 0.9, 0, 1) : this.phase === "finish" ? (this.fin && this.fin.w > 0 ? 1 : 0.2) : 0.1, 3, dt);
    this.cheer.all = damp(this.cheer.all, this.intensity, 2, dt);

    // --- geckos
    const ropeYFor = (s: Slot) => ROPE_Y + Math.sin(t * 1.3 + s.index) * 1.5 + (s.index === 4 ? 2 : 0);
    for (const s of this.slots) {
      s.flashT -= dt;
      if (s.flashT <= 0) s.flashEmo = null;
      const emotion = this.emotionFor(s, u);
      let targetX = this.baseX(s.side, s.index) + this.shift;
      if (this.fin && this.fin.w !== 0 && s.side === -this.fin.w) targetX += -s.side * s.dive;
      if (this.fin && this.fin.w === 0) targetX += s.side * 44;
      s.gk.update(dt, { mode: s.gk.mode, targetX, ropeY: ropeYFor(s), tension, emotion, t, sink: s.sink }, this.fx);
      s.gk.setLabelVisible(this.showLabels && this.phase !== "finish");
    }

    // --- rope pins from hands
    const order = this.pinOrder();
    order.forEach(({ slot, hand }, k) => {
      const [hx, hy] = slot.gk.hands[hand];
      const on = slot.gk.holding && slot.gk.grip;
      this.rope.setPin(k, hx, hy, on);
    });
    this.rope.step(dt, tension, t);
    this.rope.render(t);

    // --- particles & env
    this.fx.update(dt, t);
    this.env.update(t, dt, this.cheer);

    // --- camera
    const live = this.phase === "live";
    const party = !!this.fin && this.fin.w !== 0 && this.fin.stage === 2;
    const focusTarget = party ? this.fin!.w * 190 : this.fin && this.fin.w !== 0 ? PIT_X - 960 + -this.fin.w * 60 + this.shift * 0.3 : this.hint && !this.fin ? this.hint.focus : this.shift * 0.42;
    this.cam.focus = damp(this.cam.focus, focusTarget, this.fin ? 2.4 : 3, realDt);
    const zoomTarget = this.fin ? (this.fin.w !== 0 && !party ? 1.17 : 1.05) : this.hint ? this.hint.zoom : live ? 1 + this.intensity * 0.1 : this.phase === "ready" ? 1.03 : 1;
    this.cam.zoom = damp(this.cam.zoom, zoomTarget * this.cam.baseZoom, 2.2, realDt);
    this.cam.trauma = Math.max(0, this.cam.trauma - realDt * 1.6);
    const sh = this.cam.trauma * this.cam.trauma * 22;
    this.cam.sx = noise1(this.t * 22) * sh;
    this.cam.sy = noise1(this.t * 22 + 50) * sh;
    this.applyCamera();

    // --- overlay
    const lbTarget = this.fin && this.fin.stage < (this.fin.w === 0 ? 1 : 2) && !this.reducedMotion ? 1 : 0;
    this.letterbox = damp(this.letterbox, lbTarget, 5, realDt);
    set(this.env.letterTop, { height: f1(this.letterbox * 86) });
    set(this.env.letterBot, { y: f1(1081 - this.letterbox * 86), height: f1(this.letterbox * 86) });
    this.flash = Math.max(0, this.flash - realDt * 2.4);
    set(this.env.flash, { opacity: f1(this.flash * 0.6) });
  }

  private emotionFor(s: Slot, u: number): Emotion {
    if (s.flashEmo && this.phase === "live") return s.flashEmo;
    if (this.phase === "idle") return "idle";
    if (this.phase === "ready") return "ready";
    if (this.phase === "finish" && this.fin) {
      if (this.fin.w === 0) return "dizzy";
      const won = s.side === this.fin.w;
      if (won) return this.fin.t > 0.9 ? "joy" : "beast";
      if (s.gk.mode === "dragged") return "panic";
      return s.index % 2 === 0 ? "angry" : "sad";
    }
    // live: own z with hysteresis
    const next = emotionForZ(s.z);
    if (next !== s.emotion) {
      const th = { beast: 1.5, confident: 0.3, strain: 0, worried: -0.3, panic: -1.5 } as Record<string, number>;
      const margin = 0.12;
      const z = s.z;
      const ok =
        (next === "beast" && z > th.beast + margin) ||
        (next === "panic" && z < th.panic - margin) ||
        (next === "confident" && z > th.confident + margin && z < th.beast - margin) ||
        (next === "worried" && z < th.worried - margin && z > th.panic + margin) ||
        (next === "strain" && Math.abs(z) < 0.3 - margin);
      if (ok) s.emotion = next;
    }
    // danger overrides: team close to the mud
    const teamLosing = s.side < 0 ? u < -0.7 : u > 0.7;
    if (teamLosing) return s.index <= 1 ? "panic" : s.emotion === "beast" ? "strain" : "worried";
    return s.emotion;
  }

  private updateFinish(dt: number) {
    const F = this.fin!;
    F.t += dt;
    if (F.w === 0) {
      if (F.t > 1.0 && F.stage === 0) {
        F.stage = 1;
        this.targetTimeScale = 1;
        for (const s of this.slots) this.fx.dust(s.gk.x, GROUND, 1, s.side);
        this.emit({ kind: "thud" });
        this.emit({ kind: "celebrate" });
      }
      return;
    }
    const w = F.w;
    const ls = -w as -1 | 1;
    // whole rope lurches toward the winners
    this.finishShift = lerp(0, w * 70, easeInOutCubic(clamp(F.t / 0.6, 0, 1)));
    // losers lose grip and dive
    if (F.t > 0.28) {
      const k = easeOutCubic(clamp((F.t - 0.28) / 0.95, 0, 1));
      for (const s of this.slots) {
        if (s.side !== ls) continue;
        if (s.gk.grip) {
          s.gk.grip = false;
          if (s.index === 0) this.emit({ kind: "dive" });
        }
        s.dive = s.diveTarget * k;
        const inPit = Math.abs(s.gk.x - PIT_X) < PIT_HALF - 6;
        if (inPit && !s.gk.splashed) {
          s.gk.splashed = true;
          s.sink = 1;
          this.fx.mud(s.gk.x, GROUND, 1);
          this.env.splash(s.gk.x);
          this.emit({ kind: "splash", side: s.side });
          this.addTrauma(0.55);
          for (const o of this.slots) if (o.side === ls && !o.gk.splashed) o.gk.mud = Math.max(o.gk.mud, 0.35);
        }
      }
    }
    if (F.t > 1.15 && F.stage === 0) {
      F.stage = 1;
      for (const s of this.slots) {
        if (s.side === ls) s.gk.setMode("sit");
      }
    }
    if (F.t > 1.35 && F.stage === 1) {
      F.stage = 2;
      this.targetTimeScale = 1;
      for (const s of this.slots) {
        if (s.side === w) {
          s.gk.setMode("celebrate");
          s.gk.grip = false;
          this.fx.confetti(s.gk.x, s.gk.y - 120, 16, PARTY);
        }
      }
      this.emit({ kind: "cheer", side: w });
      this.emit({ kind: "celebrate", side: w });
    }
    // keep the confetti coming for the whole celebration
    if (F.stage === 2 && F.t < PARTY_SECONDS && Math.random() < dt * 3.4) {
      const winners = this.slots.filter((q) => q.side === w);
      const s = winners[Math.floor(Math.random() * winners.length)];
      if (s) this.fx.confetti(s.gk.x + (Math.random() - 0.5) * 120, s.gk.y - 150, 9, PARTY);
    }
  }

  private applyCamera() {
    const c = this.cam;
    for (const [layer, p] of this.parallax) {
      const z = 1 + (c.zoom - 1) * p;
      const tx = -c.focus * p;
      layer.setAttribute(
        "transform",
        `translate(${f1(960 + c.sx * p)} ${f1(PIVOT_Y + c.sy * p)}) scale(${z.toFixed(4)}) translate(${f1(-960 + tx)} ${-PIVOT_Y})`,
      );
    }
  }

  /** Fit the scene for narrow screens. */
  setBaseZoom(z: number) {
    this.cam.baseZoom = z;
  }

  /**
   * Frame the scene for the screen shape. Landscape covers the screen; portrait (phones)
   * shows the middle of the arena in the lower part of the screen with sky above for the UI.
   * groundFrac = where the ground line sits on screen (0 top … 1 bottom).
   */
  setViewport(w: number, h: number, groundFrac = 0.8) {
    const aspect = w / Math.max(h, 1);
    if (aspect >= 1.2) {
      this.svg.setAttribute("viewBox", "0 0 1920 1080");
      this.svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
      this.layers.overlay.removeAttribute("transform");
      this.layers.fg.style.display = "";
      return;
    }
    const W = clamp(1920 * aspect * 1.3, 1040, 1920);
    const H = W / aspect;
    const x0 = 960 - W / 2;
    const y0 = GROUND - groundFrac * H;
    this.svg.setAttribute("viewBox", `${f1(x0)} ${f1(y0)} ${f1(W)} ${f1(H)}`);
    this.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    this.layers.overlay.setAttribute("transform", `translate(${f1(x0)} ${f1(y0)}) scale(${(W / 1920).toFixed(4)} ${(H / 1080).toFixed(4)})`);
    this.layers.fg.style.display = "none";
  }

  intensityFor(remainingSec: number) {
    this.intensity = 1 - smoothstep(0, 12, remainingSec);
  }

  destroy() {
    this.stop();
    for (const s of this.slots) s.gk.destroy();
    this.slots = [];
    this.listeners.clear();
    this.svg?.replaceChildren();
  }
}

export type { GeckoMode };
