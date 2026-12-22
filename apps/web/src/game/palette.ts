// Gecko colour system: every gecko's skin is derived from its token's logo.
import { hashStr } from "./math";

export interface GeckoPalette {
  skin: string;
  skinLight: string;
  skinShade: string;
  belly: string;
  spots: string;
  outline: string;
  hue: number;
}

export function hsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const x = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${x(f(0))}${x(f(8))}${x(f(4))}`;
}

/** Hue-aware lightness: yellows/greens look brighter, blues/purples darker, so equalise a little. */
function lightFor(h: number) {
  const hh = ((h % 360) + 360) % 360;
  if (hh > 40 && hh < 75) return 54; // yellows
  if (hh >= 75 && hh < 170) return 52; // greens
  if (hh >= 200 && hh < 290) return 60; // blues/purples
  return 57;
}

export function paletteFromHue(h: number, s = 65): GeckoPalette {
  const sat = Math.max(48, Math.min(78, s));
  const L = lightFor(h);
  return {
    hue: h,
    skin: hsl(h, sat, L),
    skinLight: hsl(h + 6, sat - 4, Math.min(L + 14, 80)),
    skinShade: hsl(h - 8, sat + 4, L - 15),
    belly: hsl(h + 18, sat * 0.55, 84),
    spots: hsl(h - 14, sat + 6, L - 24),
    outline: hsl(h - 10, Math.min(sat, 55), 17),
  };
}

/** Curated fallbacks for grey logos: lime, leopard gold, day-gecko blue, crested orange, violet. */
const FALLBACK_HUES = [98, 42, 196, 22, 268];

export function fallbackPalette(key: string): GeckoPalette {
  return paletteFromHue(FALLBACK_HUES[hashStr(key) % FALLBACK_HUES.length], 66);
}

const cache = new Map<string, Promise<GeckoPalette>>();

/** Sample a logo's most saturated hue. Falls back to a curated palette for grey/failed logos. */
export function paletteForToken(key: string, imageUrl: string | undefined): Promise<GeckoPalette> {
  const k = `${key}|${imageUrl ?? ""}`;
  let p = cache.get(k);
  if (!p) {
    p = sampleHue(imageUrl).then((r) => (r ? paletteFromHue(r.h, r.s) : fallbackPalette(key)));
    cache.set(k, p);
  }
  return p;
}

/** The most prominent saturated hue in RGBA pixels, or null for grey images. Shared with the server's share cards. */
export function hueFromPixels(data: ArrayLike<number>): { h: number; s: number } | null {
  const bins = new Float64Array(36);
  const hueSum = new Float64Array(36);
  const satSum = new Float64Array(36);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    total++;
    if (d < 0.08) continue;
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const w = s * (1 - Math.abs(l - 0.5) * 1.4);
    if (w <= 0) continue;
    const bin = Math.floor(h / 10) % 36;
    bins[bin] += w;
    hueSum[bin] += h * w;
    satSum[bin] += s * w;
  }
  let best = -1, bw = 0, sumW = 0;
  for (let i = 0; i < 36; i++) {
    const w = bins[i] + 0.5 * (bins[(i + 35) % 36] + bins[(i + 1) % 36]);
    sumW += bins[i];
    if (w > bw) { bw = w; best = i; }
  }
  if (best < 0 || total === 0 || sumW / total < 0.06) return null;
  return { h: hueSum[best] / bins[best] || best * 10 + 5, s: (satSum[best] / bins[best]) * 100 };
}

function sampleHue(url: string | undefined): Promise<{ h: number; s: number } | null> {
  if (!url || typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const done = (v: { h: number; s: number } | null) => resolve(v);
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        const N = 28;
        const c = document.createElement("canvas");
        c.width = c.height = N;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, N, N);
        const { data } = ctx.getImageData(0, 0, N, N);
        done(hueFromPixels(data));
      } catch {
        done(null);
      }
    };
    img.src = url;
  });
}
