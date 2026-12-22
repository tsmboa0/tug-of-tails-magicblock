// Adds new coins to the commentary's pronunciation sheet (apps/web/src/commentary/names.json).
// Covers every coin in the live roster and in the saved matches. Hand-checked entries are never changed;
// a new coin gets its kind from CoinGecko's categories and its name as the spoken form, marked "check".
// Run: node --env-file=.env commentary/build-coins.mjs   (needs COINGECKO_API_KEY, which is never printed)
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SHEET = path.join(ROOT, "apps/web/src/commentary/names.json");
const KEY = process.env.COINGECKO_API_KEY;
if (!KEY) throw new Error("COINGECKO_API_KEY missing (run with --env-file=.env)");

const cg = async (p) => {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://pro-api.coingecko.com/api/v3${p}`, { headers: { "x-cg-pro-api-key": KEY, accept: "application/json" } });
    if (r.ok) return r.json();
    if (r.status === 429) {
      await new Promise((s) => setTimeout(s, 2000 * (i + 1)));
      continue;
    }
    throw new Error(`${r.status} ${p}`);
  }
  throw new Error(`gave up on ${p}`);
};

/** CoinGecko category names → one coarse kind the commentators can talk about. Order matters. */
export function kindOf(cats) {
  const has = (re) => cats.some((c) => re.test(c));
  if (has(/tokenized (stock|asset)|xstock|\betf\b/i)) return "stock";
  if (cats.includes("Stablecoins") || has(/^(usd|eur|fiat).*stablecoin/i)) return "stable";
  if (has(/\bmeme\b/i)) return "meme";
  if (has(/artificial intelligence|ai agent/i)) return "ai";
  if (has(/gaming|metaverse|fan token|sports/i)) return "gaming";
  if (has(/decentralized finance|decentralized exchange|lending|liquid staking|yield|perpetual|launchpad/i)) return "defi";
  if (has(/layer 1|layer 2|oracle|infrastructure|interoperability|depin|wrapped|tokenized btc/i)) return "infra";
  return "other";
}

const sheet = JSON.parse(fs.readFileSync(SHEET, "utf8"));
const roster = JSON.parse(fs.readFileSync(path.join(ROOT, "commentary/data/roster.json"), "utf8")).tokens;
const seen = new Map(roster.map((t) => [t.id, t]));
const dir = path.join(ROOT, "commentary/data/matches");
if (fs.existsSync(dir))
  for (const f of fs.readdirSync(dir)) {
    const v = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).view;
    for (const [id, t] of Object.entries(v.tokens)) if (!seen.has(id)) seen.set(id, t);
  }

let added = 0;
for (const [id, t] of seen) {
  if (sheet.coins[id]) continue;
  const d = await cg(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`);
  const kind = kindOf((d.categories ?? []).filter(Boolean));
  const say = /^[A-Z]{3,8}$/.test(t.symbol) && /[AEIOUY]/.test(t.symbol) ? t.symbol[0] + t.symbol.slice(1).toLowerCase() : t.name;
  sheet.coins[id] = { sym: t.symbol, say, kind, check: true };
  console.log(`added ${t.symbol} (${id}) as "${say}", ${kind} — please check the spoken name`);
  added++;
}
fs.writeFileSync(SHEET, JSON.stringify(sheet, null, 1) + "\n");
console.log(`${added} new coin(s); ${Object.keys(sheet.coins).length} in the sheet`);
