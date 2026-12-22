// Pooled vector particles: dust, mud, sweat, steam, confetti, sparkles.
import { el, set } from "./svg";
import { f1 } from "./math";
import { GROUND, type ParticleSink } from "./gecko";

const SHAPES = {
  circle: "M-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0Z",
  drop: "M0-1.7C.75-.6 1-.15 1 .35a1 1 0 0 1-2 0C-1-.15-.75-.6 0-1.7Z",
  rect: "M-1-.55h2v1.1h-2Z",
  star: "M0-1.2L.3-.3 1.2 0 .3.3 0 1.2-.3.3-1.2 0-.3-.3Z",
  blob: "M-1 .1C-1.1-.6-.4-1.1.2-.95.9-.8 1.15-.2.95.35.75.95-.1 1.1-.55.85-.85.7-.95.45-1 .1Z",
};
type Shape = keyof typeof SHAPES;

interface P {
  el: SVGPathElement;
  on: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r0: number;
  r1: number;
  rot: number;
  vr: number;
  g: number;
  drag: number;
  a0: number;
  stick: boolean;
  shape: Shape;
  flutter: number;
}

export class Particles implements ParticleSink {
  private pool: P[] = [];
  private cursor = 0;
  scale = 1;

  constructor(layer: SVGGElement, n = 260) {
    for (let i = 0; i < n; i++) {
      const e = el("path", { d: SHAPES.circle, opacity: 0 }, layer);
      this.pool.push({ el: e, on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, r0: 1, r1: 1, rot: 0, vr: 0, g: 0, drag: 0, a0: 1, stick: false, shape: "circle", flutter: 0 });
    }
  }

  private take(): P {
    for (let k = 0; k < this.pool.length; k++) {
      const p = this.pool[(this.cursor + k) % this.pool.length];
      if (!p.on) {
        this.cursor = (this.cursor + k + 1) % this.pool.length;
        return p;
      }
    }
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    return p;
  }

  spawn(o: Partial<P> & { x: number; y: number; color: string; shape?: Shape }) {
    if (Math.random() > this.scale) return;
    const p = this.take();
    p.on = true;
    p.x = o.x;
    p.y = o.y;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.life = 0;
    p.max = o.max ?? 1;
    p.r0 = o.r0 ?? 4;
    p.r1 = o.r1 ?? p.r0;
    p.rot = o.rot ?? Math.random() * 360;
    p.vr = o.vr ?? 0;
    p.g = o.g ?? 0;
    p.drag = o.drag ?? 0;
    p.a0 = o.a0 ?? 1;
    p.stick = o.stick ?? false;
    p.flutter = o.flutter ?? 0;
    if (p.shape !== (o.shape ?? "circle")) {
      p.shape = o.shape ?? "circle";
      set(p.el, { d: SHAPES[p.shape] });
    }
    set(p.el, { fill: o.color });
  }

  dust(x: number, y: number, amount: number, dir: number) {
    const n = Math.max(1, Math.round(2 + amount * 4));
    for (let i = 0; i < n; i++) {
      const c = Math.random() < 0.5 ? "#f6dcae" : "#e7bf86";
      this.spawn({ x: x + (Math.random() - 0.5) * 14, y: y - 2, vx: dir * (30 + Math.random() * 70) * amount + (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 50 * amount, r0: 3 + Math.random() * 3, r1: 11 + Math.random() * 10 * amount, max: 0.6 + Math.random() * 0.5, drag: 2.5, g: -10, a0: 0.75, color: c, shape: "circle" });
    }
  }

  sweat(x: number, y: number, dir: number) {
    this.spawn({ x: x + (Math.random() - 0.5) * 10, y, vx: dir * (40 + Math.random() * 60), vy: -90 - Math.random() * 60, r0: 3.6, r1: 3, max: 0.9, g: 600, rot: 0, color: "#9fe3ff", shape: "drop", a0: 0.95 });
  }

  steam(x: number, y: number, dir: number) {
    this.spawn({ x, y, vx: dir * (20 + Math.random() * 30), vy: -40 - Math.random() * 30, r0: 3, r1: 12, max: 0.8, drag: 1.5, g: -30, a0: 0.7, color: "#ffffff", shape: "circle" });
  }

  mud(x: number, y: number, amount: number) {
    // crown of big blobs + spray
    for (let i = 0; i < Math.round(amount * 8); i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.3;
      const sp = 380 + Math.random() * 420;
      this.spawn({ x: x + (Math.random() - 0.5) * 30, y: y - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r0: 9 + Math.random() * 7, r1: 6, max: 1.6, g: 1300, color: "#4e2f17", shape: "blob", vr: (Math.random() - 0.5) * 500, stick: true, a0: 1 });
    }
    const n = Math.round(10 + amount * 30);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const sp = 160 + Math.random() * 380 * amount;
      const c = Math.random() < 0.5 ? "#5b3a1f" : Math.random() < 0.5 ? "#6e4627" : "#43291a";
      this.spawn({ x: x + (Math.random() - 0.5) * 50, y: y - 4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r0: 3 + Math.random() * 6, r1: 2.5 + Math.random() * 4, max: 1.4 + Math.random() * 0.8, g: 1200, color: c, shape: "blob", vr: (Math.random() - 0.5) * 600, stick: true, a0: 1 });
    }
  }

  confetti(x: number, y: number, n: number, colors: string[]) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
      const sp = 300 + Math.random() * 520;
      this.spawn({ x: x + (Math.random() - 0.5) * 40, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r0: 5 + Math.random() * 3, r1: 5, max: 2.6 + Math.random() * 1.2, g: 520, drag: 1.4, vr: (Math.random() - 0.5) * 900, color: colors[i % colors.length], shape: Math.random() < 0.7 ? "rect" : "star", flutter: 1, a0: 1 });
    }
  }

  sparkle(x: number, y: number) {
    this.spawn({ x, y, vx: 0, vy: -20, r0: 2, r1: 7, max: 0.45, color: "#fff6c8", shape: "star", vr: 200, a0: 1 });
  }

  update(dt: number, t: number) {
    for (const p of this.pool) {
      if (!p.on) continue;
      p.life += dt;
      if (p.life >= p.max) {
        p.on = false;
        set(p.el, { opacity: 0 });
        continue;
      }
      const k = p.life / p.max;
      if (p.drag) {
        const d = Math.exp(-p.drag * dt);
        p.vx *= d;
        p.vy *= d;
      }
      p.vy += p.g * dt;
      if (p.flutter) p.vx += Math.sin(t * 9 + p.rot) * 220 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.stick && p.y > GROUND + 6 && p.vy > 0) {
        p.y = GROUND + 6 + Math.random() * 10;
        p.vx = 0;
        p.vy = 0;
        p.g = 0;
        p.vr = 0;
        p.stick = false;
        p.r1 = p.r0 * 1.3;
        p.max = p.life + 2.5;
      }
      const r = p.r0 + (p.r1 - p.r0) * k;
      const a = p.a0 * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
      const sx = p.flutter ? Math.abs(Math.cos(t * 8 + p.rot * 0.1)) * r + 0.6 : r;
      set(p.el, { transform: `translate(${f1(p.x)} ${f1(p.y)}) rotate(${f1(p.rot)}) scale(${f1(sx)} ${f1(r)})`, opacity: a.toFixed(2) });
    }
  }
}
