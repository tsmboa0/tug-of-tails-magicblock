// The cat: the gecko's rig (skeleton, IK, footwork, poses and face rig) drawn as an upright cartoon cat.
// A round head with pointed ears that perk up or flatten with its mood, a small nose over a "w" mouth with little
// fangs, whiskers, and big eyes whose slit pupils open round when it's startled; a fluffy ruff, toe-bean paws and a
// long tail that swishes: tall with a hooked tip when it's pleased, lashing when it's cross, puffed up when scared.
// Each cat wears a real coat (ginger tabby, tuxedo, Siamese, calico…) chosen by its token's hue, and the token on its
// chest badge.
// Local space as the gecko: faces +x, y down, origin at the pelvis; the head is authored around the neck joint.
import { Gecko, GROUND, type GeckoMode } from "./gecko";
import { el, g, set, nextId } from "./svg";
import { clamp, lerp, noise1, rot, f1, smoothPath, DEG } from "./math";
import type { GeckoPalette } from "./palette";

interface CatCoat extends Omit<GeckoPalette, "hue"> {
  iris: string;
  nose: string;
  /** Toe beans. */
  pad: string;
  whisker: string;
  /** Tabby stripes. */
  stripes?: string;
  /** Siamese: face, ears, legs, paws and tail. */
  points?: string;
  /** Tuxedo: white paws. */
  paws?: string;
  /** Calico: two patch colours. */
  patch?: [string, string];
}
/** Real cat coats. */
const COATS: Record<string, CatCoat> = {
  ginger: { skin: "#e8913d", skinLight: "#f6b469", skinShade: "#c06a21", belly: "#fde6c4", spots: "#b85a17", outline: "#3c1f0b", iris: "#8fca46", nose: "#ef8d8d", pad: "#f39bab", whisker: "#fff4e2", stripes: "#b5531a" },
  cream: { skin: "#f0d3a6", skinLight: "#f9e6c6", skinShade: "#d2ad78", belly: "#fff5e6", spots: "#c99a5f", outline: "#3d2a15", iris: "#e3a238", nose: "#f2a0a0", pad: "#f4a7b0", whisker: "#ffffff", stripes: "#c89558" },
  brownTabby: { skin: "#a27c53", skinLight: "#c39d71", skinShade: "#7a5734", belly: "#efe0c8", spots: "#4f3820", outline: "#2a1a0c", iris: "#a9c23d", nose: "#c27a6e", pad: "#4a352a", whisker: "#fff7ea", stripes: "#4c331d" },
  tuxedo: { skin: "#2c282a", skinLight: "#443e3f", skinShade: "#1a1718", belly: "#fbf8f2", spots: "#121011", outline: "#0b0809", iris: "#9fd05a", nose: "#e48c99", pad: "#f2a3b2", whisker: "#ffffff", paws: "#fbf8f2" },
  grey: { skin: "#8e97a3", skinLight: "#b3bbc6", skinShade: "#6b7480", belly: "#dfe4ea", spots: "#5b636e", outline: "#1d2329", iris: "#f0b43c", nose: "#b88a92", pad: "#c69aa5", whisker: "#ffffff", stripes: "#606976" },
  black: { skin: "#302b2d", skinLight: "#484142", skinShade: "#1d191b", belly: "#3d3739", spots: "#141112", outline: "#0b0809", iris: "#e8c33a", nose: "#3d3236", pad: "#4f434a", whisker: "#e9e4df" },
  white: { skin: "#f7f4ee", skinLight: "#ffffff", skinShade: "#dcd6cc", belly: "#ffffff", spots: "#cfc8bc", outline: "#3a332c", iris: "#6fb3e6", nose: "#f2a0aa", pad: "#f5aab6", whisker: "#b9b0a5" },
  siamese: { skin: "#f1e3c8", skinLight: "#fbf2e1", skinShade: "#d8c39d", belly: "#fffaf0", spots: "#5b4335", outline: "#2c2018", iris: "#4fa7e8", nose: "#5b4335", pad: "#6a5244", whisker: "#ffffff", points: "#5e4537" },
  calico: { skin: "#f6f0e6", skinLight: "#fffaf2", skinShade: "#dcd2c2", belly: "#ffffff", spots: "#e08a3c", outline: "#33261a", iris: "#d9a33a", nose: "#f19aa5", pad: "#f4a8b4", whisker: "#a99f92", patch: ["#e08a3c", "#3a3133"] },
};
/** A coat for each token, from its logo's hue, so a team of five tells apart and each stays the same cat. */
function coatFor(h: number): CatCoat {
  const hue = ((h % 360) + 360) % 360;
  if (hue < 30) return COATS.ginger;
  if (hue < 48) return COATS.cream;
  if (hue < 72) return COATS.brownTabby;
  if (hue < 150) return COATS.tuxedo;
  if (hue < 200) return COATS.grey;
  if (hue < 235) return COATS.black;
  if (hue < 262) return COATS.white;
  if (hue < 292) return COATS.siamese;
  if (hue < 336) return COATS.calico;
  return COATS.ginger;
}
/** The cat's coat for a token. */
export const catCoat = (p: GeckoPalette): CatCoat => coatFor(p.hue);

// --- head (neck joint at the origin)
const EYE: [number, number] = [26, -30];
const EYE_R = 12.2;
// a round skull and a short, flat face: the nose only just past the eye
const HEAD_D = "M-8 2C-18-14-18-40 0-50C14-57 32-54 41-42C45-37 47-33 48-29C51-25 50-19 46-16C43-13 40-12 37-11C34-4 27 3 18 4C11 6 3 6-3 4C-6 3-8 3-8 2Z";
const MUZZLE_D = "M37-26C42-27 47-25 48-21C49-17 46-13 41-12C36-11 31-14 31-18C31-22 33-25 37-26Z";
const NOSE_D = "M43.5-26C45.5-27.2 49-27.2 49.8-25.6C50-24.3 48.6-22.8 47-22.3C45.4-22.8 43.8-24.2 43.5-26Z";
const RUFF_D = "M4-11C6-3 11 1 17 2L12.5 5L19 6L13.5 9C7 9.5 1 6-1-1C-2-5 0-9 4-11Z";
const EAR_D = "M-12 4C-10-6-6-17 0-29C2.6-24 8-13 12 4Z";
const EAR_IN_D = "M-6.6 1.6C-5.6-5.4-3.2-12.4-0.2-20C1.4-16.6 4.6-9.4 6.8 1.6Z";
const EAR_N: [number, number] = [16, -49];
const EAR_F: [number, number] = [-3, -48];
/** Tabby: the forehead's "M", two cheek stripes and one behind the eye. */
const TABBY_D = "M13-50l1.6 9M19-52l0.4 9M25-51l-1.4 8M7-21l9 2M6-15l9 0.6M39-37l5-3";
/** Siamese: the darker mask over the muzzle and round the eyes. */
const MASK_D = "M24-43C34-45 44-39 48-31C51-24 50-15 44-12C38-9 31-10 25-13C17-17 13-25 15-33C16-39 20-42 24-43Z";
/** Calico: a ginger patch over the near ear and brow, a dark one on the back of the head. */
const PATCH_A_D = "M8-53C16-58 30-56 37-47C35-41 28-39 22-41C16-43 10-45 8-53Z";
const PATCH_B_D = "M-17-20C-17-34-10-46 1-50C3-42 0-32-6-24C-10-19-15-16-17-20Z";
// --- body (pelvis at the origin): the dog's frame, so the jersey and badge sit the same
const TORSO_D = "M-26 6C-38-10-35-38-18-53C-8-62 12-62 22-51C35-39 38-12 28 5C18 18-16 20-26 6Z";
const CHEST_D = "M4-49C16-50 26-44 29-34C31-24 26-14 18-12C10-11 3-20 2-31C1-39 1-46 4-49Z";
const TUFT_D = "M-2-46C4-44 10-44 16-46L19-41L15-40L18-35L13-36L14-31L9-34L7-29L4-34L0-31Z";
// --- tail
const TAIL_SEGS = 10;
const TAIL_LEN = 8.2;

export class Cat extends Gecko {
  // Set while the base constructor builds the cat, so `declare`d: a field initialiser would wipe them.
  declare private earS: { n: number; nv: number; f: number; fv: number; twitch: number; nextTwitch: number };
  declare private swish: number;
  declare private puff: number;
  declare private catTail: Float64Array;

  private get coat() {
    return catCoat(this.pal);
  }

  // ------------------------------------------------------------------ build
  protected override build() {
    const { layers, defs, teamColor, teamDark } = this.o;
    const P = this.parts;
    const uid = nextId("ct");
    this.earS = { n: 0, nv: 0, f: 0, fv: 0, twitch: 0, nextTwitch: 2 + this.rand() * 4 };
    this.swish = this.rand() * 10;
    this.puff = 1;
    this.catTail = new Float64Array((TAIL_SEGS + 1) * 2);

    const bodyGrad = el("linearGradient", { id: `${uid}-bg`, x1: 0, y1: -70, x2: 0, y2: 16, gradientUnits: "userSpaceOnUse" }, defs);
    P.bg0 = el("stop", { offset: 0 }, bodyGrad);
    P.bg1 = el("stop", { offset: 0.55 }, bodyGrad);
    P.bg2 = el("stop", { offset: 1 }, bodyGrad);
    const headGrad = el("linearGradient", { id: `${uid}-hg`, x1: 8, y1: -52, x2: 26, y2: 8, gradientUnits: "userSpaceOnUse" }, defs);
    P.hg0 = el("stop", { offset: 0 }, headGrad);
    P.hg1 = el("stop", { offset: 0.5 }, headGrad);
    P.hg2 = el("stop", { offset: 1 }, headGrad);
    const irisGrad = el("radialGradient", { id: `${uid}-ig`, cx: 0.42, cy: 0.38, r: 0.68 }, defs);
    P.ig0 = el("stop", { offset: 0 }, irisGrad);
    P.ig1 = el("stop", { offset: 0.62 }, irisGrad);
    P.ig2 = el("stop", { offset: 1 }, irisGrad);
    const eyeClip = el("clipPath", { id: `${uid}-ec` }, defs);
    el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R - 0.5 }, eyeClip);
    const mouthClip = el("clipPath", { id: `${uid}-mc` }, defs);
    P.mouthClipPath = el("path", { d: "" }, mouthClip);
    const badgeClip = el("clipPath", { id: `${uid}-bc` }, defs);
    el("circle", { cx: 0, cy: 0, r: 11.2 }, badgeClip);
    const headClip = el("clipPath", { id: `${uid}-hc` }, defs);
    el("path", { d: HEAD_D }, headClip);
    const torsoClip = el("clipPath", { id: `${uid}-tc` }, defs);
    el("path", { d: TORSO_D }, torsoClip);
    const tailClip = el("clipPath", { id: `${uid}-tl` }, defs);
    P.tailClipPath = el("path", { d: "" }, tailClip);

    this.shadow = el("ellipse", { cx: 0, cy: GROUND + 3, rx: 34 * this.s, ry: 7, fill: "#3b2210", opacity: 0.22 }, layers.shadow);

    // ---------- back root
    const rb = g(layers.back);
    this.roots.push(rb);
    P.rootB = rb;

    // far arm (behind the body)
    const farArm = g(rb);
    P.faUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18 }, farArm);
    P.faFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 16.5 }, farArm);
    P.faU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 12.6 }, farArm);
    P.faF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 11.2 }, farArm);
    P.faHand = this.buildHand(farArm, true);

    // tail: outline, fill, tabby rings (clipped to the tail) and a few hairs when it's puffed
    const tail = g(rb);
    P.tailO = el("path", { "stroke-width": 5.4, "stroke-linejoin": "round" }, tail);
    P.tailF = el("path", {}, tail);
    P.tailRings = el("path", { fill: "none", "stroke-width": 3.6, "stroke-linecap": "round", "clip-path": `url(#${uid}-tl)` }, tail);
    P.tailTip = el("path", { "clip-path": `url(#${uid}-tl)` }, tail);

    // far leg
    const farLeg = g(rb);
    P.flTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 23 }, farLeg);
    P.flSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 19.5 }, farLeg);
    P.flT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 17.6 }, farLeg);
    P.flS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14 }, farLeg);
    P.flFoot = this.buildFoot(farLeg, true);

    // torso
    const torso = g(rb);
    P.torso = torso;
    P.body = el("path", { d: TORSO_D, "stroke-width": 5.5, "stroke-linejoin": "round", fill: `url(#${uid}-bg)`, "paint-order": "stroke" }, torso);
    const fur = g(torso, { "clip-path": `url(#${uid}-tc)` });
    P.chest = el("path", { d: CHEST_D }, fur);
    const jg = el("linearGradient", { id: `${uid}-jg`, x1: 0, y1: -50, x2: 0, y2: 12, gradientUnits: "userSpaceOnUse" }, defs);
    el("stop", { offset: 0, "stop-color": teamColor }, jg);
    el("stop", { offset: 1, "stop-color": teamDark }, jg);
    const jersey = g(torso, { "clip-path": `url(#${uid}-tc)` });
    el("path", { d: "M-40-41Q-14-47 -6-44Q6-30 22-45Q30-47 44-40L44 30L-40 30Z", fill: `url(#${uid}-jg)` }, jersey);
    el("path", { d: "M-34-36C-32-18-30-4-24 8", fill: "none", stroke: "#ffffff", "stroke-width": 4.5, opacity: 0.85 }, jersey);
    el("path", { d: "M-40 0L44 0", fill: "none", stroke: teamDark, "stroke-width": 7, opacity: 0.9 }, jersey);
    el("path", { d: "M-40-3.5L44-3.5", fill: "none", stroke: "#ffffff", "stroke-width": 1.8, opacity: 0.55 }, jersey);
    el("path", { d: "M-6-44Q6-30 22-45", fill: "none", stroke: "#ffffff", "stroke-width": 3.2, "stroke-linecap": "round" }, jersey);
    el("path", { d: "M-24-44Q-4-48 30-40", fill: "none", stroke: "#ffffff", "stroke-width": 1.6, opacity: 0.35 }, jersey);
    P.jerseyOutline = el("path", { d: TORSO_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, torso);
    // the ruff spilling over the collar
    P.tuft = el("path", { d: TUFT_D, "stroke-width": 2.2, "stroke-linejoin": "round" }, torso);
    P.rim = el("path", { d: "M-28-18C-30-32-25-45-15-52", fill: "none", stroke: "#fff6dc", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.35 }, torso);
    // chest badge
    const badge = g(torso, { transform: "translate(15 -21)" });
    el("circle", { r: 14.2, fill: "#2a1a10", opacity: 0.25, cy: 1.8 }, badge);
    P.badgeRing = el("circle", { r: 13.8, fill: "#fffaf0", "stroke-width": 2.6 }, badge);
    P.badgeImg = el("image", { x: -11.2, y: -11.2, width: 22.4, height: 22.4, "clip-path": `url(#${uid}-bc)`, preserveAspectRatio: "xMidYMid slice" }, badge);
    if (this.o.image) P.badgeImg.setAttribute("href", this.o.image);
    el("path", { d: "M-8-7A11 11 0 0 1 5-10.5", fill: "none", stroke: "#fff", "stroke-width": 2.2, "stroke-linecap": "round", opacity: 0.7 }, badge);
    P.mudTorso = g(torso, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[8, -6, 12, 8], [-10, 2, 9, 6], [16, -18, 6, 5], [-16, -16, 5, 4], [2, 8, 8, 4]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudTorso);
    el("path", { d: "M14-6q2 8 0 12M-6 4q1.5 6 0 9", stroke: "#5b3a1f", "stroke-width": 3.4, "stroke-linecap": "round", fill: "none" }, P.mudTorso);

    // head
    P.head = g(torso);
    // a cat's head is big and round next to its body
    const head = g(P.head, { transform: "translate(-1 2) scale(1.13)" });
    // far ear, behind the skull
    P.farEar = g(head);
    P.farEarO = el("path", { d: EAR_D, "stroke-width": 4.6, "stroke-linejoin": "round" }, P.farEar);
    P.farEarIn = el("path", { d: EAR_IN_D }, P.farEar);
    // head silhouette: outline pass, then fill pass, for one clean contour
    P.headO = el("path", { d: HEAD_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, head);
    P.headF = el("path", { d: HEAD_D, fill: `url(#${uid}-hg)` }, head);
    const headFur = g(head, { "clip-path": `url(#${uid}-hc)` });
    P.patchA = el("path", { d: PATCH_A_D, opacity: 0 }, headFur);
    P.patchB = el("path", { d: PATCH_B_D, opacity: 0 }, headFur);
    P.mask = el("path", { d: MASK_D, opacity: 0 }, headFur);
    P.muzzle = el("path", { d: MUZZLE_D }, headFur);
    P.stripesHead = el("path", { d: TABBY_D, fill: "none", "stroke-width": 3.2, "stroke-linecap": "round", opacity: 0 }, headFur);
    P.jawShade = el("path", { d: "M-4 2C8 6 22 4 34-6", fill: "none", "stroke-width": 2, opacity: 0.2, "stroke-linecap": "round" }, headFur);
    P.ruff = el("path", { d: RUFF_D, "stroke-width": 2, "stroke-linejoin": "round" }, head);
    P.cheek = el("ellipse", { cx: 31, cy: -15, rx: 7, ry: 5, opacity: 0.4 }, head);
    P.blush = el("ellipse", { cx: 29, cy: -17, rx: 6.2, ry: 3.6, fill: "#ff6b81", opacity: 0 }, head);
    // whisker pad dots
    for (const [cx, cy] of [[38.6, -19.6], [42, -19.2], [39.6, -16.4]] as const) el("circle", { cx, cy, r: 0.9, fill: "#2a1a10", opacity: 0.4 }, head);
    // mouth
    const mouth = g(head);
    P.mouthIn = el("path", { fill: "#4a1416" }, mouth);
    const mclip = g(mouth, { "clip-path": `url(#${uid}-mc)` });
    P.tongue = el("ellipse", { cx: 42, cy: -10, rx: 6, ry: 3, fill: "#ff8fa3" }, mclip);
    P.fangs = el("path", { d: "", fill: "#fffdf6", stroke: "#2a1a10", "stroke-width": 0.9, opacity: 0 }, mouth);
    P.lipUp = el("path", { fill: "none", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" }, mouth);
    P.lipLo = el("path", { fill: "none", "stroke-width": 2.3, "stroke-linecap": "round" }, mouth);
    P.blep = el("path", { fill: "#ff8fa3", stroke: "#2a1a10", "stroke-width": 1.8, "stroke-linejoin": "round", opacity: 0 }, head);
    // nose
    P.nose = el("path", { d: NOSE_D, "stroke-width": 1.6, "stroke-linejoin": "round" }, head);
    el("ellipse", { cx: 46.4, cy: -25.6, rx: 1.7, ry: 0.85, fill: "#fff", opacity: 0.5 }, head);
    // whiskers, out past the muzzle
    P.whiskers = g(head);
    P.whiskerLines = el("path", { d: "M42-20.6L64-26.4M43-18.6L66-18.8M42-16.6L63-11", fill: "none", "stroke-width": 1.5, "stroke-linecap": "round" }, P.whiskers);
    // near eye
    const eye = g(head);
    P.eyeIn = g(eye);
    P.white = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R, fill: "#fffdf7", stroke: "#2a1a10", "stroke-width": 2.2 }, P.eyeIn);
    P.iris = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R * 0.86, fill: `url(#${uid}-ig)`, "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.pupil = el("ellipse", { cx: EYE[0], cy: EYE[1], rx: 2, ry: 8, fill: "#120806", "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.hl1 = el("circle", { r: 2.9, fill: "#fff" }, P.eyeIn);
    P.hl2 = el("circle", { r: 1.3, fill: "#fff", opacity: 0.85 }, P.eyeIn);
    P.lidLo = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lid = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lidLine = el("path", { fill: "none", "stroke-width": 2.6, "stroke-linecap": "round", "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.happy = el("path", { d: `M${EYE[0] - 8} ${EYE[1] + 3}Q${EYE[0]} ${EYE[1] - 8} ${EYE[0] + 8} ${EYE[1] + 3}`, fill: "none", "stroke-width": 4, "stroke-linecap": "round", opacity: 0 }, eye);
    // a cat's brow is a faint line of fur: it only shows when the cat frowns or worries
    const browClip = g(head, { "clip-path": `url(#${uid}-hc)` });
    P.brow = el("path", { d: `M${EYE[0] - 8} ${EYE[1] - EYE_R - 3}Q${EYE[0] + 1} ${EYE[1] - EYE_R - 6} ${EYE[0] + 9} ${EYE[1] - EYE_R - 3}`, fill: "none", "stroke-width": 3.6, "stroke-linecap": "round" }, browClip);
    // near ear, over the skull
    P.nearEar = g(head);
    P.nearEarO = el("path", { d: EAR_D, "stroke-width": 4.8, "stroke-linejoin": "round" }, P.nearEar);
    P.nearEarIn = el("path", { d: EAR_IN_D }, P.nearEar);
    P.earTuft = el("path", { d: "M-3 2L-1-8M1 2L2-6M4 2L4-5", fill: "none", "stroke-width": 1.4, "stroke-linecap": "round", opacity: 0.55 }, P.nearEar);
    P.tear = el("path", { d: "M0-6C2.6-2 3.6 0 3.6 1.6a3.6 3.6 0 0 1-7.2 0C-3.6 0-2.6-2 0-6Z", fill: "#8fdcff", stroke: "#2a6f9c", "stroke-width": 1.4, opacity: 0 }, head);
    P.shine = el("ellipse", { cx: 15, cy: -49, rx: 8, ry: 3.2, fill: "#fff", opacity: 0.25, transform: "rotate(-14 15 -49)" }, head);
    P.mudHead = g(head, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[38, -8, 8, 5], [26, -4, 7, 4], [-6, -10, 7, 5], [44, -18, 4, 3]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudHead);
    el("path", { d: "M38-4q1 6-1 9", stroke: "#5b3a1f", "stroke-width": 3, "stroke-linecap": "round", fill: "none" }, P.mudHead);

    // near leg (in front of the body)
    const nearLeg = g(rb);
    P.nlTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 24 }, nearLeg);
    P.nlSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 20.5 }, nearLeg);
    P.nlT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.6 }, nearLeg);
    P.nlS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 15 }, nearLeg);
    P.nlFoot = this.buildFoot(nearLeg, false);
    P.mudLeg = el("path", { fill: "none", stroke: "#5b3a1f", "stroke-width": 15, "stroke-linecap": "round", opacity: 0 }, nearLeg);

    // ---------- front root (above the rope): near arm
    const rf = g(layers.front);
    this.roots.push(rf);
    P.rootF = rf;
    P.naUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.5 }, rf);
    P.naFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 17 }, rf);
    P.naU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 13.1 }, rf);
    P.naF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 11.7 }, rf);
    P.naHighlight = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 2, stroke: "#fff", opacity: 0.3 }, rf);
    P.wristO = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 17, stroke: "#2a1a10" }, rf);
    P.wrist = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 13, stroke: teamColor }, rf);
    P.wristHi = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 2.2, stroke: "#ffffff", opacity: 0.6 }, rf);
    P.naHand = this.buildHand(rf, false);

    this.buildLabel(layers.label);
    this.applyPalette();
  }

  /** A front paw: a neat round mitt with four toe beans that curl over the rope. */
  protected override buildHand(parent: SVGGElement, far: boolean) {
    const h = g(parent);
    const fingers: SVGPathElement[] = [];
    const pads: SVGCircleElement[] = [];
    for (let i = 0; i < 4; i++) fingers.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 5.8 : 6.4 }, h));
    const palm = el("ellipse", { rx: 8.6, ry: 7.8, "stroke-width": 2.5 }, h);
    for (let i = 0; i < 4; i++) pads.push(el("circle", { r: far ? 3.7 : 4.2, "stroke-width": 1.8 }, h));
    Object.assign(h, { _pads: pads, _fingers: fingers, _palm: palm });
    return h;
  }

  /** A hind paw: a dainty rounded foot with three toe beans. */
  protected override buildFoot(parent: SVGGElement, far: boolean) {
    const f = g(parent);
    const toes: SVGPathElement[] = [];
    const pads: SVGCircleElement[] = [];
    for (let i = 0; i < 3; i++) toes.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 6.4 : 7 }, f));
    const base = el("path", { d: "M-8-4C-9-10-3-13 6-13C14-13 20-9.5 21-4C22 1 17 2.6 9 2.6C0 2.6-7 2-8-4Z", "stroke-width": 2.5 }, f);
    for (let i = 0; i < 3; i++) pads.push(el("circle", { r: far ? 3.9 : 4.5, "stroke-width": 1.8 }, f));
    [
      [11, -8.4, 17.5, -10.2],
      [12, -4.6, 21, -4.6],
      [11, -0.8, 19, 1],
    ].forEach(([x1, y1, x2, y2], i) => {
      set(toes[i], { d: `M${x1} ${y1}L${x2} ${y2}` });
      set(pads[i], { cx: x2, cy: y2 });
    });
    Object.assign(f, { _toes: toes, _pads: pads, _base: base });
    return f;
  }

  protected override applyPalette() {
    const P = this.parts;
    if (!P.body) return;
    const c = this.coat;
    set(P.bg0, { "stop-color": c.skinLight });
    set(P.bg1, { "stop-color": c.skin });
    set(P.bg2, { "stop-color": c.skinShade });
    set(P.hg0, { "stop-color": c.skinLight });
    set(P.hg1, { "stop-color": c.skin });
    set(P.hg2, { "stop-color": c.skinShade });
    set(P.ig0, { "stop-color": tint(c.iris, 0.35) });
    set(P.ig1, { "stop-color": c.iris });
    set(P.ig2, { "stop-color": shade(c.iris, 0.4) });
    for (const k of ["body", "jerseyOutline", "headO", "lidLine", "happy", "lipUp", "lipLo", "jawShade", "badgeRing"]) set(P[k], { stroke: c.outline });
    set(P.chest, { fill: c.belly });
    set(P.tuft, { fill: c.belly, stroke: c.outline });
    set(P.muzzle, { fill: c.belly });
    set(P.ruff, { fill: c.belly, stroke: c.outline });
    // markings
    set(P.stripesHead, { stroke: c.stripes ?? c.spots, opacity: c.stripes ? 0.85 : 0 });
    set(P.mask, { fill: c.points ?? c.spots, opacity: c.points ? 0.82 : 0 });
    set(P.patchA, { fill: c.patch?.[0] ?? c.spots, opacity: c.patch ? 1 : 0 });
    set(P.patchB, { fill: c.patch?.[1] ?? c.spots, opacity: c.patch ? 1 : 0 });
    const ear = c.points ?? (c.patch ? c.patch[0] : c.skin);
    set(P.nearEarO, { fill: ear, stroke: c.outline });
    set(P.farEarO, { fill: shade(ear, 0.2), stroke: c.outline });
    set(P.nearEarIn, { fill: c.points ? shade(c.points, 0.15) : c.pad });
    set(P.farEarIn, { fill: shade(c.points ?? c.pad, 0.25) });
    set(P.earTuft, { stroke: c.belly });
    set(P.nose, { fill: c.nose, stroke: c.outline });
    set(P.whiskerLines, { stroke: c.whisker });
    set(P.lid, { fill: c.points ?? c.skin });
    set(P.lidLo, { fill: c.skinLight });
    set(P.brow, { stroke: c.stripes ?? c.skinShade });
    set(P.cheek, { fill: c.skinLight });
    // the tail: a Siamese's is dark, a tabby's ringed, a calico's ginger with a dark tip
    const tailFill = c.points ?? (c.patch ? c.patch[0] : c.skin);
    set(P.tailO, { fill: c.outline, stroke: c.outline });
    set(P.tailF, { fill: tailFill });
    set(P.tailRings, { stroke: c.stripes ?? c.spots, opacity: c.stripes ? 0.85 : 0 });
    set(P.tailTip, { fill: c.patch ? c.patch[1] : (c.stripes ?? tailFill), opacity: c.patch || c.stripes ? 1 : 0 });
    // limbs: a Siamese's legs are its points
    const limb = c.points ?? c.skin;
    for (const k of ["faUO", "faFO", "flTO", "flSO", "nlTO", "nlSO", "naUO", "naFO"]) set(P[k], { stroke: c.outline });
    for (const k of ["faU", "faF", "flT", "flS"]) set(P[k], { stroke: shade(limb, 0.14) });
    for (const k of ["nlT", "nlS", "naU", "naF"]) set(P[k], { stroke: limb });
    this.paintHand(P.faHand as SVGGElement, true);
    this.paintHand(P.naHand as SVGGElement, false);
    this.paintFoot(P.flFoot as SVGGElement, true);
    this.paintFoot(P.nlFoot as SVGGElement, false);
  }

  /** Paws: a tuxedo's are white, a Siamese's dark; the beans pink or dark to match. */
  private pawColor(far: boolean) {
    const c = this.coat;
    const base = c.paws ?? c.points ?? c.skin;
    return far ? shade(base, 0.14) : base;
  }
  protected override paintHand(h: SVGGElement, far: boolean) {
    const c = this.coat;
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[]; _palm: SVGEllipseElement };
    const paw = this.pawColor(far);
    set(x._palm, { fill: paw, stroke: c.outline });
    for (const f of x._fingers) set(f, { stroke: paw });
    for (const p of x._pads) set(p, { fill: far ? shade(c.pad, 0.12) : c.pad, stroke: c.outline });
  }
  protected override paintFoot(f: SVGGElement, far: boolean) {
    const c = this.coat;
    const x = f as unknown as { _toes: SVGPathElement[]; _pads: SVGCircleElement[]; _base: SVGPathElement };
    const paw = this.pawColor(far);
    set(x._base, { fill: paw, stroke: c.outline });
    for (const t of x._toes) set(t, { stroke: paw });
    for (const p of x._pads) set(p, { fill: far ? shade(c.pad, 0.12) : c.pad, stroke: c.outline });
  }

  /** Toe beans sit close to the mitt: curled over the rope when gripping, spread a little when open. */
  protected override poseHand(h: SVGGElement, jx: number, jy: number, ex: number, ey: number, grip: boolean, open: boolean) {
    const ang = Math.atan2(ey - jy, ex - jx) * DEG;
    set(h, { transform: `translate(${f1(ex)} ${f1(ey)}) rotate(${f1(ang)})` });
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[] };
    const spread = open ? 1 : grip ? 0 : 0.45;
    for (let i = 0; i < 4; i++) {
      const a = (-0.95 + i * 0.62) * (0.5 + spread * 0.5);
      const len = grip ? 5.4 : 6.8 + spread * 2;
      const px = grip ? 4.6 + Math.cos(a) * 2.2 : Math.cos(a) * len;
      const py = grip ? 1.4 + i * 2.5 - 2.4 : Math.sin(a) * len;
      set(x._fingers[i], { d: `M0 0L${f1(px)} ${f1(py)}` });
      set(x._pads[i], { cx: f1(px), cy: f1(py) });
    }
  }

  // ------------------------------------------------------------------ tail and ears
  /** Called every frame by the rig: the tail swishes with the mood, and the ears perk up or flatten. */
  protected override renderTail(t: number, dt: number, lean: number, groundY: number, m: GeckoMode) {
    if (!(dt > 0)) dt = 1 / 60;
    this.moveEars(dt, m);
    const P = this.parts;
    const s = this.s;
    const emo = this.emotion;
    const happy = m === "celebrate" || emo === "joy" ? 1 : emo === "confident" ? 0.7 : 0;
    const scared = m === "dragged" || emo === "panic" || emo === "worried";
    const cross = emo === "angry" || emo === "beast";
    const sad = emo === "sad";
    const sitting = m === "sit";
    // a scared cat's tail bottle-brushes
    this.puff = lerp(this.puff, scared ? 1.85 : 1, 1 - Math.exp(-dt * (scared ? 10 : 3)));
    // the swish: slow and proud when pleased, a hard lash when cross, a flick while pulling, still when sad
    const speed = happy ? 3.2 : cross ? 8.5 : scared ? 6 : m === "pull" || m === "ready" ? 4 : sad ? 1 : 2.4;
    const amp = happy ? 9 : cross ? 26 : scared ? 7 : sad ? 3 : m === "pull" || m === "ready" ? 12 : 10;
    this.swish += dt * speed;
    // carriage: up with a hook when pleased or scared, out behind while pulling, low when sad, round the feet sitting
    let ang = (happy ? 238 : scared ? 230 : cross ? 196 : sad ? 160 : sitting ? 178 : m === "pull" || m === "ready" ? 206 : 226) / DEG;
    ang += (noise1(t * 0.9 + this.phase) * 3) / DEG + (lean / DEG) * 0.3;
    const pts = this.catTail;
    const [bx, by] = rot(-24, -6, (lean / DEG) * 0.4);
    let x = bx;
    let y = by;
    pts[0] = x;
    pts[1] = y;
    const groundLocal = (groundY - this.y) / s;
    for (let i = 1; i <= TAIL_SEGS; i++) {
      const k = i / TAIL_SEGS;
      // an S that travels down the tail, and the tip hooking over when it's held high
      let bend = (Math.sin(this.swish - i * 0.55) * amp * (0.25 + k * 0.75) * 0.11) / DEG;
      if ((happy || scared) && k > 0.62) bend += (happy ? 15 : 9) / DEG;
      if (sitting) bend += 9 / DEG;
      if (sad) bend += 3 / DEG;
      ang += bend;
      x += Math.cos(ang) * TAIL_LEN;
      y += Math.sin(ang) * TAIL_LEN;
      const w = this.tailW2(i);
      if (y > groundLocal - w) y = groundLocal - w;
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    const n = TAIL_SEGS + 1;
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      const dx = pts[i1 * 2] - pts[i0 * 2];
      const dy = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
      const len = Math.hypot(dx, dy) || 1;
      const w = this.tailW2(i);
      left.push(pts[i * 2] - (dy / len) * w, pts[i * 2 + 1] + (dx / len) * w);
      right.push(pts[i * 2] + (dy / len) * w, pts[i * 2 + 1] - (dx / len) * w);
    }
    const end = n - 1;
    const tipX = pts[end * 2] + (pts[end * 2] - pts[(end - 1) * 2]) * 0.6;
    const tipY = pts[end * 2 + 1] + (pts[end * 2 + 1] - pts[(end - 1) * 2 + 1]) * 0.6;
    // a puffed tail's outline goes spiky: a tuft of fur pushed out between every two points
    const bristle = clamp((this.puff - 1.15) / 0.6, 0, 1);
    const edge = (side: number[]) => {
      if (bristle < 0.05) return side;
      const out: number[] = [];
      for (let i = 0; i < n; i++) {
        out.push(side[i * 2], side[i * 2 + 1]);
        if (i === n - 1) break;
        const mx = (pts[i * 2] + pts[(i + 1) * 2]) / 2;
        const my = (pts[i * 2 + 1] + pts[(i + 1) * 2 + 1]) / 2;
        const sx = (side[i * 2] + side[(i + 1) * 2]) / 2;
        const sy = (side[i * 2 + 1] + side[(i + 1) * 2 + 1]) / 2;
        const k = 1 + 0.42 * bristle;
        out.push(mx + (sx - mx) * k, my + (sy - my) * k);
      }
      return out;
    };
    const eL = edge(left);
    const eR = edge(right);
    const poly = [...eL, tipX, tipY];
    for (let i = eR.length / 2 - 1; i >= 0; i--) poly.push(eR[i * 2], eR[i * 2 + 1]);
    const d = smoothPath(poly, poly.length / 2, true, bristle > 0.05 ? 0.5 : 0.9);
    set(P.tailO, { d });
    set(P.tailF, { d });
    set(P.tailClipPath, { d });
    // the tip: a calico's dark end, a tabby's dark tip
    const k0 = 8;
    const tip = [...left.slice(k0 * 2), tipX, tipY];
    for (let i = n - 1; i >= k0; i--) tip.push(right[i * 2], right[i * 2 + 1]);
    set(P.tailTip, { d: smoothPath(tip, tip.length / 2, true, 0.9) });
    // tabby rings: across the tail every other segment
    let rd = "";
    for (const i of [2, 4, 6]) rd += `M${f1(left[i * 2])} ${f1(left[i * 2 + 1])}L${f1(right[i * 2])} ${f1(right[i * 2 + 1])}`;
    set(P.tailRings, { d: rd });
  }

  /** Slim and long, a touch thicker at the root; fat and fluffy when it's puffed. */
  private tailW2(i: number) {
    const k = i / TAIL_SEGS;
    return (4.6 - k * 1.1 - k ** 6 * 1.2) * this.puff;
  }

  /** Ears: flattened back when cross or scared, laid back a little while pulling, perked when pleased, and the odd
   *  twitch while idle. */
  private moveEars(dt: number, m: GeckoMode) {
    const E = this.earS;
    const P = this.parts;
    const emo = this.emotion;
    const flat = m === "dragged" || emo === "panic" || emo === "angry" || emo === "worried" || emo === "sad";
    const target = flat ? -36 : emo === "strain" || emo === "beast" || m === "pull" ? -14 : emo === "joy" || m === "celebrate" || emo === "confident" ? 6 : 0;
    E.nextTwitch -= dt;
    if (E.nextTwitch <= 0) {
      E.twitch = 1;
      E.nextTwitch = 2.5 + this.rand() * 4.5;
    }
    E.twitch = Math.max(0, E.twitch - dt * 6);
    const twitch = Math.sin(E.twitch * Math.PI) * 16;
    for (const k of ["n", "f"] as const) {
      const v = k === "n" ? "nv" : "fv";
      const acc = (target + (k === "n" ? twitch : 0) - E[k]) * 260 - E[v] * 22;
      E[v] += acc * dt;
      E[k] = clamp(E[k] + E[v] * dt, -48, 20);
    }
    // flattened ears also squash down and out
    const sq = clamp(-E.n / 36, 0, 1);
    set(P.nearEar, { transform: `translate(${EAR_N[0]} ${EAR_N[1]}) rotate(${f1(12 + E.n)}) scale(1 ${f2(1 - sq * 0.22)})` });
    set(P.farEar, { transform: `translate(${EAR_F[0]} ${EAR_F[1]}) rotate(${f1(-8 + E.f)}) scale(0.94 ${f2(0.94 - clamp(-E.f / 36, 0, 1) * 0.2)})` });
  }

  // ------------------------------------------------------------------ face
  protected override renderFace(blinkAmt: number) {
    const P = this.parts;
    const F = this.face;
    const [ex, ey] = EYE;
    const R = EYE_R;
    // a cat's eye is nearly all iris; the slit opens round with surprise or fright, and narrows in the sun
    const ix = ex + F.lookX * 2.4;
    const iy = ey + F.lookY * 2.2;
    set(P.iris, { cx: f1(ix), cy: f1(iy) });
    const pw = clamp(F.pupilW, 0.12, 1);
    set(P.pupil, { cx: f1(ix + F.lookX * 0.4), cy: f1(iy), rx: f1((1.3 + pw * 5.6) * F.pupilScale), ry: f1((6.8 + pw * 0.6) * Math.min(1.15, F.pupilScale + 0.1)) });
    set(P.hl1, { cx: f1(ix - 3), cy: f1(iy - 3.6) });
    set(P.hl2, { cx: f1(ix + 2.8), cy: f1(iy + 3) });
    // upper lid: closes for blinks and moods, slants angry or sad
    const lt = clamp(Math.max(F.lidTop, blinkAmt), 0, 1);
    const k = F.lidAngle * 0.72;
    const y0 = ey - R + 2 * R * lt;
    const xa = ex - R - 3;
    const xb = ex + R + 3;
    const ya = y0 + k * (xa - ex);
    const yb = y0 + k * (xb - ex);
    const sag = 2.2 * (1 - lt);
    set(P.lid, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}L${f1(xb)} ${f1(ey - R - 8)}L${f1(xa)} ${f1(ey - R - 8)}Z` });
    set(P.lidLine, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}`, opacity: lt > 0.04 ? 1 : 0 });
    const lb = F.lidBottom;
    const yl = ey + R - 2 * R * lb * 0.62;
    set(P.lidLo, { d: `M${f1(xa)} ${f1(ey + R + 6)}L${f1(xa)} ${f1(yl + 2)}Q${f1(ex)} ${f1(yl - 4 * lb)} ${f1(xb)} ${f1(yl + 2)}L${f1(xb)} ${f1(ey + R + 6)}Z` });
    set(P.eyeIn, { opacity: f2(1 - F.happy) });
    set(P.happy, { opacity: f2(F.happy) });
    set(P.brow, { transform: `translate(0 ${f1(F.browY * 2.6)}) rotate(${f1(F.brow * 20)} ${ex} ${ey - R - 5})`, opacity: f2(clamp(0.18 + Math.abs(F.brow) * 0.7 + Math.max(0, F.browY) * 0.3, 0, 0.9)) });
    // tear
    const tc = ((this.phase * 0.37 + performance.now() / 1000) % 1.3) / 1.3;
    set(P.tear, { transform: `translate(${f1(ex - 4 - tc * 3)} ${f1(ey + R + 2 + tc * 22)}) scale(${f1(0.9 + tc * 0.3)})`, opacity: f2(F.tear * (tc < 0.85 ? 1 : (1 - tc) / 0.15)) });
    // mouth: the little line down from the nose, then the "w" back to the corner; the jaw drops to open it
    const sm = F.smile;
    const op = F.open;
    const Px = 47;
    const Py = -19.2;
    const Cx = 38.5 - sm * 1.2;
    const Cy = -15.4 - sm * 3.6 + Math.max(0, -sm) * 2.2;
    const upC = [43, -15.6 + sm * 1.6 - op * 1.2];
    const Jx = 45;
    const Jy = -15.8 + op * 11;
    const loC = [40, -12.5 + op * 13.5];
    set(P.lipUp, { d: `M47 -22.3L${Px} ${Py}Q${f1(upC[0])} ${f1(upC[1])} ${f1(Cx)} ${f1(Cy)}` });
    const interior = `M${Px} ${Py}Q${f1(upC[0])} ${f1(upC[1])} ${f1(Cx)} ${f1(Cy)}Q${f1(loC[0])} ${f1(loC[1])} ${f1(Jx)} ${f1(Jy)}Z`;
    const isOpen = op > 0.04;
    set(P.mouthIn, { d: interior, opacity: isOpen ? 1 : 0 });
    set(P.mouthClipPath, { d: interior });
    set(P.lipLo, { d: `M${f1(Cx)} ${f1(Cy)}Q${f1(loC[0])} ${f1(loC[1])} ${f1(Jx)} ${f1(Jy)}`, opacity: isOpen ? 1 : 0 });
    set(P.tongue, { cy: f1(-12 + op * 9), rx: f1(5 + F.tongue * 2), ry: f1(2.4 + op * 3), opacity: f2(Math.min(1, F.tongue * 1.4 + op * 0.6)) });
    // a pleased cat's "blep": just the tip of the tongue, under a closed mouth
    const blep = clamp((F.tongue - 0.35) / 0.65, 0, 1) * (1 - clamp(op / 0.25, 0, 1));
    set(P.blep, { d: `M43.6 ${f1(Py + 0.6)}C43.4 ${f1(Py + 3 + blep * 3)} 47 ${f1(Py + 3.6 + blep * 3)} 47 ${f1(Py + 0.6)}Z`, opacity: blep > 0.05 ? 1 : 0 });
    // fangs: two small points at the front of the upper jaw when it opens or bares its teeth
    const fang = F.teeth > 0.3 || op > 0.18;
    set(P.fangs, { d: `M44.8 ${f1(upC[1] + 3)}l1 3.6l1-3.6ZM39.8 ${f1(upC[1] + 2.4)}l0.9 3.2l0.9-3.2Z`, opacity: fang ? 1 : 0 });
    // whiskers lift with a smile and spread when the mouth opens
    set(P.whiskers, { transform: `rotate(${f1(-sm * 5 + op * 6 - F.brow * 3)} 42 -18)` });
    set(P.cheek, { rx: f1(7 + F.puff * 2.6), ry: f1(5 + F.puff * 2), opacity: f2(0.36 + F.puff * 0.35) });
    set(P.blush, { opacity: f2(F.blush * 0.55) });
  }
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** A hex colour darkened toward black by `k` (0–1). */
function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}
/** A hex colour lightened toward white by `k` (0–1). */
function tint(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * k).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}
