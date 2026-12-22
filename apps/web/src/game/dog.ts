// The dog: the gecko's rig (skeleton, IK, footwork, poses and face rig) drawn as an upright cartoon dog.
// A domed head with a short muzzle, a big glossy nose and floppy ears that swing on a spring; round eyes with
// whites, brows and a muzzle mouth that bares teeth or lolls a tongue; a fluffy chest, toe-bean paws and a
// bushy tail that wags with its mood. Each dog wears a real coat (golden, chocolate, black and tan…) chosen by its
// token's hue, and the token itself on its chest badge. Each dog gets a marking (eye patch, dark ears, saddle or none)
// from its seed.
// Local space as the gecko: faces +x, y down, origin at the pelvis; the head is authored around the neck joint.
import { Gecko, GROUND, type GeckoMode } from "./gecko";
import { el, g, set, nextId } from "./svg";
import { clamp, lerp, noise1, rot, f1, smoothPath, DEG } from "./math";
import type { GeckoPalette } from "./palette";

type Coat = Omit<GeckoPalette, "hue">;
/** Real dog coats. Markings (patches, eye patch, dark ears) use `spots`. */
const COATS: Record<string, Coat> = {
  golden: { skin: "#e3a650", skinLight: "#f3c97c", skinShade: "#bb7b2d", belly: "#fcebcb", spots: "#8c5521", outline: "#3a2410" },
  chocolate: { skin: "#8e5c3d", skinLight: "#ab7752", skinShade: "#6b4028", belly: "#ead0b3", spots: "#4a2a19", outline: "#2a1608" },
  cream: { skin: "#efd9ad", skinLight: "#fbeed2", skinShade: "#d0b17f", belly: "#fffaf0", spots: "#b38750", outline: "#3d2c18" },
  blackTan: { skin: "#433a37", skinLight: "#5e5350", skinShade: "#2b2423", belly: "#d99d5f", spots: "#1b1515", outline: "#120c0b" },
  beagle: { skin: "#f6eee2", skinLight: "#fffbf4", skinShade: "#dacdb7", belly: "#ffffff", spots: "#a2643a", outline: "#3a2a1c" },
  grey: { skin: "#939eaa", skinLight: "#b8c2cc", skinShade: "#6f7a86", belly: "#e8edf2", spots: "#4b545e", outline: "#1e242b" },
  rust: { skin: "#c46532", skinLight: "#de8753", skinShade: "#97461d", belly: "#f7ddc6", spots: "#6f3013", outline: "#2e140a" },
  fawn: { skin: "#d2a679", skinLight: "#e6c59f", skinShade: "#ac7d50", belly: "#f8e9d7", spots: "#6c4b2d", outline: "#33220f" },
  spotted: { skin: "#f3eee6", skinLight: "#fffbf4", skinShade: "#d6ccbe", belly: "#ffffff", spots: "#2c2624", outline: "#221d1b" },
};
/** A coat for each token, from its logo's hue, so a team of five still tells apart and stays the same dog. */
function coatFor(h: number): Coat {
  const hue = ((h % 360) + 360) % 360;
  if (hue < 18) return COATS.rust;
  if (hue < 40) return COATS.golden;
  if (hue < 62) return COATS.cream;
  if (hue < 110) return COATS.fawn;
  if (hue < 170) return COATS.chocolate;
  if (hue < 215) return COATS.grey;
  // blue and purple are crypto's favourite colours: split them so a team isn't all black and tan
  if (hue < 250) return COATS.blackTan;
  if (hue < 285) return COATS.spotted;
  if (hue < 330) return COATS.beagle;
  return COATS.rust;
}

/** The dog's palette for a token: a real coat, picked by the token's hue. */
export function furPalette(p: GeckoPalette): GeckoPalette {
  return { hue: p.hue, ...coatFor(p.hue) };
}

// --- head (neck joint at the origin)
const EYE: [number, number] = [23, -29.5];
const EYE_R = 11.2;
const HEAD_D = "M-8 2C-17-12-15-37 4-45C16-52 33-47 35-34C40-32 46-31 52-30C60-29 63-21 59-14C56-8 48-5 40-4C31-3 22 2 12 4C4 6-4 6-8 2Z";
const MUZZLE_D = "M32-31C40-30 50-29 56-25C60-19 58-12 51-8C44-5 36-6 30-10C25-16 26-26 32-31Z";
const NOSE_D = "M48-28C51-32 59-32 62-27C64-23 61-19 56-19C51-19 47-22 47-25C47-26 47-27 48-28Z";
const CHEEK_TUFT_D = "M8-12C10-6 14-3 18-2L15 1L20 1L17 4C12 4 7 1 4-3C2-6 4-10 8-12Z";
const EAR_D = "M-3-1C7-2 13 9 13 23C13 35 7 43 0 44C-7 44-13 35-12 23C-11 10-8 0-3-1Z";
const EAR_N: [number, number] = [2, -41];
const EAR_F: [number, number] = [-4, -42];
const PATCH_D = "M12-34C14-43 28-45 33-37C37-30 33-21 25-19C17-18 10-26 12-34Z";
// --- body (pelvis at the origin)
const TORSO_D = "M-26 6C-38-10-35-38-18-53C-8-62 12-62 22-51C35-39 38-12 28 5C18 18-16 20-26 6Z";
const CHEST_D = "M4-49C16-50 26-44 29-34C31-24 26-14 18-12C10-11 3-20 2-31C1-39 1-46 4-49Z";
const TUFT_D = "M-2-46C4-44 10-44 16-46L20-41L16-40L19-35L14-36L15-31L10-34L8-29L5-34L1-31Z";
const SADDLE_D = "M-30-14C-33-28-26-44-14-50C-10-40-12-26-20-14C-23-10-28-9-30-14Z";
// --- tail
const TAIL_SEGS = 7;
const TAIL_LEN = 9;

export class Dog extends Gecko {
  // Set while the base constructor builds the dog, so `declare`d: a field initialiser would wipe them.
  declare private ear: { n: number; nv: number; f: number; fv: number; prevY: number };
  declare private wag: number;
  declare private marking: number;
  declare private dogTail: Float64Array;

  // ------------------------------------------------------------------ build
  protected override build() {
    const { layers, defs, teamColor, teamDark } = this.o;
    const P = this.parts;
    const uid = nextId("dg");
    this.ear = { n: 0, nv: 0, f: 0, fv: 0, prevY: this.y };
    this.wag = this.rand() * 10;
    this.marking = Math.floor(this.rand() * 4);
    this.dogTail = new Float64Array((TAIL_SEGS + 1) * 2);

    const bodyGrad = el("linearGradient", { id: `${uid}-bg`, x1: 0, y1: -70, x2: 0, y2: 16, gradientUnits: "userSpaceOnUse" }, defs);
    P.bg0 = el("stop", { offset: 0 }, bodyGrad);
    P.bg1 = el("stop", { offset: 0.55 }, bodyGrad);
    P.bg2 = el("stop", { offset: 1 }, bodyGrad);
    const headGrad = el("linearGradient", { id: `${uid}-hg`, x1: 8, y1: -52, x2: 26, y2: 8, gradientUnits: "userSpaceOnUse" }, defs);
    P.hg0 = el("stop", { offset: 0 }, headGrad);
    P.hg1 = el("stop", { offset: 0.5 }, headGrad);
    P.hg2 = el("stop", { offset: 1 }, headGrad);
    const irisGrad = el("radialGradient", { id: `${uid}-ig`, cx: 0.4, cy: 0.35, r: 0.7 }, defs);
    el("stop", { offset: 0, "stop-color": "#9a5a2c" }, irisGrad);
    el("stop", { offset: 0.6, "stop-color": "#5e3216" }, irisGrad);
    el("stop", { offset: 1, "stop-color": "#2e170a" }, irisGrad);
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

    this.shadow = el("ellipse", { cx: 0, cy: GROUND + 3, rx: 36 * this.s, ry: 7, fill: "#3b2210", opacity: 0.22 }, layers.shadow);

    // ---------- back root
    const rb = g(layers.back);
    this.roots.push(rb);
    P.rootB = rb;

    // far arm (behind the body)
    const farArm = g(rb);
    P.faUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 19.5 }, farArm);
    P.faFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18 }, farArm);
    P.faU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14 }, farArm);
    P.faF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 12.5 }, farArm);
    P.faHand = this.buildHand(farArm, true);

    // tail
    const tail = g(rb);
    P.tailO = el("path", { "stroke-width": 6, "stroke-linejoin": "round" }, tail);
    P.tailF = el("path", {}, tail);
    P.tailTip = el("path", {}, tail);
    P.tailFur = el("path", { fill: "none", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.5 }, tail);

    // far leg
    const farLeg = g(rb);
    P.flTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 25 }, farLeg);
    P.flSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 21 }, farLeg);
    P.flT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 19.5 }, farLeg);
    P.flS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 15.5 }, farLeg);
    P.flFoot = this.buildFoot(farLeg, true);

    // torso
    const torso = g(rb);
    P.torso = torso;
    P.body = el("path", { d: TORSO_D, "stroke-width": 5.5, "stroke-linejoin": "round", fill: `url(#${uid}-bg)`, "paint-order": "stroke" }, torso);
    const fur = g(torso, { "clip-path": `url(#${uid}-tc)` });
    P.saddle = el("path", { d: SADDLE_D, opacity: this.marking === 3 ? 0.9 : 0 }, fur);
    P.chest = el("path", { d: CHEST_D }, fur);
    // team jersey (clipped to the torso), as the gecko's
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
    // fur spilling over the collar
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
    // a dog's head reads best a touch bigger than the gecko's frame (the rig scales the head group itself)
    const head = g(P.head, { transform: "scale(1.08)" });
    // far ear, hanging behind the near one
    P.farEar = el("path", { d: EAR_D, "stroke-width": 4.5, "stroke-linejoin": "round" }, head);
    // head silhouette: outline pass, then fill pass, for one clean contour
    P.headO = el("path", { d: HEAD_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, head);
    P.headF = el("path", { d: HEAD_D, fill: `url(#${uid}-hg)` }, head);
    const headFur = g(head, { "clip-path": `url(#${uid}-hc)` });
    P.patch = el("path", { d: PATCH_D, opacity: this.marking === 1 ? 0.95 : 0 }, headFur);
    P.muzzle = el("path", { d: MUZZLE_D }, headFur);
    P.jawShade = el("path", { d: "M-4 2C8 6 22 4 34-3", fill: "none", "stroke-width": 2, opacity: 0.2, "stroke-linecap": "round" }, headFur);
    P.cheekTuft = el("path", { d: CHEEK_TUFT_D, "stroke-width": 2, "stroke-linejoin": "round" }, head);
    P.cheek = el("ellipse", { cx: 30, cy: -12, rx: 8, ry: 5.5, opacity: 0.45 }, head);
    P.blush = el("ellipse", { cx: 27, cy: -15, rx: 6.5, ry: 3.8, fill: "#ff6b81", opacity: 0 }, head);
    // mouth
    const mouth = g(head);
    P.mouthIn = el("path", { fill: "#4a1416" }, mouth);
    const mclip = g(mouth, { "clip-path": `url(#${uid}-mc)` });
    P.tongue = el("ellipse", { cx: 44, cy: -6, rx: 9, ry: 4, fill: "#ff7b93" }, mclip);
    P.teeth = el("path", { fill: "none", stroke: "#fffdf6", "stroke-linecap": "round" }, mclip);
    P.fang = el("path", { d: "", fill: "#fffdf6", stroke: "#2a1a10", "stroke-width": 1, opacity: 0 }, mouth);
    P.lipUp = el("path", { fill: "none", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" }, mouth);
    P.lipLo = el("path", { fill: "none", "stroke-width": 2.6, "stroke-linecap": "round" }, mouth);
    P.chin = el("path", { fill: "none", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.35 }, mouth);
    P.tongueOut = el("path", { fill: "#ff7b93", "stroke-width": 2.4, "stroke-linejoin": "round", stroke: "#2a1a10" }, head);
    P.tongueLine = el("path", { fill: "none", stroke: "#d94e6c", "stroke-width": 1.6, "stroke-linecap": "round" }, head);
    // nose
    P.nose = el("path", { d: NOSE_D, fill: "#2a1a10", stroke: "#2a1a10", "stroke-width": 2, "stroke-linejoin": "round" }, head);
    el("ellipse", { cx: 53.5, cy: -27, rx: 3.6, ry: 1.9, fill: "#fff", opacity: 0.55, transform: "rotate(-12 53.5 -27)" }, head);
    el("ellipse", { cx: 59, cy: -23, rx: 1.2, ry: 0.9, fill: "#5a4234" }, head);
    // near eye
    const eye = g(head);
    P.eyeIn = g(eye);
    P.white = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R, fill: "#fffdf7", stroke: "#2a1a10", "stroke-width": 2.2 }, P.eyeIn);
    P.iris = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R * 0.74, fill: `url(#${uid}-ig)`, "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.pupil = el("circle", { cx: EYE[0], cy: EYE[1], r: 4.2, fill: "#140904", "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.hl1 = el("circle", { r: 2.8, fill: "#fff" }, P.eyeIn);
    P.hl2 = el("circle", { r: 1.3, fill: "#fff", opacity: 0.85 }, P.eyeIn);
    P.lidLo = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lid = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lidLine = el("path", { fill: "none", "stroke-width": 2.6, "stroke-linecap": "round", "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.happy = el("path", { d: `M${EYE[0] - 8} ${EYE[1] + 3}Q${EYE[0]} ${EYE[1] - 8} ${EYE[0] + 8} ${EYE[1] + 3}`, fill: "none", "stroke-width": 4.2, "stroke-linecap": "round", opacity: 0 }, eye);
    // brows live inside the head outline, so a raised brow never pokes out of the skull
    const browClip = g(head, { "clip-path": `url(#${uid}-hc)` });
    P.brow = el("path", { d: `M${EYE[0] - 9} ${EYE[1] - EYE_R - 3}Q${EYE[0] + 1} ${EYE[1] - EYE_R - 8} ${EYE[0] + 10} ${EYE[1] - EYE_R - 4}`, fill: "none", "stroke-width": 5.4, "stroke-linecap": "round" }, browClip);
    // near ear, over the skull
    P.nearEar = el("path", { d: EAR_D, "stroke-width": 5, "stroke-linejoin": "round" }, head);
    P.earFold = el("path", { d: "M-2 6C4 9 7 18 6 28", fill: "none", "stroke-width": 2, "stroke-linecap": "round", opacity: 0.35 }, head);
    P.tear = el("path", { d: "M0-6C2.6-2 3.6 0 3.6 1.6a3.6 3.6 0 0 1-7.2 0C-3.6 0-2.6-2 0-6Z", fill: "#8fdcff", stroke: "#2a6f9c", "stroke-width": 1.4, opacity: 0 }, head);
    P.shine = el("ellipse", { cx: 18, cy: -45, rx: 9, ry: 3.6, fill: "#fff", opacity: 0.25, transform: "rotate(-14 18 -45)" }, head);
    P.mudHead = g(head, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[44, -8, 9, 5], [30, -4, 7, 4], [-6, -10, 7, 5], [50, -16, 4, 3]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudHead);
    el("path", { d: "M42-4q1 6-1 9", stroke: "#5b3a1f", "stroke-width": 3, "stroke-linecap": "round", fill: "none" }, P.mudHead);

    // near leg (in front of the body)
    const nearLeg = g(rb);
    P.nlTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 26 }, nearLeg);
    P.nlSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 22 }, nearLeg);
    P.nlT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 20.5 }, nearLeg);
    P.nlS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 16.5 }, nearLeg);
    P.nlFoot = this.buildFoot(nearLeg, false);
    P.mudLeg = el("path", { fill: "none", stroke: "#5b3a1f", "stroke-width": 16.5, "stroke-linecap": "round", opacity: 0 }, nearLeg);

    // ---------- front root (above the rope): near arm
    const rf = g(layers.front);
    this.roots.push(rf);
    P.rootF = rf;
    P.naUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 20 }, rf);
    P.naFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.5 }, rf);
    P.naU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14.5 }, rf);
    P.naF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 13 }, rf);
    P.naHighlight = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 2, stroke: "#fff", opacity: 0.3 }, rf);
    P.wristO = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 18, stroke: "#2a1a10" }, rf);
    P.wrist = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 14, stroke: teamColor }, rf);
    P.wristHi = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 2.2, stroke: "#ffffff", opacity: 0.6 }, rf);
    P.naHand = this.buildHand(rf, false);

    this.buildLabel(layers.label);
    this.applyPalette();
  }

  /** A front paw: a round mitt with four toe beans that curl over the rope. */
  protected override buildHand(parent: SVGGElement, far: boolean) {
    const h = g(parent);
    const fingers: SVGPathElement[] = [];
    const pads: SVGCircleElement[] = [];
    for (let i = 0; i < 4; i++) fingers.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 6.4 : 7 }, h));
    const palm = el("ellipse", { rx: 9.4, ry: 8.4, "stroke-width": 2.6 }, h);
    for (let i = 0; i < 4; i++) pads.push(el("circle", { r: far ? 4.2 : 4.7, "stroke-width": 2 }, h));
    Object.assign(h, { _pads: pads, _fingers: fingers, _palm: palm });
    return h;
  }

  /** A hind paw: a rounded foot with three toe beans at the front. */
  protected override buildFoot(parent: SVGGElement, far: boolean) {
    const f = g(parent);
    const toes: SVGPathElement[] = [];
    const pads: SVGCircleElement[] = [];
    for (let i = 0; i < 3; i++) toes.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 7 : 7.6 }, f));
    const base = el("path", { d: "M-9-4C-10-11-3-14 6-14C15-14 22-10 23-4C24 1 19 3 10 3C0 3-8 2-9-4Z", "stroke-width": 2.6 }, f);
    for (let i = 0; i < 3; i++) pads.push(el("circle", { r: far ? 4.4 : 5, "stroke-width": 2 }, f));
    [
      [12, -9, 19, -11],
      [13, -5, 23, -5],
      [12, -1, 21, 1],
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
    const c = furPalette(this.pal);
    set(P.bg0, { "stop-color": c.skinLight });
    set(P.bg1, { "stop-color": c.skin });
    set(P.bg2, { "stop-color": c.skinShade });
    set(P.hg0, { "stop-color": c.skinLight });
    set(P.hg1, { "stop-color": c.skin });
    set(P.hg2, { "stop-color": c.skinShade });
    for (const k of ["body", "jerseyOutline", "headO", "lidLine", "happy", "lipUp", "lipLo", "chin", "jawShade", "badgeRing"]) set(P[k], { stroke: c.outline });
    set(P.chest, { fill: c.belly });
    set(P.tuft, { fill: c.belly, stroke: c.outline });
    set(P.muzzle, { fill: c.belly });
    set(P.cheekTuft, { fill: c.belly, stroke: c.outline });
    set(P.saddle, { fill: c.spots });
    set(P.patch, { fill: c.spots });
    const earFill = this.marking === 2 ? c.spots : c.skinShade;
    set(P.nearEar, { fill: earFill, stroke: c.outline });
    // the far ear is the near ear's colour, in shadow
    set(P.farEar, { fill: shade(earFill, 0.22), stroke: c.outline });
    set(P.earFold, { stroke: c.outline });
    set(P.lid, { fill: this.marking === 1 ? c.spots : c.skin });
    set(P.lidLo, { fill: c.skinLight });
    set(P.brow, { stroke: c.spots });
    set(P.cheek, { fill: c.skinLight });
    set(P.tailO, { fill: c.outline, stroke: c.outline });
    set(P.tailF, { fill: c.skin });
    set(P.tailTip, { fill: c.belly });
    set(P.tailFur, { stroke: c.skinShade });
    for (const k of ["faUO", "faFO", "flTO", "flSO", "nlTO", "nlSO", "naUO", "naFO"]) set(P[k], { stroke: c.outline });
    for (const k of ["faU", "faF", "flT", "flS"]) set(P[k], { stroke: c.skinShade });
    for (const k of ["nlT", "nlS", "naU", "naF"]) set(P[k], { stroke: c.skin });
    this.paintHand(P.faHand as SVGGElement, true);
    this.paintHand(P.naHand as SVGGElement, false);
    this.paintFoot(P.flFoot as SVGGElement, true);
    this.paintFoot(P.nlFoot as SVGGElement, false);
  }

  protected override paintHand(h: SVGGElement, far: boolean) {
    const c = furPalette(this.pal);
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[]; _palm: SVGEllipseElement };
    set(x._palm, { fill: far ? c.skinShade : c.skin, stroke: c.outline });
    for (const f of x._fingers) set(f, { stroke: far ? c.skinShade : c.skin });
    for (const p of x._pads) set(p, { fill: far ? c.skin : c.skinLight, stroke: c.outline });
  }

  protected override paintFoot(f: SVGGElement, far: boolean) {
    const c = furPalette(this.pal);
    const x = f as unknown as { _toes: SVGPathElement[]; _pads: SVGCircleElement[]; _base: SVGPathElement };
    set(x._base, { fill: far ? c.skinShade : c.skin, stroke: c.outline });
    for (const t of x._toes) set(t, { stroke: far ? c.skinShade : c.skin });
    for (const p of x._pads) set(p, { fill: far ? c.skin : c.skinLight, stroke: c.outline });
  }

  /** Toe beans sit close to the mitt: curled over the rope when gripping, spread a little when open. */
  protected override poseHand(h: SVGGElement, jx: number, jy: number, ex: number, ey: number, grip: boolean, open: boolean) {
    const ang = Math.atan2(ey - jy, ex - jx) * DEG;
    set(h, { transform: `translate(${f1(ex)} ${f1(ey)}) rotate(${f1(ang)})` });
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[] };
    const spread = open ? 1 : grip ? 0 : 0.45;
    for (let i = 0; i < 4; i++) {
      const a = (-0.95 + i * 0.62) * (0.5 + spread * 0.5);
      const len = grip ? 6 : 7.4 + spread * 2;
      const px = grip ? 5 + Math.cos(a) * 2.4 : Math.cos(a) * len;
      const py = grip ? 1.5 + i * 2.7 - 2.5 : Math.sin(a) * len;
      set(x._fingers[i], { d: `M0 0L${f1(px)} ${f1(py)}` });
      set(x._pads[i], { cx: f1(px), cy: f1(py) });
    }
  }

  // ------------------------------------------------------------------ tail and ears
  /** Called every frame by the rig: the tail wags with the mood, and the ears swing on a spring. */
  protected override renderTail(t: number, dt: number, lean: number, groundY: number, m: GeckoMode) {
    this.swingEars(dt, lean, m);
    const P = this.parts;
    const s = this.s;
    const emo = this.emotion;
    const happy = m === "celebrate" || emo === "joy" ? 1 : emo === "confident" || emo === "beast" ? 0.6 : 0;
    const scared = m === "dragged" || emo === "panic" || emo === "worried";
    const sad = emo === "sad";
    // wag: fast and wide when happy, steady while pulling, a nervous flick when scared, still when sad
    const speed = happy ? lerp(9, 16, happy) : scared ? 11 : m === "pull" || m === "ready" ? 4.5 : 6.5;
    const amp = happy ? lerp(14, 26, happy) : scared ? 6 : sad ? 1.5 : m === "pull" || m === "ready" ? 5 : 11;
    this.wag += dt * speed;
    // carriage: high when happy, out behind while pulling, tucked when scared, low when sad
    let ang = (happy ? 236 : scared ? 132 : sad ? 150 : m === "sit" ? 176 : m === "pull" || m === "ready" ? 204 : 214) / DEG;
    ang += (Math.sin(this.wag) * amp + noise1(t * 1.1) * 2) / DEG + (lean / DEG) * 0.3;
    const curl = (happy ? 11 : scared ? -4 : 6.5) / DEG;
    const pts = this.dogTail;
    const [bx, by] = rot(-24, -6, (lean / DEG) * 0.4);
    let x = bx;
    let y = by;
    pts[0] = x;
    pts[1] = y;
    const groundLocal = (groundY - this.y) / s;
    for (let i = 1; i <= TAIL_SEGS; i++) {
      // the wag travels down the tail a beat late
      ang += curl + (Math.sin(this.wag - i * 0.45) * amp * 0.08) / DEG;
      x += Math.cos(ang) * TAIL_LEN;
      y += Math.sin(ang) * TAIL_LEN;
      const w = this.furW(i);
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
      const w = this.furW(i);
      left.push(pts[i * 2] - (dy / len) * w, pts[i * 2 + 1] + (dx / len) * w);
      right.push(pts[i * 2] + (dy / len) * w, pts[i * 2 + 1] - (dx / len) * w);
    }
    const end = n - 1;
    const tipX = pts[end * 2] + (pts[end * 2] - pts[(end - 1) * 2]) * 0.55;
    const tipY = pts[end * 2 + 1] + (pts[end * 2 + 1] - pts[(end - 1) * 2 + 1]) * 0.55;
    const poly = [...left, tipX, tipY];
    for (let i = n - 1; i >= 0; i--) poly.push(right[i * 2], right[i * 2 + 1]);
    const d = smoothPath(poly, poly.length / 2, true, 0.9);
    set(P.tailO, { d });
    set(P.tailF, { d });
    // the light tip: the last third of the tail
    const k0 = 6;
    const tip = [...left.slice(k0 * 2), tipX, tipY];
    for (let i = n - 1; i >= k0; i--) tip.push(right[i * 2], right[i * 2 + 1]);
    set(P.tailTip, { d: smoothPath(tip, tip.length / 2, true, 0.9) });
    // a few strands of fur along the tail
    let fd = "";
    for (const i of [2, 3, 4]) {
      const mx = (left[i * 2] + pts[i * 2]) / 2;
      const my = (left[i * 2 + 1] + pts[i * 2 + 1]) / 2;
      const dx = pts[(i + 1) * 2] - pts[i * 2];
      const dy = pts[(i + 1) * 2 + 1] - pts[i * 2 + 1];
      fd += `M${f1(mx)} ${f1(my)}l${f1(dx * 0.45)} ${f1(dy * 0.45)}`;
    }
    set(P.tailFur, { d: fd });
  }

  /** Fluffy and even: thick at the root, a little fuller in the middle, rounding off at the end. */
  private furW(i: number) {
    const k = i / TAIL_SEGS;
    return 8.4 + Math.sin(Math.PI * k) * 2.4 - k ** 3 * 3.8;
  }

  /** Floppy ears hang with gravity as the head tilts, bounce on hops and fly back when dragged. */
  private swingEars(dt: number, lean: number, m: GeckoMode) {
    const E = this.ear;
    const P = this.parts;
    if (!(dt > 0)) dt = 1 / 60;
    const vy = clamp((this.y - E.prevY) / dt, -900, 900);
    E.prevY = this.y;
    const headTurn = lean + this.tilt;
    const target = -headTurn * 0.75 + (m === "dragged" ? 46 : m === "celebrate" ? -6 : 0) - this.heave * 12;
    for (const k of ["n", "f"] as const) {
      const v = k === "n" ? "nv" : "fv";
      const stiff = k === "n" ? 150 : 120;
      const acc = (target - E[k]) * stiff - E[v] * 11 + vy * (k === "n" ? 0.4 : 0.3);
      E[v] += acc * dt;
      // a floppy ear swings, but never so far that it stands up off the head
      E[k] = clamp(E[k] + E[v] * dt, k === "n" ? -28 : -22, k === "n" ? 70 : 58);
    }
    set(P.nearEar, { transform: `translate(${EAR_N[0]} ${EAR_N[1]}) rotate(${f1(16 + E.n)})` });
    set(P.earFold, { transform: `translate(${EAR_N[0]} ${EAR_N[1]}) rotate(${f1(16 + E.n)})` });
    set(P.farEar, { transform: `translate(${EAR_F[0]} ${EAR_F[1]}) rotate(${f1(40 + E.f)})` });
  }

  // ------------------------------------------------------------------ face
  protected override renderFace(blinkAmt: number) {
    const P = this.parts;
    const F = this.face;
    const [ex, ey] = EYE;
    const R = EYE_R;
    // iris and pupil follow the look; the pupil widens with surprise
    const ix = ex + F.lookX * 3.1;
    const iy = ey + F.lookY * 2.8;
    set(P.iris, { cx: f1(ix), cy: f1(iy) });
    set(P.pupil, { cx: f1(ix + F.lookX * 0.4), cy: f1(iy), r: f1((3.3 + F.pupilW * 1.7) * F.pupilScale) });
    set(P.hl1, { cx: f1(ix - 2.6), cy: f1(iy - 3.2) });
    set(P.hl2, { cx: f1(ix + 2.6), cy: f1(iy + 2.6) });
    // upper lid: closes for blinks and moods, slants angry or sad
    const lt = clamp(Math.max(F.lidTop, blinkAmt), 0, 1);
    const k = F.lidAngle * 0.7;
    const y0 = ey - R + 2 * R * lt;
    const xa = ex - R - 3;
    const xb = ex + R + 3;
    const ya = y0 + k * (xa - ex);
    const yb = y0 + k * (xb - ex);
    const sag = 2.4 * (1 - lt);
    set(P.lid, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}L${f1(xb)} ${f1(ey - R - 8)}L${f1(xa)} ${f1(ey - R - 8)}Z` });
    set(P.lidLine, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}`, opacity: lt > 0.04 ? 1 : 0 });
    const lb = F.lidBottom;
    const yl = ey + R - 2 * R * lb * 0.65;
    set(P.lidLo, { d: `M${f1(xa)} ${f1(ey + R + 6)}L${f1(xa)} ${f1(yl + 2)}Q${f1(ex)} ${f1(yl - 4 * lb)} ${f1(xb)} ${f1(yl + 2)}L${f1(xb)} ${f1(ey + R + 6)}Z` });
    // happy ^^ eyes
    set(P.eyeIn, { opacity: f2(1 - F.happy) });
    set(P.happy, { opacity: f2(F.happy) });
    // brow: dogs say a lot with them
    set(P.brow, { transform: `translate(0 ${f1(F.browY * 3)}) rotate(${f1(F.brow * 22)} ${ex} ${ey - R - 6})` });
    // tear
    const tc = ((this.phase * 0.37 + performance.now() / 1000) % 1.3) / 1.3;
    set(P.tear, { transform: `translate(${f1(ex - 4 - tc * 3)} ${f1(ey + R + 2 + tc * 22)}) scale(${f1(0.9 + tc * 0.3)})`, opacity: f2(F.tear * (tc < 0.85 ? 1 : (1 - tc) / 0.15)) });
    // mouth: under the nose, a dog's "w" lip; the jaw drops to open it
    const sm = F.smile;
    const op = F.open;
    const Px = 54;
    const Py = -15.5;
    const Cx = 33 - sm * 1.5;
    const Cy = -11 - sm * 4.5 + Math.max(0, -sm) * 2;
    const upC = [44, -8.5 + sm * 2 - op * 1.5];
    const Jx = 51;
    const Jy = -10 + op * 13;
    const loC = [41, -6 + op * 17];
    // the line from the nose, then the upper lip back to the corner of the mouth
    set(P.lipUp, { d: `M55.5 -19.5L${Px} ${Py}Q${f1(upC[0])} ${f1(upC[1])} ${f1(Cx)} ${f1(Cy)}` });
    const interior = `M${Px} ${Py}Q${f1(upC[0])} ${f1(upC[1])} ${f1(Cx)} ${f1(Cy)}Q${f1(loC[0])} ${f1(loC[1])} ${f1(Jx)} ${f1(Jy)}Z`;
    const isOpen = op > 0.04;
    set(P.mouthIn, { d: interior, opacity: isOpen ? 1 : 0 });
    set(P.mouthClipPath, { d: interior });
    set(P.lipLo, { d: `M${f1(Cx)} ${f1(Cy)}Q${f1(loC[0])} ${f1(loC[1])} ${f1(Jx)} ${f1(Jy)}`, opacity: isOpen ? 1 : 0 });
    set(P.chin, { d: `M${f1(Cx + 4)} ${f1(Math.max(Cy, -9) + 5 + op * 12)}Q${f1(42)} ${f1(-1 + op * 15)} ${f1(Jx - 1)} ${f1(Jy + 3)}` });
    set(P.tongue, { cy: f1(-8 + op * 11), rx: f1(8 + F.tongue * 3), ry: f1(3 + op * 4), opacity: f2(Math.min(1, F.tongue * 1.4 + op * 0.5)) });
    // a happy pant: the tongue lolls out over the lower lip
    const lol = clamp((F.tongue - 0.3) / 0.7, 0, 1) * clamp(op / 0.35, 0, 1);
    if (lol > 0.02) {
      const tx0 = 39;
      const tx1 = 49;
      const ty = Jy - 2 + (loC[1] - Jy) * 0.25;
      const L = 6 + lol * 12;
      set(P.tongueOut, { d: `M${tx0} ${f1(ty)}C${tx0 - 1} ${f1(ty + L * 0.8)} ${tx0 + 3} ${f1(ty + L)} ${(tx0 + tx1) / 2} ${f1(ty + L)}C${tx1 - 3} ${f1(ty + L)} ${tx1 + 1} ${f1(ty + L * 0.8)} ${tx1} ${f1(ty)}Z`, opacity: 1 });
      set(P.tongueLine, { d: `M${(tx0 + tx1) / 2} ${f1(ty + 1)}L${(tx0 + tx1) / 2} ${f1(ty + L * 0.7)}`, opacity: 1 });
    } else {
      set(P.tongueOut, { opacity: 0 });
      set(P.tongueLine, { opacity: 0 });
    }
    // teeth: a gritted band along the top, and a little fang when baring them
    const teethW = (2.6 + op * 3.5) * F.teeth;
    set(P.teeth, { d: `M${Px - 1} ${Py + 1.5}Q${f1(upC[0])} ${f1(upC[1] + 2)} ${f1(Cx + 2)} ${f1(Cy + 1.5)}`, "stroke-width": f1(teethW * 1.6), opacity: F.teeth > 0.05 ? 1 : 0 });
    set(P.fang, { d: `M46.5 ${f1(upC[1] + 0.6)}l1.6 4.2l1.6-4.2Z`, opacity: F.teeth > 0.5 && op > 0.15 ? 1 : 0 });
    set(P.cheek, { rx: f1(8 + F.puff * 3), ry: f1(5.5 + F.puff * 2.4), opacity: f2(0.4 + F.puff * 0.35) });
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
