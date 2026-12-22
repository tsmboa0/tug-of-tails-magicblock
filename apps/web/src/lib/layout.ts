// Screen shape: desktop, phone upright, or phone on its side. Also powers "Rotate it for me":
// phones with rotation lock on never report landscape, so we can turn the whole page with CSS instead.
import { useSyncExternalStore } from "react";

export type LayoutMode = "desktop" | "portrait" | "land";

export interface Layout {
  mode: LayoutMode;
  /** Scene size as the player sees it (swapped while the page is turned sideways). */
  w: number;
  h: number;
  touch: boolean;
  /** The page is turned 90° with CSS because the phone itself won't rotate. */
  forced: boolean;
}

let wantLand = false;
let forceOn = false;
let cur: Layout = { mode: "desktop", w: 1280, h: 720, touch: false, forced: false };
const subs = new Set<() => void>();

function compute(): Layout {
  const rw = window.innerWidth;
  const rh = Math.max(window.innerHeight, 1);
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const forced = forceOn && wantLand && rw / rh < 1.2;
  const w = forced ? rh : rw;
  const h = forced ? rw : rh;
  const mode: LayoutMode = w / h < 1.2 && w <= 900 ? "portrait" : h <= 520 ? "land" : "desktop";
  return { mode, w, h, touch, forced };
}

function refresh() {
  const next = compute();
  const d = document.documentElement.dataset;
  d.layout = next.mode;
  d.forced = next.forced ? "1" : "0";
  if (next.mode === cur.mode && next.w === cur.w && next.h === cur.h && next.touch === cur.touch && next.forced === cur.forced) return;
  cur = next;
  subs.forEach((f) => f());
}

export const layout = {
  get: () => cur,
  init() {
    refresh();
    window.addEventListener("resize", refresh);
    // iOS reports the new size a moment after the turn
    window.addEventListener("orientationchange", () => setTimeout(refresh, 250));
  },
  /** The scene on screen needs landscape (matches do). */
  setWantLand(v: boolean) {
    wantLand = v;
    refresh();
  },
  /** The player asked us to turn the page for them. */
  force(v: boolean) {
    forceOn = v;
    refresh();
  },
  refresh,
};

/** A phone held upright: matches ask the player to turn it. Narrow desktop windows can't turn, so they don't. */
export const needsRotate = (l: Layout) => l.touch && l.mode === "portrait";

export function useLayout(): Layout {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => cur,
  );
}
