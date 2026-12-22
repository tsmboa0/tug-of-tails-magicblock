// All sound is synthesised with WebAudio: no files, no licensing.
import { soundMode } from "../lib/store";

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdDuck: GainNode | null = null;
  private crowdDucked = false;
  private crowdFilter: BiquadFilterNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled = soundMode() !== "off";

  private ac() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (!v) this.crowd(0);
    if (this.master) this.master.gain.value = v ? 0.55 : 0;
  }

  /** Shared context, output and noise for the soundtrack. Null while muted. */
  bus(): { ctx: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
    const ctx = this.ac();
    return ctx && this.master && this.noiseBuf ? { ctx, out: this.master, noise: this.noiseBuf } : null;
  }

  /** Call from any user gesture so later sounds can play. */
  unlock() {
    this.ac();
  }

  private tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.3, slideTo?: number, delay = 0) {
    const ctx = this.ac();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, filter: BiquadFilterType, f0: number, f1?: number, q = 1, delay = 0) {
    const ctx = this.ac();
    if (!ctx || !this.master || !this.noiseBuf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  pop() {
    this.tone(680, 0.09, "sine", 0.25, 340);
  }
  select() {
    this.tone(420, 0.16, "triangle", 0.22, 880);
    this.tone(880, 0.1, "sine", 0.12, 1320, 0.06);
  }
  unselect() {
    this.tone(600, 0.12, "triangle", 0.18, 300);
  }
  lockIn() {
    this.noise(0.18, 0.4, "lowpass", 600, 120, 1);
    this.tone(140, 0.25, "sine", 0.45, 70);
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, "triangle", 0.16, undefined, 0.06 * i));
  }
  beep(final: boolean) {
    this.tone(final ? 1046 : 784, final ? 0.42 : 0.16, "square", 0.12);
  }
  whistle() {
    const ctx = this.ac();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    for (const det of [0, 7]) {
      const o = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      const g = ctx.createGain();
      o.frequency.value = 2650 + det;
      lfo.frequency.value = 26;
      lg.gain.value = 90;
      lfo.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.03);
      g.gain.setValueAtTime(0.09, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      o.connect(g).connect(this.master);
      o.start(t);
      lfo.start(t);
      o.stop(t + 0.7);
      lfo.stop(t + 0.7);
    }
    this.noise(0.6, 0.05, "bandpass", 3000, 3000, 2);
  }
  heave(k: number) {
    // rope creak + effort chirp
    this.noise(0.16, 0.12 + k * 0.12, "bandpass", 900 + Math.random() * 400, 500, 6);
    if (Math.random() < 0.6) this.tone(300 + Math.random() * 80, 0.12, "sawtooth", 0.05 + k * 0.04, 180);
  }
  slip(k: number) {
    this.noise(0.22, 0.1 + k * 0.1, "highpass", 1800, 600, 1);
    if (Math.random() < 0.5) this.tone(900, 0.18, "sine", 0.08, 520);
  }
  chirp() {
    const f = 1400 + Math.random() * 500;
    this.tone(f, 0.05, "sine", 0.1, f * 1.3);
    this.tone(f * 1.1, 0.05, "sine", 0.08, f * 1.4, 0.07);
  }
  thud() {
    this.tone(110, 0.22, "sine", 0.4, 55);
    this.noise(0.12, 0.2, "lowpass", 400, 100);
  }
  dive() {
    this.noise(0.5, 0.25, "bandpass", 400, 1500, 1.2);
  }
  splash() {
    this.noise(0.7, 0.55, "lowpass", 2400, 160, 0.8);
    this.tone(90, 0.4, "sine", 0.5, 40);
    for (let i = 0; i < 6; i++) this.tone(300 + Math.random() * 500, 0.07, "sine", 0.12, 900 + Math.random() * 600, 0.15 + i * 0.07);
  }
  snap() {
    this.noise(0.25, 0.6, "highpass", 1200, 4000, 0.7);
    this.tone(200, 0.12, "square", 0.15, 60);
  }
  cheer() {
    this.noise(1.6, 0.18, "bandpass", 900, 1300, 0.6);
    for (let i = 0; i < 10; i++) setTimeout(() => this.chirp(), i * 110 + Math.random() * 80);
  }
  /** Crowd bed: level 0..1 */
  crowd(level: number) {
    const ctx = this.ac();
    if (!ctx || !this.master || !this.noiseBuf) return;
    if (!this.crowdGain) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      this.crowdFilter = ctx.createBiquadFilter();
      this.crowdFilter.type = "bandpass";
      this.crowdFilter.frequency.value = 700;
      this.crowdFilter.Q.value = 0.5;
      this.crowdGain = ctx.createGain();
      this.crowdGain.gain.value = 0;
      this.crowdDuck = ctx.createGain();
      this.crowdDuck.gain.value = this.crowdDucked ? 0.5 : 1;
      src.connect(this.crowdFilter).connect(this.crowdGain).connect(this.crowdDuck).connect(this.master);
      src.start();
    }
    const t = ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(t);
    this.crowdGain.gain.setTargetAtTime(level * 0.12, t, 0.4);
    this.crowdFilter!.frequency.setTargetAtTime(600 + level * 700, t, 0.4);
  }

  /** The crowd drops 6 dB under the commentary: down in 80 ms, back up over half a second. */
  duckCrowd(on: boolean) {
    if (this.crowdDucked === on) return;
    this.crowdDucked = on;
    if (!this.ctx || !this.crowdDuck) return;
    const t = this.ctx.currentTime;
    this.crowdDuck.gain.cancelScheduledValues(t);
    this.crowdDuck.gain.setTargetAtTime(on ? 0.5 : 1, t, on ? 0.027 : 0.17);
  }
}

export const sfx = new Sfx();
