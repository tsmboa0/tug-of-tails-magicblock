// Records live CoinGecko WebSocket price ticks for the Solana roster.
// Usage: node --env-file=.env scripts/record-ticks.mjs <minutes> [outfile]
import fs from "node:fs";

const key = process.env.COINGECKO_API_KEY;
if (!key) throw new Error("COINGECKO_API_KEY missing");
const minutes = Number(process.argv[2] ?? 20);
const outFile = process.argv[3] ?? "data/ticks.jsonl";
const API = "https://pro-api.coingecko.com/api/v3";

const STABLE = /usd|eur|dollar|euro|stable|gold-backed/i;
const WRAPPED = /wrapped|bridged|wormhole|staked|jito-staked|msol|bsol|jupsol|lst/i;
const ALWAYS = new Set(["solana", "coinbase-wrapped-btc"]);

async function markets(category) {
  const url = `${API}/coins/markets?vs_currency=usd&category=${category}&order=volume_desc&per_page=100&page=1&sparkline=true&price_change_percentage=1h,24h,7d`;
  const r = await fetch(url, { headers: { "x-cg-pro-api-key": key } });
  if (!r.ok) throw new Error(`${category}: HTTP ${r.status}`);
  return r.json();
}

const lists = await Promise.all(["solana-ecosystem", "solana-meme-coins"].map(markets));
fs.writeFileSync("data/roster-snapshot.json", JSON.stringify(lists.flat()));
const ids = [];
const seen = new Set();
for (const c of lists.flat()) {
  if (seen.has(c.id)) continue;
  seen.add(c.id);
  const sp = c.sparkline_in_7d?.price ?? [];
  const rets = sp.slice(1).map((p, i) => Math.log(p / sp[i])).filter(Number.isFinite);
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sig = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length || 1));
  const keep = ALWAYS.has(c.id) || (!STABLE.test(`${c.id} ${c.symbol} ${c.name}`) && !WRAPPED.test(`${c.id} ${c.name}`) && sig > 0.0015 && c.total_volume > 3e5);
  if (keep) ids.push(c.id);
}
ids.splice(90);
console.log(`roster ${ids.length} coins`);

const out = fs.createWriteStream(outFile, { flags: "a" });
let n = 0;
const ident = JSON.stringify({ channel: "CGSimplePrice" });
function connect() {
  const ws = new WebSocket(`wss://stream.coingecko.com/v1?x_cg_pro_api_key=${key}`);
  ws.onopen = () => ws.send(JSON.stringify({ command: "subscribe", identifier: ident }));
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === "confirm_subscription") {
      ws.send(JSON.stringify({ command: "message", identifier: ident, data: JSON.stringify({ coin_id: ids, action: "set_tokens" }) }));
      return;
    }
    if (m.type) return;
    const d = m.message ?? m;
    if (d.c === "C1" && d.i && d.p) {
      out.write(JSON.stringify({ t: Date.now(), id: d.i, p: d.p, ts: d.t }) + "\n");
      n++;
    } else if (d && !d.c && !String(d.message ?? d).startsWith("Subscribed")) {
      console.log("msg", JSON.stringify(d).slice(0, 160));
    }
  };
  ws.onclose = () => { console.log("closed; reconnecting"); setTimeout(connect, 2000); };
  ws.onerror = () => {};
}
connect();
setInterval(() => console.log(new Date().toISOString(), "ticks", n), 60_000);
setTimeout(() => { console.log("done", n); process.exit(0); }, minutes * 60_000);
