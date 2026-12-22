// Gecko face rig: parameters, emotion presets and blending.
import { damp } from "./math";

export interface Face {
  lidTop: number; // 0 open → 1 closed
  lidAngle: number; // −1 sad → +1 angry (slant toward the snout)
  lidBottom: number; // 0 → 1 lower lid up (happy squint)
  pupilW: number; // 0.15 slit → 1 round
  pupilScale: number; // 0.45 tiny → 1.2 big
  lookX: number; // −1 back … +1 toward snout
  lookY: number; // −1 up … +1 down
  brow: number; // −1 sad (inner up) → +1 angry (inner down)
  browY: number; // −1 raised → +1 lowered
  smile: number; // −1 frown → +1 smile
  open: number; // 0 closed → 1 wide open
  teeth: number; // 0 → 1 gritted band
  tongue: number; // 0 → 1
  puff: number; // cheek puff
  blush: number;
  happy: number; // 0 → 1 crossfade to ^^ eyes
  tear: number; // 0 → 1 falling tear
}

export type Emotion =
  | "idle"
  | "ready"
  | "strain"
  | "confident"
  | "beast"
  | "worried"
  | "panic"
  | "joy"
  | "sad"
  | "angry"
  | "dizzy";

const base: Face = {
  lidTop: 0.18,
  lidAngle: 0,
  lidBottom: 0,
  pupilW: 0.55,
  pupilScale: 1,
  lookX: 0.3,
  lookY: 0,
  brow: 0,
  browY: 0,
  smile: 0.45,
  open: 0,
  teeth: 0,
  tongue: 0,
  puff: 0,
  blush: 0.25,
  happy: 0,
  tear: 0,
};

export const PRESETS: Record<Emotion, Face> = {
  idle: { ...base },
  ready: { ...base, lidTop: 0.28, lidBottom: 0.2, lidAngle: 0.7, pupilW: 0.28, brow: 0.75, browY: 0.55, smile: 0.2, lookX: 0.95 },
  strain: { ...base, lidTop: 0.34, lidBottom: 0.32, lidAngle: 0.8, pupilW: 0.24, brow: 0.95, browY: 0.75, smile: -0.2, open: 0.42, teeth: 1, puff: 0.95, blush: 0.55, lookX: 0.85 },
  confident: { ...base, lidTop: 0.2, lidBottom: 0.24, lidAngle: 0.5, pupilW: 0.36, brow: 0.45, browY: 0.2, smile: 0.95, open: 0.46, teeth: 1, puff: 0.45, blush: 0.45, lookX: 0.85 },
  beast: { ...base, lidTop: 0.34, lidBottom: 0.26, lidAngle: 1, pupilW: 0.16, brow: 1, browY: 0.85, smile: 1, open: 0.62, teeth: 1, puff: 0.6, blush: 0.75, lookX: 1 },
  worried: { ...base, lidTop: 0, lidAngle: -0.85, pupilW: 0.8, pupilScale: 0.78, brow: -1, browY: -0.95, smile: -0.65, open: 0.32, teeth: 0.7, puff: 0.15, blush: 0.15, lookX: 0.55, lookY: 0.15 },
  panic: { ...base, lidTop: 0, lidAngle: -0.9, pupilW: 1, pupilScale: 0.46, brow: -1, browY: -1, smile: -0.85, open: 0.98, teeth: 0, tongue: 0.3, puff: 0, blush: 0, lookX: 0.15, lookY: -0.1 },
  joy: { ...base, lidTop: 0, pupilW: 1, pupilScale: 1.15, brow: -0.3, browY: -0.7, smile: 1, open: 0.8, teeth: 0, tongue: 0.95, puff: 0, blush: 1, happy: 1, lookX: 0, lookY: -0.3 },
  sad: { ...base, lidTop: 0.4, lidAngle: -1, pupilW: 0.95, pupilScale: 1.15, brow: -1, browY: -0.55, smile: -1, open: 0.14, teeth: 0, puff: 0, blush: 0.1, lookX: -0.2, lookY: 0.85, tear: 1 },
  angry: { ...base, lidTop: 0.38, lidBottom: 0.3, lidAngle: 1, pupilW: 0.14, pupilScale: 0.85, brow: 1, browY: 1, smile: -1, open: 0.36, teeth: 1, puff: 0.75, blush: 0.85, lookX: 0.95 },
  dizzy: { ...base, lidTop: 0.22, lidAngle: -0.4, pupilW: 1, pupilScale: 0.6, brow: -0.6, browY: -0.4, smile: -0.3, open: 0.4, tongue: 1, blush: 0.2 },
};

export function blankFace(): Face {
  return { ...base };
}

/** Move `cur` toward `target` in place. Different features settle at different speeds. */
export function blendFace(cur: Face, target: Face, dt: number, speed = 1) {
  const fast = 14 * speed;
  const mid = 9 * speed;
  cur.lidTop = damp(cur.lidTop, target.lidTop, fast, dt);
  cur.lidAngle = damp(cur.lidAngle, target.lidAngle, mid, dt);
  cur.lidBottom = damp(cur.lidBottom, target.lidBottom, mid, dt);
  cur.pupilW = damp(cur.pupilW, target.pupilW, mid, dt);
  cur.pupilScale = damp(cur.pupilScale, target.pupilScale, mid, dt);
  cur.lookX = damp(cur.lookX, target.lookX, 6 * speed, dt);
  cur.lookY = damp(cur.lookY, target.lookY, 6 * speed, dt);
  cur.brow = damp(cur.brow, target.brow, mid, dt);
  cur.browY = damp(cur.browY, target.browY, mid, dt);
  cur.smile = damp(cur.smile, target.smile, mid, dt);
  cur.open = damp(cur.open, target.open, fast, dt);
  cur.teeth = damp(cur.teeth, target.teeth, fast, dt);
  cur.tongue = damp(cur.tongue, target.tongue, mid, dt);
  cur.puff = damp(cur.puff, target.puff, mid, dt);
  cur.blush = damp(cur.blush, target.blush, 4 * speed, dt);
  cur.happy = damp(cur.happy, target.happy, 10 * speed, dt);
  cur.tear = damp(cur.tear, target.tear, 5 * speed, dt);
}

/** Map a gecko's own pull (z) to an emotion, with hysteresis handled by the caller. */
export function emotionForZ(z: number): Emotion {
  if (z > 1.5) return "beast";
  if (z > 0.3) return "confident";
  if (z < -1.5) return "panic";
  if (z < -0.3) return "worried";
  return "strain";
}
