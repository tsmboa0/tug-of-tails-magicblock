// Live prices from MagicBlock's real-time pricing oracle (Pyth Lazer feeds), read off the Ephemeral
// Rollup once a second, plus our own recording of them: each coin's usual one-minute move (sigma),
// 1h / 24h / 7d change and a sparkline. Until a coin has enough recorded history, its tier's default
// stands in. No CoinGecko anywhere.
import fs from "node:fs";
import path from "node:path";
import { Connection } from "@solana/web3.js";
import { COINS, TIER_MCAP, TIER_SIGMA, SIGMA_MIN, SIGMA_MAX, clamp, type CoinInfo, type TokenMeta, type TokenTag } from "@tug/shared";
import { feedPda } from "./arena";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const DATA_DIR = path.join(ROOT, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const HISTORY_FILE = path.join(DATA_DIR, "oracle-history.json");
const FEEDS: { pyth_lazer_id: number; exponent: number }[] = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/server/data/pyth_lazer_list.json"), "utf8"));
const EXPONENT = new Map(FEEDS.map((f) => [f.pyth_lazer_id, f.exponent]));

/** A price counts as live if the oracle published it within this long. */
const FRESH_MS = 60_000;
const MINUTES_KEPT = 24 * 60;
const HOURS_KEPT = 7 * 24;
/** sigma from the last 3 hours of one-minute returns, once there are at least 30 of them. */
const SIGMA_WINDOW = 180;
const SIGMA_MIN_RETURNS = 30;

export interface Quote {
  price: number;
  raw: bigint;
  /** Oracle publish time, ms. */
  t: number;
}
export type TickListener = (id: string, q: Quote) => void;

interface Series {
  /** One-minute closes: [minute index, price]. */
  m: [number, number][];
  /** Hourly closes: [hour index, price]. */
  h: [number, number][];
}

export class Oracle {
  latest = new Map<string, Quote>();
  private series = new Map<string, Series>();
  private listeners = new Set<TickListener>();
  private timer: NodeJS.Timeout | null = null;
  private lastSave = 0;
  polls = 0;
  failures = 0;
  lastOk = 0;

  constructor(private conn: Connection) {
    try {
      const saved = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8")) as Record<string, Series>;
      for (const [id, s] of Object.entries(saved)) if (COINS.some((c) => c.id === id)) this.series.set(id, s);
      console.log(`[oracle] history loaded for ${this.series.size} coins`);
    } catch {
      /* first run */
    }
  }

  onTick(fn: TickListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start(everyMs = 1000) {
    const loop = async () => {
      await this.poll().catch((e) => {
        this.failures++;
        console.warn("[oracle] poll failed:", (e as Error).message);
      });
      this.timer = setTimeout(loop, everyMs);
    };
    void loop();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.save(true);
  }

  async poll() {
    const keys = COINS.map((c) => feedPda(c.feed));
    const infos: (import("@solana/web3.js").AccountInfo<Buffer> | null)[] = [];
    for (let i = 0; i < keys.length; i += 100) infos.push(...(await this.conn.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed")));
    const now = Date.now();
    COINS.forEach((c, i) => {
      const d = infos[i]?.data;
      if (!d || d.length < 101) return;
      const at = d[40] === 0 ? 74 : 73; // verification level: Partial (2 bytes) or Full (1 byte)
      const raw = d.readBigInt64LE(at);
      const t = Number(d.readBigInt64LE(at + 20)) * 1000;
      if (raw <= 0n) return;
      const price = Number(raw) * 10 ** (EXPONENT.get(c.feed) ?? -8);
      const prev = this.latest.get(c.id);
      const q = { price, raw, t };
      this.latest.set(c.id, q);
      this.record(c.id, price, now);
      if (!prev || prev.raw !== raw) for (const f of this.listeners) f(c.id, q);
    });
    this.polls++;
    this.lastOk = now;
    this.save();
  }

  private record(id: string, price: number, now: number) {
    let s = this.series.get(id);
    if (!s) this.series.set(id, (s = { m: [], h: [] }));
    const minute = Math.floor(now / 60_000);
    const hour = Math.floor(now / 3_600_000);
    const lm = s.m[s.m.length - 1];
    if (lm && lm[0] === minute) lm[1] = price;
    else s.m.push([minute, price]);
    const lh = s.h[s.h.length - 1];
    if (lh && lh[0] === hour) lh[1] = price;
    else s.h.push([hour, price]);
    if (s.m.length > MINUTES_KEPT) s.m.splice(0, s.m.length - MINUTES_KEPT);
    if (s.h.length > HOURS_KEPT) s.h.splice(0, s.h.length - HOURS_KEPT);
  }

  private save(force = false) {
    if (!force && Date.now() - this.lastSave < 5 * 60_000) return;
    this.lastSave = Date.now();
    const tmp = `${HISTORY_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.series)));
    fs.renameSync(tmp, HISTORY_FILE);
  }

  isLive(id: string) {
    const q = this.latest.get(id);
    return !!q && Date.now() - q.t < FRESH_MS;
  }

  /** Usual one-minute move: stdev of recorded one-minute log returns (consecutive minutes only). */
  sigma(c: CoinInfo): { sigma: number; measured: boolean } {
    const m = this.series.get(c.id)?.m ?? [];
    const rets: number[] = [];
    for (let i = Math.max(1, m.length - SIGMA_WINDOW); i < m.length; i++) {
      if (m[i][0] - m[i - 1][0] !== 1) continue;
      const a = m[i - 1][1];
      const b = m[i][1];
      if (a > 0 && b > 0) rets.push(Math.log(b / a));
    }
    if (rets.length < SIGMA_MIN_RETURNS) return { sigma: TIER_SIGMA[c.tier], measured: false };
    const mean = rets.reduce((x, r) => x + r, 0) / rets.length;
    const sd = Math.sqrt(rets.reduce((x, r) => x + (r - mean) ** 2, 0) / rets.length);
    return { sigma: clamp(sd, SIGMA_MIN, SIGMA_MAX), measured: true };
  }

  /** % change against the close `minutes` ago, or null without that much history. */
  change(id: string, minutes: number): number | null {
    const q = this.latest.get(id);
    const s = this.series.get(id);
    if (!q || !s) return null;
    const nowMin = Math.floor(Date.now() / 60_000);
    if (minutes <= MINUTES_KEPT) {
      const want = nowMin - minutes;
      const past = s.m.find((x) => x[0] >= want);
      if (!past || past[0] - want > Math.max(2, minutes / 20)) return null;
      return (q.price / past[1] - 1) * 100;
    }
    const wantH = Math.floor(Date.now() / 3_600_000) - Math.round(minutes / 60);
    const past = s.h.find((x) => x[0] >= wantH);
    if (!past || past[0] - wantH > Math.max(2, minutes / 60 / 20)) return null;
    return (q.price / past[1] - 1) * 100;
  }

  /** Fractional move over the last `minutes` (for Momo and Contra Cleo). */
  momentum(id: string, minutes = 15): number | null {
    const c = this.change(id, minutes);
    return c === null ? null : c / 100;
  }

  spark(id: string): number[] {
    const s = this.series.get(id);
    if (!s) return [];
    const src = s.h.length >= 12 ? s.h : s.m;
    const pts = src.map((x) => x[1]);
    if (pts.length <= 42) return pts;
    return Array.from({ length: 42 }, (_, i) => pts[Math.round((i / 41) * (pts.length - 1))]);
  }

  token(c: CoinInfo): TokenMeta {
    const q = this.latest.get(c.id);
    const tags: TokenTag[] = [];
    if (c.kind === "meme") tags.push("meme");
    if (c.tier <= 2) tags.push("bluechip");
    if (!tags.length) tags.push("eco");
    return {
      id: c.id,
      symbol: c.sym,
      name: c.name,
      image: `/coins/${c.id}.png`,
      price: q?.price ?? 0,
      ch1h: this.change(c.id, 60),
      ch24h: this.change(c.id, 24 * 60),
      ch7d: this.change(c.id, 7 * 24 * 60),
      mcap: TIER_MCAP[c.tier],
      volume: 0,
      rank: COINS.indexOf(c) + 1,
      sigma1m: this.sigma(c).sigma,
      spark: this.spark(c.id),
      tags,
    };
  }

  /** The draftable roster: coins with a live price right now. */
  roster(): TokenMeta[] {
    return COINS.filter((c) => this.isLive(c.id)).map((c) => this.token(c));
  }

  status() {
    const live = COINS.filter((c) => this.isLive(c.id)).length;
    const measured = COINS.filter((c) => this.sigma(c).measured).length;
    return { live, coins: COINS.length, sigmaMeasured: measured, polls: this.polls, failures: this.failures, lastOkAgoMs: this.lastOk ? Date.now() - this.lastOk : null };
  }
}

/** sigma in the program's units (millionths), clamped to its bounds. */
export const sigmaMicro = (sigma: number) => Math.round(clamp(sigma, SIGMA_MIN, SIGMA_MAX) * 1e6);
export const exponentOf = (feed: number) => EXPONENT.get(feed) ?? -8;
