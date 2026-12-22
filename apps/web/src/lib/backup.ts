// Ten familiar coins for the homepage when the live roster hasn't loaded. No prices are shown for these.
import { TIER_MCAP, COIN_BY_ID, type TokenMeta } from "@tug/shared";

const t = (id: string): TokenMeta => {
  const c = COIN_BY_ID.get(id)!;
  return { id, symbol: c.sym, name: c.name, mcap: TIER_MCAP[c.tier], image: `/coins/${id}.png`, price: 0, ch1h: null, ch24h: null, ch7d: null, volume: 0, rank: null, sigma1m: 0.001, spark: [], tags: [] };
};

export const BACKUP_LINEUP: TokenMeta[] = ["sol", "bonk", "jup", "wif", "render", "pengu", "trump", "popcat", "btc", "fartcoin"].map(t);
