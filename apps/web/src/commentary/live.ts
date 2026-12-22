// The commentary booth in the game: the director (what to say), the voice player (saying it) and the player's
// memory across matches (on this device). The match screen feeds it on the commentary clock: ms after kickoff,
// negative during the VS screen and countdown.
import { TEAM_TONES, teamClip, type MatchResult, type MatchView, type Side } from "@tug/shared";
import { sfx } from "../game/audio";
import { BANK } from "./bank";
import { Commentator, matchClips } from "./commentator";
import { TEAM_NAMES, clipGroups, groupVoiced, lineClip } from "./names";
import { VoicePlayer, type LiveClip } from "./player";
import { apiUrl } from "../net/api";
import { emptyHistory, type HistoryData, type HistoryStore } from "./types";

const HISTORY_KEY = "tot:booth";
const ON_KEY = "tot:commentary";

const history: HistoryStore = {
  load(): HistoryData {
    try {
      return { ...emptyHistory(), ...JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") };
    } catch {
      return emptyHistory();
    }
  },
  save(d) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(d));
    } catch {
      /* private mode: no memory between matches */
    }
  },
};

export const voices = new VoicePlayer();

const listeners = new Set<(on: boolean) => void>();
/** The mic button: commentary is on unless the player turned it off (remembered, and read once). */
let micOn = (() => {
  try {
    return localStorage.getItem(ON_KEY) !== "off";
  } catch {
    return true;
  }
})();
export const commentaryOn = () => micOn;
export function setCommentaryOn(on: boolean) {
  micOn = on;
  try {
    localStorage.setItem(ON_KEY, on ? "on" : "off");
  } catch {
    /* private mode */
  }
  if (!on) voices.stopAll();
  for (const f of listeners) f(on);
}
export function onCommentaryChange(f: (on: boolean) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** Rick and Val are actually talking: switched on, sound on, voices available. */
export const speaking = () => commentaryOn() && sfx.enabled && voices.loaded;

let warmed = false;
/** Fetches the clips every match can use (no team or coin names in them), once, while the player is drafting. */
export function warmCommentary() {
  if (warmed || !commentaryOn()) return;
  warmed = true;
  void voices.ready().then((ok) => {
    if (!ok) return;
    const ids: string[] = [];
    for (const u of BANK)
      for (const g of clipGroups(u.turns)) {
        const t = u.turns[g[0]];
        const raw = g.map((k) => u.turns[k].text).join(" ");
        if (/\{\w+\}/.test(raw)) continue;
        ids.push(lineClip(t.who, u.energy ?? (t.who === "rick" ? 2 : 1), groupVoiced(u.turns, g, {})));
      }
    voices.prefetch(ids);
  });
}

/** One match's commentary. */
export class LiveBooth {
  private com: Commentator | null = null;
  private now = -1e9;
  private gone = false;

  private prepared = false;
  /** Before the match is set (while the rival is being drafted): fetch the opening lines first, so
   *  even a first-time visitor hears the welcome the moment the VS screen comes up. */
  async prepare(view: MatchView) {
    if (this.prepared || this.com) return;
    this.prepared = true;
    warmCommentary();
    if (!(await voices.ready())) return;
    const called = await callable(view);
    if (this.gone || this.com) return;
    const opening = (u: { on: string }) => u.on === "intro" || u.on === "intro.val" || u.on === "kickoff";
    voices.prefetch(matchClips(BANK, [view.teams.A?.name ?? "", view.teams.B?.name ?? ""].filter(Boolean), called, [], opening), true);
  }

  /** A new match; `t` is the commentary time now. Resolves once the voices' lengths are known. */
  async bind(view: MatchView, mySide: Side, t: number) {
    warmCommentary();
    await voices.ready();
    const called = await callable(view);
    if (this.gone) return;
    const com = new Commentator({
      history,
      clipMs: voices.clipMs,
      clipGap: voices.clipGap,
      onPlay: (turns, starts, item) => {
        if (speaking()) void voices.play(item, turns, starts, this.now);
      },
      onCut: (at, item, soft) => voices.cut(item, at, soft),
      // tests read why each moment was voiced or skipped (only when they ask for it)
      onTrace: (tt, m, why) => {
        const sink = (window as unknown as { __tugTrace?: unknown[] }).__tugTrace;
        if (sink) sink.push({ t: tt, kind: m.kind, side: m.side, coin: m.coin, size: m.size, why });
      },
    });
    com.bind(view, mySide, Math.max(t, this.now), (n) => called.has(n));
    this.com = com;
    voices.prefetch(com.clipsFor().slice(0, 40), true);
    voices.prefetch(com.clipsFor());
  }

  tick(t: number, id: string, z: Record<string, number>, D: number) {
    this.now = t;
    this.com?.tick(t, id, z, D);
  }

  finish(r: MatchResult, t: number) {
    this.now = t;
    this.com?.finish(r, t);
  }

  update(t: number) {
    this.now = t;
    this.com?.update(t);
  }

  /** The results card is up, or the player left: quiet, quickly. */
  stop() {
    this.gone = true;
    this.com = null;
    voices.stopAll();
  }
}

// ───────────────────────────────────────────── team names Rick calls out
type VoiceReply = { status: "ready" | "pending" | "none" | "blocked" | "off"; clips?: ({ id: string } & LiveClip)[] };

/** Rick's reads of a typed team name, voiced by the server. A name still being voiced gets a few moments. */
async function liveVoice(name: string, tries = 4): Promise<Record<string, LiveClip> | null> {
  for (let i = 0; i < tries; i++) {
    const r = (await fetch(apiUrl(`/api/voice?name=${encodeURIComponent(name)}`))
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as VoiceReply | null;
    if (r?.status === "ready" && r.clips?.length) return Object.fromEntries(r.clips.map(({ id, ...c }) => [id, { ...c, url: apiUrl(c.url) }]));
    if (r?.status !== "pending") return null;
    await new Promise((ok) => setTimeout(ok, 700));
  }
  return null;
}

/** This match's team names Rick can call out by name: a "Team N" voiced ahead of time, or one the server voiced. */
const nameLookups = new Map<string, Promise<boolean>>();
async function callable(view: MatchView): Promise<Set<string>> {
  const out = new Set<string>();
  const names = [view.teams.A?.name, view.teams.B?.name].filter((n): n is string => !!n && !TEAM_NAMES[n]);
  await Promise.all(
    names.map(async (n) => {
      if (TEAM_TONES.every((t) => voices.has(teamClip(t, n)))) return void out.add(n);
      let look = nameLookups.get(n);
      if (!look) {
        look = liveVoice(n).then((clips) => {
          if (!clips) return false;
          voices.addLive(clips);
          return TEAM_TONES.every((t) => voices.has(teamClip(t, n)));
        });
        nameLookups.set(n, look);
        // a name that isn't voiced yet may be by the next match
        void look.then((ok) => !ok && nameLookups.delete(n));
      }
      if (await look) out.add(n);
    }),
  );
  return out;
}

/** Rick says a team's name, for the settings' "Hear it". False while it isn't voiced (or sound is off). */
export async function hearTeamName(name: string): Promise<boolean> {
  if (!(await voices.ready()) || !sfx.enabled) return false;
  // a built-in name lives inside whole lines: play one of those
  if (TEAM_NAMES[name]) {
    for (const u of BANK)
      for (const g of clipGroups(u.turns))
        if (g.length === 1 && u.turns[g[0]].text === "{team} in front!") return voices.preview(lineClip("rick", u.energy ?? 2, groupVoiced(u.turns, g, { team: name })));
    return false;
  }
  const id = teamClip("call", name);
  if (!voices.has(id)) {
    const clips = await liveVoice(name, 1);
    if (clips) voices.addLive(clips);
  }
  return voices.has(id) ? voices.preview(id) : false;
}
