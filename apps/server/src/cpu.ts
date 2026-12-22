// CPU personas. Each one proposes a shortlist and MagicBlock VRF drafts the five on-chain.
// The personas keep the original game's taste: they rank coins their way and offer their top eight
// (VRF picks five of them, the same "draft from the top 8" the server used to do with Math.random).
// Rando Rex has no taste at all: his shortlist is the whole live roster.
import { PERSONAS, TEAM_SIZE, type TokenMeta } from "@tug/shared";
import type { Oracle } from "./oracle";

export function randomPersona() {
  return PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
}

const SHORTLIST = 8;
/** The program accepts up to 128 entries. */
const POOL_MAX = 128;

export function cpuShortlist(personaId: string, roster: TokenMeta[], exclude: Set<string>, oracle: Oracle): TokenMeta[] {
  const pool = roster.filter((t) => !exclude.has(t.id));
  const mom = (t: TokenMeta) => oracle.momentum(t.id, 15) ?? (t.ch1h ?? 0) / 100;
  let ranked: TokenMeta[];
  switch (personaId) {
    case "degen-dex":
      ranked = pool.filter((t) => t.tags.includes("meme")).sort((a, b) => b.sigma1m - a.sigma1m);
      break;
    case "steady-stella":
      ranked = pool.filter((t) => t.tags.includes("bluechip")).sort((a, b) => b.mcap - a.mcap || (a.rank ?? 0) - (b.rank ?? 0));
      break;
    case "momo":
      ranked = pool.slice().sort((a, b) => mom(b) - mom(a));
      break;
    case "contra-cleo":
      ranked = pool.slice().sort((a, b) => mom(a) - mom(b));
      break;
    default:
      return pool.slice(0, POOL_MAX);
  }
  const out = ranked.slice(0, SHORTLIST);
  // top up from the rest if the persona's taste is too narrow right now
  for (const t of pool) {
    if (out.length >= Math.max(SHORTLIST, TEAM_SIZE)) break;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}
