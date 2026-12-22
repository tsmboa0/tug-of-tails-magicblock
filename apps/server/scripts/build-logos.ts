// Bundle a logo per roster coin into apps/web/public/coins/<id>.png (128 px), from CoinMarketCap's
// public image CDN using the cmc_id in MagicBlock's oracle feed list. Run once; logos are committed.
// Also reports feeds whose raw price is too coarse to move the rope smoothly.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { Connection } from "@solana/web3.js";
import { COINS } from "@tug/shared";
import { feedPda } from "../src/arena.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const OUT = path.join(ROOT, "apps/web/public/coins");
const feeds: { pyth_lazer_id: number; cmc_id: number; exponent: number }[] = JSON.parse(fs.readFileSync(path.join(ROOT, "apps/server/data/pyth_lazer_list.json"), "utf8"));
const byFeed = new Map(feeds.map((f) => [f.pyth_lazer_id, f]));
let ok = 0;
for (const coin of COINS) {
  const f = byFeed.get(coin.feed);
  if (!f) { console.log("no feed entry for", coin.id); continue; }
  const file = path.join(OUT, `${coin.id}.png`);
  if (fs.existsSync(file) && !process.argv.includes("--force")) { ok++; continue; }
  const r = await fetch(`https://s2.coinmarketcap.com/static/img/coins/128x128/${f.cmc_id}.png`, { headers: { "user-agent": "tug-of-tails-logo-build" } });
  if (!r.ok) { console.log(`${coin.id}: ${r.status}`); continue; }
  const png = await sharp(Buffer.from(await r.arrayBuffer())).resize(128, 128, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }).toBuffer();
  fs.writeFileSync(file, png);
  ok++;
}
console.log(`logos: ${ok}/${COINS.length}`);
// granularity: one raw unit as a fraction of the price
const er = new Connection("https://devnet-us.magicblock.app", "confirmed");
const infos = [];
for (let i = 0; i < COINS.length; i += 100) infos.push(...(await er.getMultipleAccountsInfo(COINS.slice(i, i + 100).map((c) => feedPda(c.feed)))));
const coarse = COINS.map((c, i) => ({ c, raw: infos[i] ? Number(infos[i]!.data.readBigInt64LE(73)) : 0 })).filter((x) => !(x.raw >= 20_000));
console.log("coarse or dead feeds (raw price < 20000 units):", coarse.map((x) => `${x.c.id}=${x.raw}`).join(" ") || "none");
