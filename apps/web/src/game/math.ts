// Small math kit for the arena: easing, damping, noise, IK.

export const TAU = Math.PI * 2;
export const DEG = 180 / Math.PI;

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const invLerp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential approach. `rate` ≈ 1/time-constant. */
export const damp = (cur: number, target: number, rate: number, dt: number) =>
  lerp(target, cur, Math.exp(-rate * dt));

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInCubic = (t: number) => t * t * t;
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOutBack = (t: number, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
export const easeOutElastic = (t: number) =>
  t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;

/** Critically-damped-ish spring with optional underdamping. */
export class Spring {
  v = 0;
  constructor(public x = 0, public k = 60, public c = 12) {}
  step(target: number, dt: number) {
    const a = this.k * (target - this.x) - this.c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Seeded PRNG (mulberry32). */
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

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Smooth 1D value noise in [-1, 1]. */
const NOISE = (() => {
  const r = rng(1337);
  return Array.from({ length: 512 }, () => r() * 2 - 1);
})();
export function noise1(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = NOISE[i & 511];
  const b = NOISE[(i + 1) & 511];
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

/**
 * Two-bone IK. Root (rx, ry) → target (tx, ty), bone lengths l1/l2.
 * bend = +1 or -1 picks which side the middle joint goes.
 */
export function ik2(rx: number, ry: number, tx: number, ty: number, l1: number, l2: number, bend: number) {
  let dx = tx - rx;
  let dy = ty - ry;
  let d = Math.hypot(dx, dy);
  const maxD = l1 + l2 - 0.01;
  if (d > maxD) {
    dx *= maxD / d;
    dy *= maxD / d;
    d = maxD;
  }
  const minD = Math.abs(l1 - l2) + 0.5;
  if (d < minD) {
    const s = minD / Math.max(d, 0.0001);
    dx *= s;
    dy *= s;
    d = minD;
  }
  const a = Math.atan2(dy, dx);
  const cosA1 = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const ang = a + bend * Math.acos(cosA1);
  const jx = rx + Math.cos(ang) * l1;
  const jy = ry + Math.sin(ang) * l1;
  return { jx, jy, ex: rx + dx, ey: ry + dy };
}

/** Rotate point (x, y) by angle (radians) around origin. */
export function rot(x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

export const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
export const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** Catmull-Rom spline through points → SVG cubic path. */
export function smoothPath(pts: ArrayLike<number>, n: number, closed = false, tension = 1): string {
  if (n < 2) return "";
  const X = (i: number) => pts[i * 2];
  const Y = (i: number) => pts[i * 2 + 1];
  let d = `M${f1(X(0))} ${f1(Y(0))}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const i0 = closed ? (i - 1 + n) % n : Math.max(i - 1, 0);
    const i1 = i;
    const i2 = closed ? (i + 1) % n : Math.min(i + 1, n - 1);
    const i3 = closed ? (i + 2) % n : Math.min(i + 2, n - 1);
    const t = tension / 6;
    const c1x = X(i1) + (X(i2) - X(i0)) * t;
    const c1y = Y(i1) + (Y(i2) - Y(i0)) * t;
    const c2x = X(i2) - (X(i3) - X(i1)) * t;
    const c2y = Y(i2) - (Y(i3) - Y(i1)) * t;
    d += `C${f1(c1x)} ${f1(c1y)} ${f1(c2x)} ${f1(c2y)} ${f1(X(i2))} ${f1(Y(i2))}`;
  }
  return closed ? d + "Z" : d;
}
