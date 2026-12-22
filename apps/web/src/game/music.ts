// Generated soundtrack: a small step sequencer with three styles. No audio files, nothing to license.
// Every note is scheduled on the audio clock, so the tempo can climb smoothly in the last ten seconds.
import { sfx } from "./audio";

export type Cue = "menu" | "match";
export type Sting = "win" | "lose" | "draw";

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A handful of synthesised instruments. Works on live and offline audio contexts. */
export class Kit {
  constructor(private ctx: BaseAudioContext, private out: AudioNode, private noise: AudioBuffer) {}

  private env(t: number, peak: number, decay: number, attack = 0.004, dest: AudioNode = this.out) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }
  private osc(t: number, type: OscillatorType, f0: number, f1: number, slide: number, peak: number, decay: number, attack?: number, dest?: AudioNode) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + slide);
    o.connect(this.env(t, peak, decay, attack, dest));
    o.start(t);
    o.stop(t + decay + 0.08);
    return o;
  }
  private hiss(t: number, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(this.env(t, peak, decay, 0.002));
    s.start(t, (t * 7.3) % 1.7);
    s.stop(t + decay + 0.06);
  }
  private filtered(freq: number, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(this.out);
    return f;
  }

  kick(t: number, v = 1) {
    this.osc(t, "sine", 140, 47, 0.09, 0.85 * v, 0.22);
  }
  snare(t: number, v = 1) {
    this.hiss(t, "bandpass", 1900, 0.8, 0.5 * v, 0.12);
    this.osc(t, "triangle", 210, 150, 0.05, 0.22 * v, 0.08);
  }
  clap(t: number, v = 1) {
    this.hiss(t, "bandpass", 1500, 1.1, 0.4 * v, 0.05);
    this.hiss(t + 0.014, "bandpass", 1700, 1.1, 0.42 * v, 0.1);
  }
  shaker(t: number, v = 1) {
    this.hiss(t, "highpass", 6500, 0.7, 0.3 * v, 0.035);
  }
  conga(t: number, f: number, v = 1) {
    this.osc(t, "sine", f * 1.5, f, 0.03, 0.42 * v, 0.16);
    this.hiss(t, "bandpass", f * 5, 1, 0.1 * v, 0.018);
  }
  tom(t: number, f: number, v = 1) {
    this.osc(t, "sine", f * 1.7, f, 0.06, 0.7 * v, 0.3);
    this.hiss(t, "lowpass", 900, 0.7, 0.16 * v, 0.03);
  }
  wood(t: number, f: number, v = 1) {
    this.osc(t, "triangle", f, f * 0.96, 0.02, 0.3 * v, 0.05);
  }
  cowbell(t: number, v = 1) {
    const f = this.filtered(2600);
    this.osc(t, "square", 562, 562, 0, 0.1 * v, 0.14, 0.002, f);
    this.osc(t, "square", 845, 845, 0, 0.08 * v, 0.12, 0.002, f);
  }
  marimba(t: number, midi: number, v = 1) {
    const f = hz(midi);
    this.osc(t, "sine", f, f, 0, 0.36 * v, 0.42);
    this.osc(t, "sine", f * 3.93, f * 3.93, 0, 0.09 * v, 0.09);
    this.osc(t, "sine", f * 9.2, f * 9.2, 0, 0.02 * v, 0.03);
  }
  kalimba(t: number, midi: number, v = 1) {
    const f = hz(midi);
    this.osc(t, "sine", f, f, 0, 0.3 * v, 0.7);
    this.osc(t, "sine", f * 5.4, f * 5.4, 0, 0.05 * v, 0.06);
  }
  pluck(t: number, midi: number, v = 1) {
    this.osc(t, "triangle", hz(midi), hz(midi), 0, 0.2 * v, 0.2, 0.003, this.filtered(2400));
  }
  bass(t: number, midi: number, v = 1, dur = 0.24) {
    const f = hz(midi);
    const lp = this.filtered(620);
    this.osc(t, "triangle", f, f, 0, 0.6 * v, dur, 0.008, lp);
    this.osc(t, "sine", f, f, 0, 0.3 * v, dur, 0.008);
  }
  chip(t: number, midi: number, v = 1, dur = 0.12) {
    this.osc(t, "square", hz(midi), hz(midi), 0, 0.12 * v, dur, 0.003, this.filtered(4200));
  }
  /** Brassy slide for the "wah-wah" when you lose. */
  wah(t: number, midi: number, to: number, v: number, dur: number) {
    const lp = this.filtered(700, 4);
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1500, t + dur * 0.35);
    lp.frequency.linearRampToValueAtTime(450, t + dur);
    this.osc(t, "sawtooth", hz(midi), hz(to), dur, 1.1 * v, dur, 0.03, lp);
  }
}

export interface Style {
  id: string;
  name: string;
  blurb: string;
  /** [normal, last ten seconds] beats per minute */
  bpm: Record<Cue, [number, number]>;
  swing: number;
  /** Schedule one 16th note. k = energy 0..1. */
  step(cue: Cue, bar: number, s: number, t: number, k: number, kit: Kit): void;
}

type Hits = Record<number, number>;

export const STYLES: Style[] = [
  {
    id: "mambo",
    name: "Mudpit Mambo",
    blurb: "Tropical marimba, congas and cowbell. Sunny on the home screen, bouncy in the match.",
    bpm: { menu: [98, 98], match: [120, 138] },
    swing: 0.12,
    step(cue, bar, s, t, k, kit) {
      const C = [60, 64, 67], Am = [57, 60, 64], F = [53, 57, 60], G = [55, 59, 62];
      const prog = cue === "menu" ? [C, Am, F, G] : [C, Am, F, G, C, F, G, C];
      const ch = prog[bar % prog.length];
      // marimba on a 3-3-2 pattern
      const arp: Hits = cue === "menu" ? { 0: 0, 3: 1, 6: 2, 10: 1, 13: 2 } : { 0: 0, 3: 2, 6: 1, 8: 3, 11: 2, 14: 1 };
      if (s in arp) {
        const i = arp[s];
        kit.marimba(t, (i === 3 ? ch[0] + 12 : ch[i]) + 12, (s === 0 ? 0.85 : 0.62) * (cue === "menu" ? 0.8 : 0.9));
      }
      // tune: call for two bars, answer for two
      const call: Hits = { 0: 79, 3: 81, 6: 79, 8: 76, 11: 74, 14: 76, 16: 79, 19: 76, 22: 74, 24: 72 };
      const answer: Hits = { 0: 81, 3: 79, 6: 76, 8: 79, 11: 81, 14: 84, 16: 81, 20: 79, 24: 76, 28: 74 };
      const phrase = bar % 8;
      const i = (phrase % 2) * 16 + s;
      const singing = cue === "menu" ? phrase >= 4 && phrase < 6 : phrase >= 4 || k > 0.6;
      const tune = Math.floor(phrase / 2) % 2 ? answer : call;
      if (singing && i in tune) kit.marimba(t, tune[i], cue === "menu" ? 0.55 : 0.8);
      // bass: root, root, fifth
      if (s === 0 || s === 6) kit.bass(t, ch[0] - 24, s ? 0.75 : 1);
      if (s === 12) kit.bass(t, ch[0] - 17, 0.7);
      // percussion
      if (s % 2 === 0) kit.shaker(t, s % 4 === 2 ? 0.8 : 0.45);
      const conga: Record<number, [number, number]> = { 4: [330, 0.7], 6: [220, 0.8], 7: [220, 0.6], 12: [330, 0.7], 14: [220, 0.9], 15: [220, 0.65] };
      if (s in conga && (cue === "match" || s > 10)) kit.conga(t, conga[s][0], conga[s][1] * (cue === "menu" ? 0.5 : 0.9));
      if (cue === "menu") {
        if (s === 0 || s === 8) kit.kick(t, 0.45);
        return;
      }
      if (k > 0.5 ? s % 4 === 0 : s === 0 || s === 8) kit.kick(t, 0.85);
      if (s === 4 || s === 12) kit.clap(t, 0.5 + k * 0.4);
      if (k > 0.35 && (s === 2 || s === 5 || s === 8 || s === 11 || s === 14)) kit.cowbell(t, 0.5 + k * 0.4);
      if (k > 0.7) {
        if (s % 2) kit.shaker(t, 0.7);
        if (bar % 2 && s >= 12) kit.snare(t, 0.35 + (s - 12) * 0.15);
      }
    },
  },
  {
    id: "drums",
    name: "Jungle Drums",
    blurb: "Big tribal toms, kalimba and claps. Less melody, more tension.",
    bpm: { menu: [90, 90], match: [112, 132] },
    swing: 0.06,
    step(cue, bar, s, t, k, kit) {
      const notes = [62, 65, 67, 69, 72, 74];
      const riff: Hits = { 0: 0, 6: 2, 10: 3, 14: 1 };
      const lift: Hits = { 0: 4, 3: 3, 6: 2, 8: 3, 12: 5, 14: 4 };
      const r = bar % 4 === 3 ? lift : riff;
      if (s in r) kit.kalimba(t, notes[r[s]] + (cue === "match" && k > 0.6 ? 12 : 0), cue === "menu" ? 0.9 : 0.75);
      if (s === 0) kit.bass(t, bar % 4 === 2 ? 34 : 38, 0.8, 0.9);
      const low: Hits = { 0: 1, 3: 0.7, 6: 0.8, 10: 0.75, 12: 0.9 };
      if (s in low && (cue === "match" || s === 0 || s === 6)) kit.tom(t, 82, low[s] * (cue === "menu" ? 0.45 : 0.9));
      if (s % 4 === 2) kit.wood(t, s === 6 ? 920 : 760, 0.6);
      if (s % 2 === 0) kit.shaker(t, s % 4 ? 0.65 : 0.35);
      if (cue === "menu") return;
      const mid: Hits = { 2: 0.6, 8: 0.8, 14: 0.8, 15: 0.6 };
      if (s in mid) kit.tom(t, 138, mid[s] * 0.8);
      if (s === 4 || s === 12) kit.clap(t, 0.55 + k * 0.45);
      if (k > 0.45 && (s === 5 || s === 7 || s === 13)) kit.tom(t, 190, 0.55);
      if (k > 0.7) {
        if (s % 4 === 0) kit.kick(t, 0.9);
        if (bar % 2 && s >= 8) kit.tom(t, 110 + s * 9, 0.4 + (s - 8) * 0.06);
      }
    },
  },
  {
    id: "arcade",
    name: "Arcade Showdown",
    blurb: "8-bit arpeggios over a driving beat. The retro, competitive one.",
    bpm: { menu: [110, 110], match: [138, 156] },
    swing: 0,
    step(cue, bar, s, t, k, kit) {
      const Am = [57, 60, 64], F = [53, 57, 60], C = [60, 64, 67], G = [55, 59, 62];
      const ch = [Am, F, C, G][bar % 4];
      const order = [0, 1, 2, 1];
      if (cue === "match" || s % 2 === 0) kit.chip(t, ch[order[(cue === "menu" ? s / 2 : s) % 4]] + 12, (s % 4 === 0 ? 0.6 : 0.4) * (cue === "menu" ? 0.75 : 1), 0.08);
      const lead: Hits = { 0: 76, 3: 74, 6: 72, 8: 74, 12: 69, 16: 72, 19: 74, 22: 76, 24: 79, 28: 76 };
      const i = (bar % 2) * 16 + s;
      if ((bar % 8 >= 4 || k > 0.6) && i in lead) kit.chip(t, lead[i], cue === "menu" ? 0.6 : 0.95, 0.2);
      if (s % 2 === 0 && (cue === "match" || s % 4 === 0)) kit.bass(t, ch[0] - 24 + (s % 4 === 2 ? 12 : 0), 0.75, 0.12);
      if (cue === "menu") {
        if (s === 0 || s === 8) kit.kick(t, 0.5);
        if (s % 4 === 2) kit.shaker(t, 0.5);
        return;
      }
      if (s % 4 === 0 && (k > 0.5 || s % 8 === 0)) kit.kick(t, 0.9);
      if (s === 4 || s === 12) kit.snare(t, 0.75);
      kit.shaker(t, s % 4 === 2 ? 0.7 : 0.3);
      if (k > 0.7 && bar % 2 && s >= 12) kit.snare(t, 0.4 + (s - 12) * 0.15);
    },
  },
];

export function playSting(kind: Sting, t: number, kit: Kit) {
  if (kind === "win") {
    [67, 72, 76, 79].forEach((n, i) => {
      kit.marimba(t + i * 0.1, n, 1);
      kit.chip(t + i * 0.1, n, 0.5, 0.1);
    });
    for (const n of [72, 76, 79, 84]) {
      kit.marimba(t + 0.42, n, 0.8);
      kit.chip(t + 0.42, n, 0.5, 0.7);
      kit.marimba(t + 0.72, n, 0.55);
    }
    kit.bass(t + 0.42, 48, 1, 0.8);
    for (const d of [0, 0.2, 0.42, 0.57, 0.72]) kit.clap(t + d, 0.7);
  } else if (kind === "lose") {
    kit.wah(t, 58, 57.6, 0.8, 0.32);
    kit.wah(t + 0.36, 57, 56.6, 0.8, 0.32);
    kit.wah(t + 0.72, 56, 55.6, 0.8, 0.32);
    kit.wah(t + 1.08, 55, 52, 1, 1.1);
  } else {
    // the rope snaps: a little "huh?"
    for (const [d, n] of [[0, 76], [0.22, 75], [0.5, 71]]) {
      kit.marimba(t + d, n, 1.6);
      kit.pluck(t + d, n - 12, 2);
    }
    kit.bass(t + 0.5, 47, 1, 0.5);
  }
}

const LEVEL = 0.58;
/** Under the commentary the music drops 8 dB. */
const DUCK = 0.4;

class Music {
  style: Style = STYLES[0];
  private cue: Cue | null = null;
  private gain: GainNode | null = null;
  private duckNode: GainNode | null = null;
  private ducked = false;
  private kit: Kit | null = null;
  private timer = 0;
  private n = 0;
  private next = 0;
  private energy = 0;
  private push = 0;
  enabled = true;

  constructor() {
    if (typeof document === "undefined") return;
    // don't keep playing in a pocket or a background tab
    document.addEventListener("visibilitychange", () => {
      const b = sfx.enabled ? sfx.bus() : null;
      if (b) void (document.hidden ? b.ctx.suspend() : b.ctx.resume());
    });
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (!v) this.fade(0, 0.15);
    else if (this.cue) this.fade(1, 0.3);
  }

  setStyle(id: string) {
    const s = STYLES.find((x) => x.id === id);
    if (!s) return;
    this.style = s;
    this.n = 0;
  }

  play(cue: Cue) {
    if (this.cue === cue) return;
    this.cue = cue;
    this.n = 0;
    this.next = 0;
    this.energy = 0;
    this.push = 0;
    this.fade(1, cue === "match" ? 0.1 : 1.2);
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 50);
  }

  stop(fade = 0.5) {
    this.cue = null;
    this.fade(0, fade);
  }

  /** energy: how exciting it is (adds layers). push: the final ten seconds (raises the tempo). */
  set(energy: number, push: number) {
    this.energy = energy;
    this.push = push;
  }

  sting(kind: Sting) {
    if (!this.enabled) return;
    const b = sfx.bus();
    if (!b) return;
    const g = b.ctx.createGain();
    g.gain.value = 0.5;
    g.connect(this.duckNode ?? b.out);
    playSting(kind, b.ctx.currentTime + 0.05, new Kit(b.ctx, g, b.noise));
  }

  /** Dip under the commentary: down in 80 ms, back up over half a second. */
  duck(on: boolean) {
    if (this.ducked === on) return;
    this.ducked = on;
    const b = sfx.bus();
    if (!b || !this.duckNode) return;
    const t = b.ctx.currentTime;
    this.duckNode.gain.cancelScheduledValues(t);
    this.duckNode.gain.setTargetAtTime(on ? DUCK : 1, t, on ? 0.027 : 0.17);
  }

  private fade(to: number, secs: number) {
    const b = sfx.bus();
    if (!b) return;
    if (!this.gain) {
      this.gain = b.ctx.createGain();
      this.gain.gain.value = 0;
      this.duckNode = b.ctx.createGain();
      this.duckNode.gain.value = this.ducked ? DUCK : 1;
      this.gain.connect(this.duckNode).connect(b.out);
      this.kit = new Kit(b.ctx, this.gain, b.noise);
    }
    this.gain.gain.cancelScheduledValues(b.ctx.currentTime);
    this.gain.gain.setTargetAtTime(this.enabled ? to * LEVEL : 0, b.ctx.currentTime, Math.max(secs / 3, 0.02));
  }

  private tick() {
    if (!this.cue || !this.enabled || document.hidden) return;
    const b = sfx.bus();
    if (!b || b.ctx.state !== "running") return;
    if (!this.kit) this.fade(1, 0.6);
    const now = b.ctx.currentTime;
    if (this.next < now - 0.1) this.next = now + 0.06;
    while (this.next < now + 0.2) {
      const [a, z] = this.style.bpm[this.cue];
      const d = 60 / (a + (z - a) * this.push) / 4;
      const late = this.n % 2 ? d * this.style.swing : 0;
      this.style.step(this.cue, Math.floor(this.n / 16), this.n % 16, this.next + late, this.energy, this.kit!);
      this.next += d;
      this.n++;
    }
  }
}

export const music = new Music();
