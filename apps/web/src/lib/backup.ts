// Ten familiar tokens for the homepage when the live roster hasn't loaded. No prices are shown for these.
import type { TokenMeta } from "@tug/shared";

const CDN = "https://coin-images.coingecko.com/coins/images";
const t = (id: string, symbol: string, name: string, logo: string, mcap: number): TokenMeta => ({
  id, symbol, name, mcap, image: `${CDN}/${logo}`, price: 0, ch1h: null, ch24h: null, ch7d: null, volume: 0, rank: null, sigma1m: 0.001, spark: [], tags: [],
});

export const BACKUP_LINEUP: TokenMeta[] = [
  t("solana", "SOL", "Solana", "4128/small/solana.png", 3.2e10),
  t("bonk", "BONK", "Bonk", "28600/small/bonk.jpg", 1.5e8),
  t("jupiter-exchange-solana", "JUP", "Jupiter", "34188/small/jup.png", 6e8),
  t("dogwifcoin", "WIF", "dogwifhat", "33566/small/dogwifhat.jpg", 1e8),
  t("render-token", "RENDER", "Render", "11636/small/rndr.png", 5.3e8),
  t("pudgy-penguins", "PENGU", "Pudgy Penguins", "52622/small/PUDGY_PENGUINS_PENGU_PFP.png", 1.8e8),
  t("official-trump", "TRUMP", "Official Trump", "53746/small/trump.png", 2.3e8),
  t("popcat", "POPCAT", "Popcat", "33760/small/image.jpg", 2.2e7),
  t("pump-fun", "PUMP", "Pump.fun", "67164/small/pump.jpg", 7.7e8),
  t("fartcoin", "FARTCOIN", "Fartcoin", "50891/small/fart.jpg", 5.3e7),
];
