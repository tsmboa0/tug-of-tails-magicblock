// Live commentary: shared types. See docs/COMMENTARY.md for the design.
import type { Animal, Side } from "@tug/shared";

export type Who = "rick" | "val";
/** 0 = the finish, 1 = major moments, 2 = calls, 3 = analysis and chat. Lower wins. */
export type Pri = 0 | 1 | 2 | 3;
/** How a coin's name is said when it opens a line. */
export type Tone = "hype" | "down" | "calm";
export type Phase = "pre" | "opening" | "middle" | "closing" | "post";
export type Size = "normal" | "big" | "monster";
export type Matchup = "memeVsBlue" | "allMeme" | "allBlue" | "bigVsSmall" | "mixed";
/** Who is on the rope: the same animal on both sides, or one of each. */
export type Herd = "geckos" | "dogs" | "cats" | "frogs" | "mixed";
/** Two different animals, in alphabetical order: "dog+gecko", "cat+frog"… */
export type Pair = `${Animal}+${Animal}`;
export type FinishStory = "ko" | "comeback" | "lastgasp" | "seesaw" | "wire" | "narrow" | "dominant" | "draw" | "plain";

export type MomentKind =
  | "intro"
  | "intro.val"
  | "challenger"
  | "kickoff"
  | "heave"
  | "slip"
  | "lead"
  | "edge"
  | "escape"
  | "comeback"
  | "koThreat"
  | "dominance"
  | "halfway"
  | "ten"
  | "scramble"
  | "lull"
  | "react.heave"
  | "react.slip"
  | "react.lead"
  | "react.edge"
  | "react.ten"
  | "react.tip"
  | "react.comeback"
  | "ko"
  | "fulltime"
  | "draw"
  | "verdict"
  | "verdict.tip"
  | "signoff"
  | "interrupt"
  | "pickup"
  | "prompt";

/** Something worth talking about, at `at` ms after kickoff (negative before it). */
export interface Moment {
  kind: MomentKind;
  at: number;
  /** The team the moment is about. */
  side?: Side;
  /** The coin the moment is about (CoinGecko id). */
  coin?: string;
  size?: Size;
  first?: boolean;
  hot?: boolean;
  rescue?: boolean;
  tipped?: boolean;
  /** The same coin went the other way a moment ago. */
  bounce?: boolean;
  /** Lead changes so far, for lead moments. */
  count?: number;
}

export interface Turn {
  who: Who;
  /** Say the moment's coin first ("BONK!"), from that coin's name clips. */
  coin?: Tone;
  /**
   * The words. `{team}` `{winner}` `{loser}` `{leader}` `{A}` `{B}` are team names, voiced as one clip per name;
   * `{sg/pl}` picks the verb form for the name before it; `[tags]` steer the delivery and are never shown.
   */
  text: string;
  /** Seconds between the previous turn ending and this one starting (negative overlaps it). */
  gap?: number;
}

/** When a unit may play. Every key must hold; more keys = more specific = preferred. */
export type Cond = Partial<{
  phase: Phase | Phase[];
  size: Size | Size[];
  first: boolean;
  hot: boolean;
  rescue: boolean;
  tipped: boolean;
  bounce: boolean;
  /** A lead change caused by one coin's pull (that coin is the moment's coin). */
  byCoin: boolean;
  /** One side is at the mud's edge right now. */
  danger: boolean;
  /** The moment's team has been at the mud's edge this match. */
  edgeEver: boolean;
  coinBlue: boolean;
  coinMeme: boolean;
  close: boolean;
  quiet: boolean;
  lcMin: number;
  lcMax: number;
  persona: string;
  personaState: "working" | "struggling" | "even";
  mode: "cpu" | "pvp";
  staked: boolean;
  firstMatch: boolean;
  sessionFirst: boolean;
  rematch: boolean;
  revenge: boolean;
  streakMin: number;
  matchup: Matchup | Matchup[];
  tip: "none" | "open" | "paid" | "missed";
  tipFrom: "1h" | "24h";
  fact: "up" | "down" | "quiet" | "biggest" | "smallest";
  carrying: boolean;
  blueHeave: boolean;
  story: FinishStory | FinishStory[];
  narrow: boolean;
  bonk: boolean;
  memeHeavy: boolean;
  mvp: boolean;
  firstLead: boolean;
  /** Lines that name the animals: "Ten geckos, one rope". */
  herd: Herd | Herd[];
  /** Lines that name both animals of a mixed match: "Dogs against geckos". */
  pair: Pair;
  /** The moment's team is this animal ("Never count a dog out"). */
  sideAnimal: Animal;
  /** The winners are this animal ("Good dogs! Great dogs!"). */
  winnerAnimal: Animal;
}>;

export interface Unit {
  id: string;
  on: MomentKind;
  pri: Pri;
  turns: Turn[];
  when?: Cond;
  /** For quiet-spell lines: spreads topics out over a match. */
  topic?: string;
  /** 1 calm … 3 shouting; steers the voice generation. */
  energy?: 1 | 2 | 3;
  /** The other commentator may follow up with a unit for this moment. */
  invites?: MomentKind;
  weight?: number;
  /** Beats more specific lines: a rescue or a paid-off tip must never lose to a generic call. */
  rank?: number;
  /** Which coin a quiet-spell or verdict line is about. */
  coin?: "tip" | "fact" | "carry" | "mvp";
}

/** One spoken turn, ready to play: what is said, which clips, and for how long. */
export interface Spoken {
  who: Who;
  /** What is said, for transcripts and the text fallback. */
  text: string;
  /** Clip ids in order: an optional coin-name clip, then the line. */
  clips: string[];
  /** When each clip starts, in ms from the start of the turn. */
  offsets: number[];
  /** Length in ms (real clip lengths in the game, estimated in the simulator). */
  dur: number;
  /** Gap before this turn in ms. */
  gap: number;
}

export interface CoinInfo {
  id: string;
  sym: string;
  say: string;
  tts?: string;
  kind: string;
  political?: boolean;
  meme: boolean;
  blue: boolean;
  mcap: number;
  ch1h: number | null;
  ch24h: number | null;
  sigma1m: number;
  side: Side;
}

/** What the commentary remembers between matches, on the player's device. */
export interface HistoryData {
  matches: number;
  lastAt: number;
  session: number;
  streak: number;
  last: { a: string; b: string; winner: Side | "draw" } | null;
  used: Record<string, number>;
}

export interface HistoryStore {
  load(): HistoryData;
  save(d: HistoryData): void;
}

export const emptyHistory = (): HistoryData => ({ matches: 0, lastAt: 0, session: 0, streak: 0, last: null, used: {} });
