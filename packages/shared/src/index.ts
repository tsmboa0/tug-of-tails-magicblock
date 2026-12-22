// Shared rules, types and scoring math for Tug of Tails.
// The server is authoritative; the client uses the same functions for display.

export const MATCH_SECONDS = 60;
export const COUNTDOWN_SECONDS = 3;
export const TEAM_SIZE = 5;
/** How long the winners celebrate, while Rick and Val wrap up, before the results card opens. */
export const CELEBRATE_MS = 6500;
/** Per-gecko pull is capped at ±Z_CLAMP, under half of D_KO, so no single gecko can force a knockout. */
export const Z_CLAMP = 2.5;
/** |D| at which the losing side is pulled into the mud (KO). Calibrated from recorded ticks. */
export const D_KO = 5.5;
/** No knockouts before this point, so every match gets time to swing. */
export const KO_GRACE_SECONDS = 15;
/** |D| below this at full time is a draw. */
export const DRAW_EPS = 0.05;
/** Bounds for a token's usual one-minute move ("wiggle"), as a fraction. The floor stops tokens that
 *  barely trade (tokenized stocks after hours) from turning one small tick into a huge pull. */
export const SIGMA_MIN = 0.0007;
export const SIGMA_MAX = 0.008;
export const FORMULA_VERSION = 2;

export type Side = "A" | "B";
/** `drafting`: a CPU match waiting for MagicBlock VRF to pick the rival's team (or a PvP match whose
 *  rival just locked in), before the VS screen. */
export type Phase = "lobby" | "drafting" | "countdown" | "live" | "done" | "void";
export type Mode = "cpu" | "pvp";

/** What a team pulls with. Every member of a team is the same animal; the player picks it before the draft. */
export type Animal = "gecko" | "dog" | "cat" | "frog";
export const ANIMALS: { id: Animal; one: string; many: string; emoji: string }[] = [
  { id: "gecko", one: "gecko", many: "geckos", emoji: "🦎" },
  { id: "dog", one: "dog", many: "dogs", emoji: "🐕" },
  { id: "cat", one: "cat", many: "cats", emoji: "🐈" },
  { id: "frog", one: "frog", many: "frogs", emoji: "🐸" },
];
/** A team's animal. Matches from before animals existed (and anything unknown) are geckos. */
export const animalOf = (t?: { animal?: unknown } | null): Animal => (ANIMALS.some((a) => a.id === t?.animal) ? (t!.animal as Animal) : "gecko");
export const animalInfo = (a: Animal) => ANIMALS.find((x) => x.id === a) ?? ANIMALS[0];

// ───────────── team names
/** Every player starts as "Team N", a number nobody else has; the first TEAM_NUMBERS are voiced ahead of time. */
export const TEAM_NUMBERS = 200;
export const TEAM_NAME_MAX = 24;
/** The number in a default "Team N" name, or null. */
export function teamNumber(name: string | null | undefined): number | null {
  const m = /^team (\d{1,6})$/i.exec((name ?? "").trim());
  return m ? Number(m[1]) : null;
}
/** Tidies what a player typed: no control characters, single spaces, at most TEAM_NAME_MAX characters. */
export function cleanTeamName(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TEAM_NAME_MAX)
    .trim();
}
// Rick says a team's name out loud and it's printed on the share card, so some names are refused. Roots are matched
// inside words once look-alike characters are undone ("sh1t", "f.u.c.k"); the rest only as whole words, so "Essex",
// "Analytics", "Spicy Wings" and "Crisis Crew" are fine. Identity words are never refused; slurs are.
const ROOTS = ["fuck", "fvck", "phuck", "shit", "cunt", "nigg", "faggot", "retard", "whore", "slut", "bitch", "pussy", "cocksuck", "motherf", "wank", "bollock", "twat", "porn", "hentai", "nazi", "hitler", "kkk", "kike", "pedoph", "molest", "terroris", "genocid", "holocaust", "suicid", "killyourself", "jihad"];
const WORDS = ["ass", "arse", "cum", "dick", "cock", "fag", "rape", "rapist", "sex", "tits", "anal", "nig", "coon", "wop", "jap", "paki", "spic", "chink", "gook", "dyke", "tranny", "isis", "pedo", "kill", "kys", "fck", "fuk"];
/** Real words that contain a root: removed before the roots are looked for. */
const INNOCENT = ["scunthorpe", "penistone", "cockburn", "dickens", "shitake", "shiitake", "snigger", "van dyke"];
const LOOK = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i", "+": "t" } as Record<string, string>;
/** Why a team name can't be used, or null when it's fine. */
export function teamNameProblem(raw: string): string | null {
  const name = cleanTeamName(raw);
  if (name.length < 2) return "Use at least 2 characters.";
  if (!/^[\p{L}\p{N} '&.\-!?]+$/u.test(name)) return "Letters, numbers, spaces and ' & . - ! ? only.";
  if (!/\p{L}/u.test(name)) return "Use at least one letter.";
  if (/(https?:|www\.|\.com\b|\.xyz\b|@)/i.test(name)) return "No links or handles.";
  const plain = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const undone = [...plain].map((ch) => LOOK[ch] ?? ch).join("");
  const spared = INNOCENT.reduce((t, w) => t.split(w).join(" "), undone);
  const squashed = spared.replace(/[^a-z]/g, "");
  if (ROOTS.some((r) => squashed.includes(r))) return "Let's keep it friendly. Try another name.";
  const words = spared.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => WORDS.includes(w))) return "Let's keep it friendly. Try another name.";
  return null;
}
/** Short stable id for a clip: FNV-1a over what makes it unique. Shared so the game, the tools and the server agree. */
export function clipId(kind: string, parts: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    h ^= parts.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${kind}${(h >>> 0).toString(36)}`;
}
/** Rick's two reads of a team's name: a shout ("Team 12!") and an announcer's build-up ("Team 12…"). */
export type TeamTone = "call" | "intro";
export const TEAM_TONES: TeamTone[] = ["call", "intro"];
/** Where a team name's voice stands: voiced (ready, or shipped with the game: static), being voiced, refused,
 *  not voiced and can't be right now (off), or never asked for (none). */
export type VoiceStatus = "ready" | "pending" | "static" | "blocked" | "off" | "none";
/** Rick saying a team's name, as a clip id: the same for "Team 12" and "team  12". */
export const teamClip = (tone: TeamTone, name: string) => clipId("t", `rick|${tone}|${cleanTeamName(name).toLowerCase()}`);

export interface TokenMeta {
  id: string;
  symbol: string;
  name: string;
  /** Same-origin proxied image URL. */
  image: string;
  price: number;
  ch1h: number | null;
  ch24h: number | null;
  ch7d: number | null;
  mcap: number;
  volume: number;
  rank: number | null;
  /** Usual one-minute move as a fraction (e.g. 0.0009 = 0.09%). */
  sigma1m: number;
  /** Downsampled 7-day sparkline. */
  spark: number[];
  tags: TokenTag[];
}
export type TokenTag = "meme" | "bluechip" | "eco";

export interface Persona {
  id: string;
  name: string;
  blurb: string;
  taunt: string;
  /** Gecko skin hue for the persona avatar. */
  hue: number;
}

export const PERSONAS: Persona[] = [
  { id: "degen-dex", name: "Degen Dex", blurb: "Only picks the wildest memecoins.", taunt: "Stop-loss? Never heard of her.", hue: 300 },
  { id: "steady-stella", name: "Steady Stella", blurb: "Blue chips. Every single time.", taunt: "Slow and steady drags you in the mud.", hue: 210 },
  { id: "momo", name: "Momo", blurb: "Chases whatever moved in the last 15 minutes.", taunt: "The trend is my friend.", hue: 40 },
  { id: "contra-cleo", name: "Contra Cleo", blurb: "Buys the biggest dips, hoping for a bounce.", taunt: "Buy the dip, pull the rope.", hue: 160 },
  { id: "rando-rex", name: "Rando Rex", blurb: "Picks with his tail. Literally.", taunt: "I picked these with my tail.", hue: 10 },
];

export interface TeamState {
  side: Side;
  name: string;
  tokens: string[];
  /** Absent on matches from before animals: geckos. Read it with `animalOf`. */
  animal?: Animal;
  wallet?: string | null;
  persona?: string | null;
}

export interface PerTokenResult {
  id: string;
  side: Side;
  start: number;
  end: number;
  move: number; // fraction
  sigma1m: number;
  z: number;
}

export interface MatchResult {
  winner: Side | "draw";
  reason: "time" | "ko" | "void";
  D: number;
  pulls: [number, number];
  at: number;
  durationMs: number;
  perToken: PerTokenResult[];
  resultHash: string;
  mvp: string | null;
}

export interface EscrowInfo {
  matchPda: string;
  stakeLamports: number;
  createTx?: string | null;
  joinTx?: string | null;
  settleTx?: string | null;
  state: "none" | "open" | "joined" | "settled" | "refunded" | "cancelled";
}

export interface MatchView {
  id: string;
  mode: Mode;
  phase: Phase;
  teams: { A: TeamState; B: TeamState | null };
  tokens: Record<string, TokenMeta>;
  createdAt: number;
  startAt: number | null;
  endAt: number | null;
  baseline: Record<string, number>;
  prices: Record<string, number>;
  z: Record<string, number>;
  pulls: [number, number];
  D: number;
  rope: number;
  result: MatchResult | null;
  escrow: EscrowInfo | null;
  /** True until both teams have locked in: the server withholds every pick. */
  picksHidden?: boolean;
  /** Where the match lives on-chain (MagicBlock edition). */
  chain?: ChainInfo;
  serverNow: number;
}

/** The match account on Solana and the Ephemeral Rollup it's delegated to. */
export interface ChainInfo {
  /** Match account (PDA of the tug-arena program). */
  match: string;
  program: string;
  rollup: string;
  /** Rollup endpoints: the browser reads the match straight off the rollup. */
  rpc: string;
  ws: string;
  validator: string;
  /** Signatures: create/join/reveal/finalize on Solana devnet; vrf/kickoff/settle on the rollup. */
  txs: Partial<Record<"create" | "join" | "reveal" | "vrf" | "kickoff" | "settle" | "finalize", string>>;
  crank?: string;
  /** VRF output (hex) the CPU's draft came from, and the shortlist it drew from. */
  randomness?: string;
  pool?: string[];
  /** Coin id and price exponent per on-chain slot (0–4 team A, 5–9 team B), once both teams are set. */
  slots?: string[];
  expo?: number[];
  /** Crank ticks so far. */
  ticks?: number;
  /** Final state committed back to Solana / stakes paid and account closed. */
  committed?: boolean;
  finalized?: boolean;
}

// ---- server → client socket messages
export type ServerMsg =
  | { type: "hello"; now: number }
  | { type: "state"; match: MatchView }
  | { type: "tick"; matchId: string; t: number; id: string; price: number; z: Record<string, number>; pulls: [number, number]; D: number; rope: number }
  | { type: "event"; matchId: string; kind: "countdown" | "start" | "ko" | "end" | "joined" | "settled" | "void"; at: number; data?: unknown }
  | { type: "result"; matchId: string; result: MatchResult; escrow: EscrowInfo | null }
  | { type: "error"; message: string };

export type ClientMsg = { type: "sub"; matchId: string } | { type: "ping"; t: number };

// ---- scoring math

/** Usual one-minute move from hourly sparkline prices (stdev of hourly log returns / √60), clamped. */
export function sigmaFromSpark(prices: number[]): number {
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const a = prices[i - 1];
    const b = prices[i];
    if (a > 0 && b > 0) rets.push(Math.log(b / a));
  }
  if (rets.length < 12) return 0.001;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length);
  return clamp(sd / Math.sqrt(60), SIGMA_MIN, SIGMA_MAX);
}

export function zOf(price: number, base: number, sigma1m: number): number {
  if (!(price > 0) || !(base > 0) || !(sigma1m > 0)) return 0;
  return clamp((price / base - 1) / sigma1m, -Z_CLAMP, Z_CLAMP);
}

export function teamPull(ids: string[], z: Record<string, number>): number {
  return ids.reduce((s, id) => s + (z[id] ?? 0), 0);
}

export function ropeOf(D: number): number {
  return clamp(D / D_KO, -1, 1);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Stable JSON (sorted keys) for hashing match logs. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

export function fmtPct(frac: number, digits = 2): string {
  const v = frac * 100;
  const s = Math.abs(v) < 10 ** -digits / 2 ? 0 : v;
  return `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(digits)}%`;
}

export function fmtPrice(p: number): string {
  if (!Number.isFinite(p)) return "–";
  if (p >= 1000) return `$${p.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (p >= 1) return `$${p.toFixed(2)}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  // small prices: $0.0₅1762 style
  const s = p.toFixed(20);
  const m = /^0\.(0+)(\d{1,4})/.exec(s);
  if (!m) return `$${p.toPrecision(3)}`;
  const zeros = m[1].length;
  const sub = String(zeros)
    .split("")
    .map((d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)])
    .join("");
  return `$0.0${sub}${m[2].replace(/0+$/, "") || "0"}`;
}

export const LAMPORTS_PER_SOL = 1_000_000_000;
export * from "./arena";
export * from "./coins";
