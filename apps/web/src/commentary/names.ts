// Names, clip ids and spoken lengths: everything that turns a bank line into something to play.
import SHEET from "./names.json";
import { clipId, type TeamTone } from "@tug/shared";
import type { Tone, Turn, Who } from "./types";

export { clipId };

export interface CoinName {
  sym: string;
  say: string;
  tts?: string;
  kind: string;
  political?: boolean;
  check?: boolean;
}
export interface TeamName {
  plural?: boolean;
  tts?: string;
}

export const COIN_NAMES: Record<string, CoinName> = (SHEET as { coins: Record<string, CoinName> }).coins;
export const TEAM_NAMES: Record<string, TeamName> = (SHEET as { teams: Record<string, TeamName> }).teams;
export const HOME_SIDE = "The home side";
export const CHALLENGERS = "The challengers";

/** A typed team name can't be voiced, so it becomes a generic one. */
export function voicedTeam(name: string | undefined, fallback: string): string {
  return name && TEAM_NAMES[name] ? name : fallback;
}

/** A team-name slot in a line. */
export const TEAM_SLOT = /\{(team|A|B|winner|loser|leader)\}/;
/** A piece of a line said around a team's name: words voiced on their own, or Rick's read of the name. */
export type TeamPart = { voiced: string } | { slot: string; tone: TeamTone };
const capFirst = (t: string) => t.replace(/^((?:\[[^\]]*\]\s*)*)(\p{Ll})/u, (_m, tags: string, c: string) => tags + c.toUpperCase());
/**
 * For team names that aren't voiced inside whole lines ("Team 12", a typed name): a clip group's words split around
 * its name, the way a coin call works. "{team} {takes/take} over!" → the name shouted, then "Takes over!";
 * "against {B}!" → "Against…", then the name. Agreement words go singular, "is/are" goes ("Back in front!"), and the
 * line's [tags] stay with its words. Null when there's no single name to split around.
 */
export function teamParts(raw: string): TeamPart[] | null {
  const m = TEAM_SLOT.exec(raw);
  if (!m) return null;
  const after = raw.slice(m.index + m[0].length);
  if (TEAM_SLOT.test(after)) return null;
  const tags = /^(?:\s*\[[^\]]*\])+\s*/.exec(raw)?.[0] ?? "";
  const tidy = (t: string) =>
    t
      .replace(/\{is\/are\}\s*/g, "")
      .replace(/\{([^}/]+)\/[^}]+\}/g, "$1")
      .replace(/^[\s,;:…]+/, "")
      .replace(/^[!.?]+\s*/, "")
      .trim();
  const before = tidy(raw.slice(tags.length, m.index));
  const rest = tidy(after);
  const parts: TeamPart[] = [];
  if (before) parts.push({ voiced: capFirst(`${tags}${/[.!?…]$/.test(before) ? before : `${before}…`}`) });
  parts.push({ slot: m[1], tone: /^\s*…/.test(after) ? "intro" : "call" });
  if (rest) parts.push({ voiced: capFirst(`${tags}${rest}`) });
  return parts;
}
/** The pause after Rick's read of a team's name, before the words that follow (ms). */
export const TEAM_GAP: Record<TeamTone, number> = { call: 110, intro: 160 };

/** Spoken form of a coin, for transcripts; unknown coins fall back to their symbol. */
export function coinSay(id: string, sym?: string): string {
  return COIN_NAMES[id]?.say ?? sym ?? id;
}

const NAME_PUNCT: Record<Tone, string> = { hype: "!", down: "…", calm: "." };

/** The words before a line when a coin opens it, as shown in transcripts. */
/** How a spoken coin name shows in the captions and text lines: its ticker, e.g. "$ZRO!" or "$PENGU…". */
export function coinLead(id: string, tone: Tone, sym?: string) {
  const ticker = (sym ?? COIN_NAMES[id]?.sym ?? id).toUpperCase();
  return `$${ticker}${NAME_PUNCT[tone]}`;
}

const TICKERS = new Set(Object.values(COIN_NAMES).map((c) => c.sym.toUpperCase()));
/** A coin written in capitals inside a line ("Come on, BONK…") shows as its ticker in the captions ("$BONK…").
 *  Only capitals count, so ordinary words that happen to be tickers ("Not yet") stay words. */
export function tickerWord(w: string): string {
  const m = /^([A-Z0-9]+)(\W*)$/.exec(w);
  return m && TICKERS.has(m[1]) ? `$${m[1]}${m[2]}` : w;
}

/** Fills `{team}`-style slots and `{is/are}` agreement. Returns the voiced text (with [tags]). */
export function fillNames(text: string, slots: Record<string, string>): string {
  let lastPlural = false;
  return text.replace(/\{([^}]+)\}/g, (_m, key: string) => {
    if (key.includes("/")) {
      const [sg, pl] = key.split("/");
      return lastPlural ? pl : sg;
    }
    const name = slots[key];
    if (name === undefined) return `{${key}}`;
    lastPlural = !!TEAM_NAMES[name]?.plural;
    return name;
  });
}

export const stripTags = (t: string) => t.replace(/\[[^\]]*\]\s*/g, "").trim();

/**
 * How a unit's turns become clips. Consecutive turns by one speaker are one clip, voiced in one breath as in the
 * takes chosen at the voice test, unless a coin's name opens the later turn, or the merge would mix two different
 * team-name slots (that would multiply the clips: every {A} with every {B}). Returns groups of turn indices.
 */
export function clipGroups(turns: readonly Turn[]): number[][] {
  const slotsOf = (k: number) => [...turns[k].text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const groups: number[][] = [];
  turns.forEach((t, i) => {
    const g = groups[groups.length - 1];
    if (g && turns[g[g.length - 1]].who === t.who && !t.coin && new Set([...g, i].flatMap(slotsOf)).size <= 1) g.push(i);
    else groups.push([i]);
  });
  return groups;
}

/** A clip group's words, with [tags] and names filled in: what its clip id is made from. */
export const groupVoiced = (turns: readonly Turn[], group: number[], slots: Record<string, string>) => fillNames(group.map((k) => turns[k].text).join(" "), slots);

export const lineClip = (who: Who, energy: number, voiced: string) => clipId("l", `${who}|${energy}|${voiced}`);
export const nameClip = (who: Who, tone: Tone, coinId: string) => clipId("n", `${who}|${tone}|${coinId}`);

/**
 * Estimated spoken length in ms, used until real clips exist (the simulator) or when one is missing. Calibrated on
 * the voice test's takes: Rick runs 1.27× the plain estimate (he leans on his words), the final Val 0.9×.
 */
export function estimateMs(who: Who, shown: string, energy = 2): number {
  const words = shown.split(/\s+/).filter(Boolean).length;
  const wps = who === "rick" ? (energy >= 3 ? 3.4 : energy <= 1 ? 2.8 : 3.1) : 2.6;
  let ms = (words / wps) * 1000 + 150;
  ms += (shown.match(/[.!?](?=\s+\S)/g)?.length ?? 0) * 220;
  ms += (shown.match(/…/g)?.length ?? 0) * 280;
  return Math.max(450, Math.round(ms * (who === "rick" ? 1.27 : 0.9)));
}
export function estimateNameMs(who: Who, tone: Tone, say: string): number {
  const extra = Math.max(0, say.split(/\s+/).length - 1) * 180;
  return (who === "rick" ? (tone === "down" ? 650 : 600) : 560) + extra;
}
/** Pause between a coin's name and the rest of the line. */
export const NAME_GAP: Record<Tone, number> = { hype: 110, down: 140, calm: 220 };

export type { Turn };
