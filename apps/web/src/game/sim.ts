// Local simulated price feed: random-walk ticks every 5–8 s per token, like the CoinGecko stream.
import { zOf, teamPull, ropeOf, D_KO } from "@tug/shared";

export interface SimToken {
  id: string;
  sigma1m: number;
  price: number;
}

export interface SimTick {
  id: string;
  price: number;
}

export class SimFeed {
  prices: Record<string, number> = {};
  baseline: Record<string, number> = {};
  z: Record<string, number> = {};
  private nextAt: Record<string, number> = {};
  private drift: Record<string, number> = {};
  t = 0;

  constructor(private tokens: SimToken[], private drama = 1.6) {
    for (const k of tokens) {
      this.prices[k.id] = k.price;
      this.baseline[k.id] = k.price;
      this.z[k.id] = 0;
      this.nextAt[k.id] = Math.random() * 6;
      this.drift[k.id] = (Math.random() - 0.5) * 0.9;
    }
  }

  step(dt: number): SimTick[] {
    this.t += dt;
    const out: SimTick[] = [];
    for (const k of this.tokens) {
      if (this.t < this.nextAt[k.id]) continue;
      const gap = 5 + Math.random() * 3;
      this.nextAt[k.id] = this.t + gap;
      const sd = k.sigma1m * Math.sqrt(gap / 60) * this.drama;
      const n = (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      const mu = this.drift[k.id] * k.sigma1m * (gap / 60) * this.drama;
      this.prices[k.id] *= Math.exp(n * sd + mu);
      this.z[k.id] = zOf(this.prices[k.id], this.baseline[k.id], k.sigma1m);
      out.push({ id: k.id, price: this.prices[k.id] });
    }
    return out;
  }

  pulls(a: string[], b: string[]): [number, number] {
    return [teamPull(a, this.z), teamPull(b, this.z)];
  }

  rope(a: string[], b: string[]) {
    const [pa, pb] = this.pulls(a, b);
    const D = pa - pb;
    return { D, rope: ropeOf(D), ko: Math.abs(D) >= D_KO };
  }
}
