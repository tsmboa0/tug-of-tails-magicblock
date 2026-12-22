// Coin logos bundled with the web app (apps/web/public/coins/<id>.png), read from disk for the
// server-rendered X cards. No image proxy, no CoinGecko.
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../web/public/coins");
const cache = new Map<string, { body: ArrayBuffer; type: string } | null>();

export async function coinImage(id: string, _known?: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  if (!/^[a-z0-9]{1,16}$/.test(id)) return null;
  if (cache.has(id)) return cache.get(id)!;
  try {
    const b = fs.readFileSync(path.join(DIR, `${id}.png`));
    const v = { body: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, type: "image/png" };
    cache.set(id, v);
    return v;
  } catch {
    cache.set(id, null);
    return null;
  }
}

export const logoPath = (id: string) => `/coins/${id}.png`;
