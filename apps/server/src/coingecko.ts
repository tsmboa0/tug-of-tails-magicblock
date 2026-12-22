// CoinGecko API: REST roster + WebSocket live prices (with a REST backup poll).
import { sigmaFromSpark, type TokenMeta, type TokenTag } from "@tug/shared";

const API = "https://pro-api.coingecko.com/api/v3";
const STREAM = "wss://stream.coingecko.com/v1";
export const KEY = process.env.COINGECKO_API_KEY ?? "";
if (!KEY) console.warn("[cg] COINGECKO_API_KEY is not set");

export async function cg<T>(path: string, params: Record<string, string | number | boolean> = {}): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const url = `${API}${path}${qs.size ? `?${qs}` : ""}`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { "x-cg-pro-api-key": KEY, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (r.status === 429) {
        await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
        continue;
      }
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return (await r.json()) as T;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
    }
  }
  throw lastErr;
}

interface MarketRow {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number;
  market_cap_rank: number | null;
  total_volume: number;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  sparkline_in_7d?: { price: number[] };
}

const STABLE = /usd|eur|dollar|euro|stable|gold-backed|tether|paxg|xaut/i;
const WRAPPED = /wrapped|bridged|wormhole|staked|msol|bsol|jupsol|jitosol|binance-peg|portal/i;
const ALWAYS = ["solana", "coinbase-wrapped-btc"];
const BLUECHIP = new Set(["solana", "coinbase-wrapped-btc", "jupiter-exchange-solana", "jito-governance-token", "pyth-network", "render-token", "raydium", "helium", "chainlink", "ethena", "wormhole", "orca"]);
/** The stream allows 100 coins per API key across all connections, so a local copy must leave room for production. */
const MAX_ROSTER = Number(process.env.ROSTER_MAX ?? 56);

export interface Roster {
  tokens: TokenMeta[];
  byId: Map<string, TokenMeta>;
  images: Map<string, string>;
  updatedAt: number;
}

let roster: Roster = { tokens: [], byId: new Map(), images: new Map(), updatedAt: 0 };
let inflight: Promise<Roster> | null = null;

function downsample(a: number[], n: number) {
  if (a.length <= n) return a;
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(a[Math.round((i / (n - 1)) * (a.length - 1))]);
  return out;
}

export async function loadRoster(force = false): Promise<Roster> {
  if (!force && roster.tokens.length && Date.now() - roster.updatedAt < 10 * 60_000) return roster;
  if (inflight) return inflight;
  inflight = (async () => {
    const params = { vs_currency: "usd", order: "volume_desc", per_page: 100, page: 1, sparkline: true, price_change_percentage: "1h,24h,7d" };
    const [eco, meme] = await Promise.all([
      cg<MarketRow[]>("/coins/markets", { ...params, category: "solana-ecosystem" }),
      cg<MarketRow[]>("/coins/markets", { ...params, category: "solana-meme-coins" }),
    ]);
    const memeIds = new Set(meme.map((m) => m.id));
    const seen = new Set<string>();
    const rows: MarketRow[] = [];
    for (const c of [...eco, ...meme]) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      const sp = c.sparkline_in_7d?.price ?? [];
      const text = `${c.id} ${c.symbol} ${c.name}`;
      const always = ALWAYS.includes(c.id);
      if (!always) {
        if (STABLE.test(text) || WRAPPED.test(`${c.id} ${c.name}`)) continue;
        if (!(c.total_volume > 400_000) || !(c.current_price > 0) || sp.length < 100) continue;
        if (!c.market_cap_rank || c.market_cap_rank > 2500) continue;
      }
      rows.push(c);
    }
    rows.sort((a, b) => (ALWAYS.includes(b.id) ? 1e15 : b.total_volume) - (ALWAYS.includes(a.id) ? 1e15 : a.total_volume));
    const picked = rows.slice(0, MAX_ROSTER);
    const images = new Map<string, string>();
    const tokens: TokenMeta[] = picked.map((c) => {
      const sp = c.sparkline_in_7d?.price ?? [];
      const tags: TokenTag[] = [];
      if (memeIds.has(c.id)) tags.push("meme");
      if (BLUECHIP.has(c.id) || c.market_cap > 1e9) tags.push("bluechip");
      if (!tags.length) tags.push("eco");
      images.set(c.id, c.image.replace("/large/", "/small/"));
      return {
        id: c.id,
        symbol: c.symbol.toUpperCase(),
        name: c.name,
        image: `/api/img/${encodeURIComponent(c.id)}`,
        price: c.current_price,
        ch1h: c.price_change_percentage_1h_in_currency ?? null,
        ch24h: c.price_change_percentage_24h_in_currency ?? null,
        ch7d: c.price_change_percentage_7d_in_currency ?? null,
        mcap: c.market_cap,
        volume: c.total_volume,
        rank: c.market_cap_rank,
        sigma1m: sigmaFromSpark(sp),
        spark: downsample(sp, 42),
        tags,
      };
    });
    roster = { tokens, byId: new Map(tokens.map((t) => [t.id, t])), images, updatedAt: Date.now() };
    console.log(`[cg] roster ${tokens.length} tokens`);
    return roster;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function getRoster() {
  return roster;
}

// ------------------------------------------------------------------ images
const imgCache = new Map<string, { body: ArrayBuffer; type: string; at: number }>();
export async function coinImage(id: string, knownSrc?: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const hit = imgCache.get(id);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit;
  const src = roster.images.get(id) ?? knownSrc;
  if (!src) return null;
  const r = await fetch(src, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) return null;
  const v = { body: await r.arrayBuffer(), type: r.headers.get("content-type") ?? "image/png", at: Date.now() };
  imgCache.set(id, v);
  return v;
}

// ------------------------------------------------------------------ live feed
export interface Tick {
  id: string;
  price: number;
  t: number; // local ms
  src: "ws" | "rest";
}

type TickListener = (t: Tick) => void;

export class PriceFeed {
  latest = new Map<string, Tick>();
  history = new Map<string, { t: number; p: number }[]>();
  private ids: string[] = [];
  private ws: WebSocket | null = null;
  private listeners = new Set<TickListener>();
  private backoff = 1000;
  connected = false;
  lastWsTick = 0;
  private pollTimer: NodeJS.Timeout | null = null;

  setIds(ids: string[]) {
    this.ids = ids.slice(0, 95);
    this.sendTokens();
  }

  onTick(fn: TickListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  start() {
    this.connect();
    this.pollTimer = setInterval(() => void this.poll(), 15_000);
    void this.poll();
  }

  private ident = JSON.stringify({ channel: "CGSimplePrice" });

  private subTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private lastTokensSent = 0;

  private connect() {
    const ws = new WebSocket(`${STREAM}?x_cg_pro_api_key=${KEY}`);
    this.ws = ws;
    this.connected = false;
    const subscribe = () => {
      if (ws.readyState === WebSocket.OPEN && !this.connected) ws.send(JSON.stringify({ command: "subscribe", identifier: this.ident }));
    };
    ws.onopen = () => {
      subscribe();
      // keep asking until the server confirms
      if (this.subTimer) clearInterval(this.subTimer);
      this.subTimer = setInterval(subscribe, 4000);
    };
    ws.onmessage = (ev) => {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (m.type === "ping") return;
      if (m.type === "welcome") {
        subscribe();
        return;
      }
      if (m.type === "confirm_subscription") {
        this.connected = true;
        this.backoff = 1000;
        if (this.subTimer) clearInterval(this.subTimer);
        this.sendTokens();
        return;
      }
      const d = (m.message ?? m) as Record<string, unknown>;
      if (d && d.c === "C1" && typeof d.i === "string" && typeof d.p === "number") {
        this.lastWsTick = Date.now();
        this.push({ id: d.i, price: d.p, t: Date.now(), src: "ws" });
      } else if (typeof m.code === "number" && (m.code as number) >= 4000) {
        console.warn("[cg] stream error:", m.code, m.message);
      }
    };
    ws.onclose = () => {
      this.connected = false;
      if (this.subTimer) clearInterval(this.subTimer);
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 30_000);
    };
    ws.onerror = () => {};
    // stall watchdog: no ticks for a while → resend tokens, then reconnect
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = setInterval(() => {
      if (this.ws !== ws) return;
      const since = Date.now() - Math.max(this.lastWsTick, this.lastTokensSent);
      if (this.connected && since > 20_000 && Date.now() - this.lastTokensSent > 20_000) this.sendTokens();
      if (Date.now() - this.lastWsTick > 60_000 && Date.now() - this.lastTokensSent < 45_000 && this.lastTokensSent > 0) {
        console.warn("[cg] stream stalled, reconnecting");
        this.lastWsTick = Date.now();
        ws.close();
      }
    }, 10_000);
  }

  private sendTokens() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.connected || !this.ids.length) return;
    this.ws.send(JSON.stringify({ command: "message", identifier: this.ident, data: JSON.stringify({ coin_id: this.ids, action: "set_tokens" }) }));
    this.lastTokensSent = Date.now();
  }

  lastWsAt = new Map<string, number>();

  private push(t: Tick) {
    if (t.src === "ws") this.lastWsAt.set(t.id, t.t);
    // never let a cached REST price override a fresh stream price (they can disagree slightly)
    else if (Date.now() - (this.lastWsAt.get(t.id) ?? 0) < 30_000) return;
    const prev = this.latest.get(t.id);
    this.latest.set(t.id, t);
    let h = this.history.get(t.id);
    if (!h) this.history.set(t.id, (h = []));
    h.push({ t: t.t, p: t.price });
    while (h.length && h[0].t < t.t - 20 * 60_000) h.shift();
    if (prev && prev.price === t.price && t.src === "rest") return;
    for (const f of this.listeners) f(t);
  }

  /** Backup poll: covers coins the stream hasn't ticked in 20 s. */
  async poll(ids?: string[]) {
    const want = (ids ?? this.ids).filter((id) => {
      if (ids) return true;
      const l = this.latest.get(id);
      return !l || Date.now() - l.t > 20_000;
    });
    if (!want.length) return;
    try {
      for (let i = 0; i < want.length; i += 50) {
        const chunk = want.slice(i, i + 50);
        const r = await cg<Record<string, { usd: number }>>("/simple/price", { ids: chunk.join(","), vs_currencies: "usd", precision: "full" });
        for (const [id, v] of Object.entries(r)) if (v?.usd > 0) this.push({ id, price: v.usd, t: Date.now(), src: "rest" });
      }
    } catch (e) {
      console.warn("[cg] poll failed", (e as Error).message);
    }
  }

  /** % move over the last `minutes` from live history (for "Movers" and Momo). */
  momentum(id: string, minutes = 15): number | null {
    const h = this.history.get(id);
    if (!h || h.length < 2) return null;
    const cut = Date.now() - minutes * 60_000;
    const first = h.find((x) => x.t >= cut) ?? h[0];
    const last = h[h.length - 1];
    if (last.t - first.t < 60_000) return null;
    return last.p / first.p - 1;
  }

  status() {
    return { connected: this.connected, lastWsTickAgoMs: this.lastWsTick ? Date.now() - this.lastWsTick : null, coins: this.latest.size };
  }
}
