// CPU opponents: each persona drafts five tokens with its own strategy.
import { PERSONAS, TEAM_SIZE, type TokenMeta } from "@tug/shared";
import type { PriceFeed } from "./coingecko";

export function randomPersona(exclude?: string) {
  const pool = PERSONAS.filter((p) => p.id !== exclude);
  return pool[Math.floor(Math.random() * pool.length)];
}

function shuffle<T>(a: T[]) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export function pickCpuTeam(personaId: string, roster: TokenMeta[], exclude: Set<string>, feed: PriceFeed): string[] {
  const pool = roster.filter((t) => !exclude.has(t.id));
  const mom = (t: TokenMeta) => feed.momentum(t.id, 15) ?? (t.ch1h ?? 0) / 100;
  let ranked: TokenMeta[];
  switch (personaId) {
    case "degen-dex":
      ranked = pool.filter((t) => t.tags.includes("meme")).sort((a, b) => b.sigma1m - a.sigma1m);
      break;
    case "steady-stella":
      ranked = pool.filter((t) => t.tags.includes("bluechip")).sort((a, b) => b.mcap - a.mcap);
      break;
    case "momo":
      ranked = pool.slice().sort((a, b) => mom(b) - mom(a));
      break;
    case "contra-cleo":
      ranked = pool.slice().sort((a, b) => mom(a) - mom(b));
      break;
    default:
      ranked = shuffle(pool);
  }
  // a little variety: draft from the top 8 of the persona's list
  const top = shuffle(ranked.slice(0, 8)).slice(0, TEAM_SIZE);
  const out = top.map((t) => t.id);
  for (const t of shuffle(pool)) {
    if (out.length >= TEAM_SIZE) break;
    if (!out.includes(t.id)) out.push(t.id);
  }
  return out.slice(0, TEAM_SIZE);
}
