// The player's team name: "Team N" from the server (a number nobody else has) until they choose their own in the
// settings. Rick calls it out in every match, and it's on the share card.
import { useSyncExternalStore } from "react";
import { TEAM_NUMBERS, cleanTeamName, teamNameProblem, teamNumber, type VoiceStatus } from "@tug/shared";
import { apiUrl } from "../net/api";

const NUMBER_KEY = "tot:teamN";
const NAME_KEY = "tot:team";
/** What the draft's old "Your name" box kept: a name the player typed carries over as their team name. */
const OLD_KEY = "tot:name";
/** Until the server hands out a number (or if it can't), a built-in name Rick already knows. */
const STAND_INS = ["Sticky Fingers", "Captain Grip", "Toe Pad Tony", "Sir Pulls-a-Lot", "Lizzie Lunge", "Mud Dodger", "Tail Whip", "Rope Licker"];
const standIn = STAND_INS[Math.floor(Math.random() * STAND_INS.length)];

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* private mode */
    }
  },
};

if (!store.get(NAME_KEY) && store.get(OLD_KEY)) {
  const old = cleanTeamName(store.get(OLD_KEY));
  if (old && !teamNameProblem(old)) store.set(NAME_KEY, old);
}

export interface Team {
  /** What everyone sees and Rick says. */
  name: string;
  /** This player's "Team N" number, once the server has given one. */
  number: number | null;
  /** The player chose `name` themselves. */
  custom: boolean;
}

function read(): Team {
  const n = Number(store.get(NUMBER_KEY)) || null;
  const custom = cleanTeamName(store.get(NAME_KEY) ?? "");
  if (custom) return { name: custom, number: n, custom: true };
  return { name: n ? `Team ${n}` : standIn, number: n, custom: false };
}
let cur = read();
const subs = new Set<() => void>();
const changed = () => {
  cur = read();
  subs.forEach((f) => f());
};

export const team = () => cur;
export function useTeam(): Team {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => cur,
  );
}

/** A new player gets their "Team N" once, from the server. Then, if Rick doesn't know their name yet (one they
 *  typed before names were voiced, or a number past the ones voiced ahead of time), the server starts on it now
 *  rather than at their first kickoff. */
export async function ensureTeamNumber() {
  if (!store.get(NUMBER_KEY)) {
    const r = (await fetch(apiUrl("/api/profile"), { method: "POST" })
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as { n?: number } | null;
    if (r?.n) {
      store.set(NUMBER_KEY, String(r.n));
      changed();
    }
  }
  const n = teamNumber(cur.name);
  if (cur.custom || (n !== null && n > TEAM_NUMBERS)) void voiceState(cur.name);
}

/** Saves a team name (the server checks it and starts voicing it). Saving the "Team N" default clears a custom name. */
export async function saveTeamName(raw: string): Promise<{ status: VoiceStatus } | { error: string }> {
  const name = cleanTeamName(raw);
  const problem = teamNameProblem(name);
  if (problem) return { error: problem };
  if (cur.number && name.toLowerCase() === `team ${cur.number}`) {
    store.del(NAME_KEY);
    changed();
    return { status: "static" };
  }
  const r = await fetch(apiUrl("/api/team-name"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })
    .then(async (x) => ({ ok: x.ok, j: (await x.json().catch(() => ({}))) as { name?: string; status?: VoiceStatus; error?: string } }))
    .catch(() => null);
  if (r && !r.ok) return { error: r.j.error ?? "Couldn't save that name. Try again." };
  // offline, it's kept anyway: the server checks it again when a match is created
  store.set(NAME_KEY, r?.j.name ?? name);
  changed();
  return { status: r?.j.status ?? "none" };
}

/** Where a name's voice stands now (asking also starts voicing it, if it can be). */
export async function voiceState(name: string): Promise<VoiceStatus> {
  const r = (await fetch(apiUrl(`/api/voice?name=${encodeURIComponent(name)}`))
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null)) as { status?: VoiceStatus } | null;
  return r?.status ?? "none";
}
