import { useEffect, useState } from "react";
import type { Animal } from "@tug/shared";
import { api, type RosterToken } from "../net/api";

let roster: RosterToken[] = [];
let rosterAt = 0;
let inflight: Promise<RosterToken[]> | null = null;
const subs = new Set<(r: RosterToken[]) => void>();

export function loadRoster(force = false): Promise<RosterToken[]> {
  if (!force && roster.length && Date.now() - rosterAt < 60_000) return Promise.resolve(roster);
  if (inflight) return inflight;
  inflight = api
    .roster()
    .then((r) => {
      roster = r.tokens;
      rosterAt = Date.now();
      subs.forEach((f) => f(roster));
      return roster;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useRoster(refreshMs = 0) {
  const [r, setR] = useState<RosterToken[]>(roster);
  useEffect(() => {
    subs.add(setR);
    loadRoster().catch(() => {});
    const t = refreshMs ? window.setInterval(() => loadRoster(true).catch(() => {}), refreshMs) : 0;
    return () => {
      subs.delete(setR);
      if (t) clearInterval(t);
    };
  }, [refreshMs]);
  return r;
}

export function rosterNow() {
  return roster;
}

const ls = {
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
};

const GECKO_NAMES = ["Sticky Fingers", "Captain Grip", "Toe Pad Tony", "Sir Pulls-a-Lot", "Lizzie Lunge", "Mud Dodger", "Tail Whip", "Rope Licker"];
export function playerName(): string {
  return ls.get("tot:name") ?? GECKO_NAMES[Math.floor(Math.random() * GECKO_NAMES.length)];
}
export function setPlayerName(n: string) {
  ls.set("tot:name", n.slice(0, 24));
}
/** The animal this player drafted last time (none yet for newcomers): ringed on the picker. */
export function lastAnimal(): Animal | null {
  const v = ls.get("tot:animal");
  return v === "dog" || v === "gecko" ? v : null;
}
export function setLastAnimal(a: Animal) {
  ls.set("tot:animal", a);
}
export function sideFor(matchId: string): "A" | "B" {
  return (ls.get(`tot:side:${matchId}`) as "A" | "B") ?? "A";
}
export function setSideFor(matchId: string, side: "A" | "B") {
  ls.set(`tot:side:${matchId}`, side);
}
/** Did this browser create or join that match? */
export function knowsMatch(matchId: string) {
  return ls.get(`tot:side:${matchId}`) !== null;
}
/** The server hides picks until both teams lock in, so the creator's browser remembers its own. */
export function setPicksFor(matchId: string, picks: string[]) {
  ls.set(`tot:picks:${matchId}`, picks.join(","));
}
export function picksFor(matchId: string): string[] {
  return (ls.get(`tot:picks:${matchId}`) ?? "").split(",").filter(Boolean);
}

export type SoundMode = "on" | "sfx" | "off";
export function soundMode(): SoundMode {
  const v = ls.get("tot:sound");
  return v === "off" || v === "sfx" ? v : "on";
}
export function setSoundMode(v: SoundMode) {
  ls.set("tot:sound", v);
}
