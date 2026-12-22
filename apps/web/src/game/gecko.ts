// The gecko: a procedural, IK-driven vector character with a full face rig.
// Local space faces +x (toward the rope centre), y down, origin at the pelvis.
import { el, g, set, nextId } from "./svg";
import { blankFace, blendFace, PRESETS, type Emotion, type Face } from "./face";
import type { GeckoPalette } from "./palette";
import { ik2, damp, clamp, lerp, noise1, rot, f1, smoothPath, DEG } from "./math";

export const GROUND = 850;

export type GeckoMode = "idle" | "ready" | "pull" | "celebrate" | "dragged" | "sit";

export interface GeckoLayers {
  shadow: SVGGElement;
  back: SVGGElement;
  front: SVGGElement;
  label: SVGGElement;
}

export interface GeckoOpts {
  id: string;
  symbol: string;
  image?: string;
  palette: GeckoPalette;
  /** −1 = left team (faces right), +1 = right team (faces left). */
  side: -1 | 1;
  index: number;
  scale: number;
  teamColor: string;
  teamDark: string;
  layers: GeckoLayers;
  defs: SVGDefsElement;
  seed: number;
}

export interface GeckoFrame {
  mode: GeckoMode;
  targetX: number;
  ropeY: number;
  tension: number;
  emotion: Emotion;
  t: number;
  /** Extra sink into the mud (0..1). */
  sink: number;
}

export interface ParticleSink {
  dust(x: number, y: number, amount: number, dir: number): void;
  sweat(x: number, y: number, dir: number): void;
  steam(x: number, y: number, dir: number): void;
  mud(x: number, y: number, amount: number): void;
}

// --- rig constants (local units)
const SHOULDER_N: [number, number] = [10, -43];
const SHOULDER_F: [number, number] = [-2, -45];
const NECK: [number, number] = [4, -52];
const HIP_N: [number, number] = [7, 0];
const HIP_F: [number, number] = [-6, -1];
const THIGH = 26;
const SHIN = 24;
const UPPER = 22;
const FORE = 22;
const TAIL_SEGS = 9;
const TAIL_LEN = 11;
const EYE: [number, number] = [18, -36];
const EYE_R = 14;
const FAR_EYE: [number, number] = [5, -41];
const FAR_EYE_R = 11.5;

const TORSO_D =
  "M-25 6C-37-12-33-38-17-52C-7-61 12-61 21-50C34-38 36-12 27 4C17 17-15 19-25 6Z";
const BELLY_D = "M11-45C25-35 27-12 19 3C12 10 3 8 3-3C1-17 2-35 11-45Z";
const HEAD_D =
  "M-14-2C-22-20-14-40 6-44C26-48 50-38 60-22C66-10 60 2 44 4C26 6 4 10-8 6C-12 4-15 1-14-2Z";

interface Foot {
  x: number;
  y: number;
  lift: number;
  step: null | { fromX: number; toX: number; t: number; dur: number };
  slide: number;
}

export class Gecko {
  readonly id: string;
  readonly side: -1 | 1;
  readonly facing: 1 | -1;
  readonly index: number;
  readonly s: number;
  pal: GeckoPalette;

  // world state
  x: number;
  y: number;
  lean = 0;
  tilt = 0;
  bob = 0;
  mode: GeckoMode = "idle";
  modeT = 0;
  heave = 0;
  slip = 0;
  mud = 0;
  sinkY = 0;
  jumpY = 0;
  celebratePhase = 0;
  face: Face = blankFace();
  emotion: Emotion = "idle";
  blinkT = 1 + Math.random() * 3;
  blink = 0;
  feet: [Foot, Foot];
  hands: [[number, number], [number, number]] = [[0, 0], [0, 0]];
  holding = false;
  /** The engine can make a gecko let go of the rope. */
  grip = true;
  glanceT = 0;
  glance = 0;
  splashed = false;
  protected rand: () => number;
  protected phase: number;
  protected label?: { g: SVGGElement; text: SVGTextElement; sub: SVGTextElement; bg: SVGRectElement; val: string; w: number };
  protected parts: Record<string, SVGElement> = {};
  protected roots: SVGGElement[] = [];
  protected shadow!: SVGEllipseElement;

  constructor(protected o: GeckoOpts) {
    this.id = o.id;
    this.side = o.side;
    this.facing = o.side === -1 ? 1 : -1;
    this.index = o.index;
    this.s = o.scale;
    this.pal = o.palette;
    let a = o.seed >>> 0;
    this.rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.phase = this.rand() * 100;
    this.x = 0;
    this.y = GROUND - 74 * this.s;
    this.feet = [
      { x: 0, y: GROUND, lift: 0, step: null, slide: 0 },
      { x: 0, y: GROUND, lift: 0, step: null, slide: 0 },
    ];
    this.build();
  }

  place(x: number) {
    this.x = x;
    this.feet[0].x = x + this.facing * 10 * this.s;
    this.feet[1].x = x - this.facing * 8 * this.s;
  }

  setPalette(p: GeckoPalette) {
    this.pal = p;
    this.applyPalette();
  }

  destroy() {
    for (const r of this.roots) r.remove();
    this.shadow?.remove();
    this.label?.g.remove();
  }

  // ------------------------------------------------------------------ build
  protected build() {
    const { layers, defs, teamColor, teamDark } = this.o;
    void teamDark;
    const P = this.parts;
    const uid = nextId("gk");

    // gradients (userSpace in head/torso local space)
    const bodyGrad = el("linearGradient", { id: `${uid}-bg`, x1: 0, y1: -70, x2: 0, y2: 16, gradientUnits: "userSpaceOnUse" }, defs);
    P.bg0 = el("stop", { offset: 0 }, bodyGrad);
    P.bg1 = el("stop", { offset: 0.55 }, bodyGrad);
    P.bg2 = el("stop", { offset: 1 }, bodyGrad);
    const headGrad = el("linearGradient", { id: `${uid}-hg`, x1: 10, y1: -54, x2: 22, y2: 10, gradientUnits: "userSpaceOnUse" }, defs);
    P.hg0 = el("stop", { offset: 0 }, headGrad);
    P.hg1 = el("stop", { offset: 0.5 }, headGrad);
    P.hg2 = el("stop", { offset: 1 }, headGrad);
    const eyeClip = el("clipPath", { id: `${uid}-ec` }, defs);
    el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R - 0.6 }, eyeClip);
    const farClip = el("clipPath", { id: `${uid}-fc` }, defs);
    el("circle", { cx: FAR_EYE[0], cy: FAR_EYE[1], r: FAR_EYE_R - 0.6 }, farClip);
    const mouthClip = el("clipPath", { id: `${uid}-mc` }, defs);
    P.mouthClipPath = el("path", { d: "" }, mouthClip);
    const badgeClip = el("clipPath", { id: `${uid}-bc` }, defs);
    el("circle", { cx: 0, cy: 0, r: 11.2 }, badgeClip);

    // shadow
    this.shadow = el("ellipse", { cx: 0, cy: GROUND + 3, rx: 36 * this.s, ry: 7, fill: "#3b2210", opacity: 0.22 }, layers.shadow);

    // ---------- back root
    const rb = g(layers.back);
    this.roots.push(rb);
    P.rootB = rb;

    // far arm (behind body)
    const farArm = g(rb);
    P.faUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18 }, farArm);
    P.faFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 16.5 }, farArm);
    P.faU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 12.5 }, farArm);
    P.faF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 11 }, farArm);
    P.faHand = this.buildHand(farArm, true);

    // tail
    const tail = g(rb);
    P.tailO = el("path", { "stroke-width": 6, "stroke-linejoin": "round" }, tail);
    P.tailF = el("path", {}, tail);
    P.tailShade = el("path", { fill: "none", "stroke-width": 3, "stroke-linecap": "round", opacity: 0.35 }, tail);
    P.tailSpots = g(tail);
    for (let i = 0; i < 4; i++) el("ellipse", { rx: 3.6 - i * 0.5, ry: 2.6 - i * 0.35 }, P.tailSpots);

    // far leg
    const farLeg = g(rb);
    P.flTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 23 }, farLeg);
    P.flSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 19.5 }, farLeg);
    P.flT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 17.5 }, farLeg);
    P.flS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14 }, farLeg);
    P.flFoot = this.buildFoot(farLeg, true);

    // torso
    const torso = g(rb);
    P.torso = torso;
    P.body = el("path", { d: TORSO_D, "stroke-width": 5.5, "stroke-linejoin": "round", fill: `url(#${uid}-bg)`, "paint-order": "stroke" }, torso);
    P.belly = el("path", { d: BELLY_D, opacity: 0.95 }, torso);
    P.bellyLines = el("path", { d: "M7-34Q15-32 21-30M5-22Q14-20 22-18M5-10Q13-8 21-6", fill: "none", "stroke-width": 1.6, "stroke-linecap": "round", opacity: 0.25 }, torso);
    P.backSpots = g(torso);
    for (const [cx, cy, rx, ry] of [[-21, -20, 5, 3.6], [-14, -40, 4.2, 3.2], [-25, -4, 3.8, 2.8], [-4, -51, 3.2, 2.4], [-27, -32, 2.8, 2.1]] as const)
      el("ellipse", { cx, cy, rx, ry }, P.backSpots);
    // team jersey (clipped to the torso)
    const jClip = el("clipPath", { id: `${uid}-jc` }, defs);
    el("path", { d: TORSO_D }, jClip);
    const jg = el("linearGradient", { id: `${uid}-jg`, x1: 0, y1: -50, x2: 0, y2: 12, gradientUnits: "userSpaceOnUse" }, defs);
    el("stop", { offset: 0, "stop-color": teamColor }, jg);
    el("stop", { offset: 1, "stop-color": teamDark }, jg);
    const jersey = g(torso, { "clip-path": `url(#${uid}-jc)` });
    el("path", { d: "M-40-41Q-14-47 -6-44Q6-30 22-45Q30-47 44-40L44 30L-40 30Z", fill: `url(#${uid}-jg)` }, jersey);
    el("path", { d: "M-34-36C-32-18-30-4-24 8", fill: "none", stroke: "#ffffff", "stroke-width": 4.5, opacity: 0.85 }, jersey);
    el("path", { d: "M-40 0L44 0", fill: "none", stroke: teamDark, "stroke-width": 7, opacity: 0.9 }, jersey);
    el("path", { d: "M-40-3.5L44-3.5", fill: "none", stroke: "#ffffff", "stroke-width": 1.8, opacity: 0.55 }, jersey);
    el("path", { d: "M-6-44Q6-30 22-45", fill: "none", stroke: "#ffffff", "stroke-width": 3.2, "stroke-linecap": "round" }, jersey);
    el("path", { d: "M-24-44Q-4-48 30-40", fill: "none", stroke: "#ffffff", "stroke-width": 1.6, opacity: 0.35 }, jersey);
    P.jerseyOutline = el("path", { d: TORSO_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, torso);
    P.rim = el("path", { d: "M-27-18C-29-32-24-44-14-51", fill: "none", stroke: "#fff6dc", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.35 }, torso);
    // chest badge
    const badge = g(torso, { transform: "translate(15 -21)" });
    el("circle", { r: 14.2, fill: "#2a1a10", opacity: 0.25, cy: 1.8 }, badge);
    P.badgeRing = el("circle", { r: 13.8, fill: "#fffaf0", "stroke-width": 2.6 }, badge);
    P.badgeImg = el("image", { x: -11.2, y: -11.2, width: 22.4, height: 22.4, "clip-path": `url(#${uid}-bc)`, preserveAspectRatio: "xMidYMid slice" }, badge);
    if (this.o.image) P.badgeImg.setAttribute("href", this.o.image);
    el("path", { d: "M-8-7A11 11 0 0 1 5-10.5", fill: "none", stroke: "#fff", "stroke-width": 2.2, "stroke-linecap": "round", opacity: 0.7 }, badge);
    // mud on torso
    P.mudTorso = g(torso, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[8, -6, 12, 8], [-10, 2, 9, 6], [16, -18, 6, 5], [-16, -16, 5, 4], [2, 8, 8, 4]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudTorso);
    el("path", { d: "M14-6q2 8 0 12M-6 4q1.5 6 0 9", stroke: "#5b3a1f", "stroke-width": 3.4, "stroke-linecap": "round", fill: "none" }, P.mudTorso);

    // head
    const head = g(torso);
    P.head = head;
    // far eye (behind head)
    P.farSocketO = el("circle", { cx: FAR_EYE[0], cy: FAR_EYE[1], r: FAR_EYE_R + 3, fill: "none", "stroke-width": 5.5 }, head);
    P.farSocket = el("circle", { cx: FAR_EYE[0], cy: FAR_EYE[1], r: FAR_EYE_R + 3 }, head);
    const farEye = g(head);
    el("circle", { cx: FAR_EYE[0], cy: FAR_EYE[1], r: FAR_EYE_R, fill: "url(#iris)", "stroke-width": 2 }, farEye).setAttribute("stroke", "#2a1a10");
    P.farPupil = el("ellipse", { cx: FAR_EYE[0], cy: FAR_EYE[1], rx: 3, ry: 9, fill: "#1a0d07" }, farEye);
    el("circle", { cx: FAR_EYE[0] - 3.5, cy: FAR_EYE[1] - 4.5, r: 2.6, fill: "#fff" }, farEye);
    P.farLid = el("path", { "clip-path": `url(#${uid}-fc)` }, farEye);
    P.farLidLine = el("path", { fill: "none", "stroke-width": 2.2, "clip-path": `url(#${uid}-fc)` }, farEye);
    // near socket + head silhouette (outline pass, then fill pass → one clean contour)
    P.sockO = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R + 3.4, fill: "none", "stroke-width": 5.5 }, head);
    P.headO = el("path", { d: HEAD_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, head);
    P.sockF = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R + 3.4, fill: `url(#${uid}-hg)` }, head);
    P.headF = el("path", { d: HEAD_D, fill: `url(#${uid}-hg)` }, head);
    P.headSpots = g(head);
    for (const [cx, cy, rx, ry] of [[-6, -24, 4, 3], [-2, -35, 3, 2.3], [-11, -11, 3, 2.2], [6, -18, 2.2, 1.7]] as const)
      el("ellipse", { cx, cy, rx, ry }, P.headSpots);
    P.jaw = el("path", { d: "M-6 4C10 8 30 6 46 3", fill: "none", "stroke-width": 2, opacity: 0.18, "stroke-linecap": "round" }, head);
    // cheek, blush
    P.cheek = el("ellipse", { cx: 30, cy: -7, rx: 9, ry: 6, opacity: 0.4 }, head);
    P.blush = el("ellipse", { cx: 31, cy: -12, rx: 7.5, ry: 4.2, fill: "#ff6b81", opacity: 0 }, head);
    // mouth
    const mouth = g(head);
    P.mouthIn = el("path", { fill: "#4a1416" }, mouth);
    const mclip = g(mouth, { "clip-path": `url(#${uid}-mc)` });
    P.tongue = el("ellipse", { cx: 36, cy: 4, rx: 11, ry: 5, fill: "#ff7b93" }, mclip);
    P.teeth = el("path", { fill: "none", stroke: "#fffdf6", "stroke-linecap": "round" }, mclip);
    P.teethGap = el("path", { fill: "none", stroke: "#b9a99a", "stroke-dasharray": "1.1 4.4", opacity: 0.7 }, mclip);
    P.lipUp = el("path", { fill: "none", "stroke-width": 3.4, "stroke-linecap": "round" }, mouth);
    P.lipLo = el("path", { fill: "none", "stroke-width": 3, "stroke-linecap": "round" }, mouth);
    P.crease = el("path", { fill: "none", "stroke-width": 2, "stroke-linecap": "round" }, mouth);
    P.nostril = el("ellipse", { cx: 56, cy: -20, rx: 1.9, ry: 1.2 }, head);
    // near eye
    const eye = g(head);
    P.eyeIn = g(eye);
    P.iris = el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R, fill: "url(#iris)", stroke: "#2a1a10", "stroke-width": 2 }, P.eyeIn);
    el("circle", { cx: EYE[0], cy: EYE[1], r: EYE_R - 3.2, fill: "none", stroke: "#a8561a", "stroke-width": 1, opacity: 0.45 }, P.eyeIn);
    P.pupil = el("ellipse", { cx: EYE[0], cy: EYE[1], rx: 4, ry: 10.5, fill: "#1a0d07" }, P.eyeIn);
    P.hl1 = el("circle", { r: 3.5, fill: "#fff" }, P.eyeIn);
    P.hl2 = el("circle", { r: 1.6, fill: "#fff", opacity: 0.85 }, P.eyeIn);
    P.lidLo = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lid = el("path", { "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.lidLine = el("path", { fill: "none", "stroke-width": 2.6, "stroke-linecap": "round", "clip-path": `url(#${uid}-ec)` }, P.eyeIn);
    P.happy = el("path", { d: `M${EYE[0] - 9} ${EYE[1] + 4}Q${EYE[0]} ${EYE[1] - 9} ${EYE[0] + 9} ${EYE[1] + 4}`, fill: "none", "stroke-width": 4.4, "stroke-linecap": "round", opacity: 0 }, eye);
    P.brow = el("path", { d: `M${EYE[0] - 12} ${EYE[1] - EYE_R - 3}Q${EYE[0]} ${EYE[1] - EYE_R - 9} ${EYE[0] + 12} ${EYE[1] - EYE_R - 3}`, fill: "none", "stroke-width": 5.6, "stroke-linecap": "round" }, head);
    P.tear = el("path", { d: "M0-6C2.6-2 3.6 0 3.6 1.6a3.6 3.6 0 0 1-7.2 0C-3.6 0-2.6-2 0-6Z", fill: "#8fdcff", stroke: "#2a6f9c", "stroke-width": 1.4, opacity: 0 }, head);
    P.shine = el("ellipse", { cx: 36, cy: -33, rx: 8, ry: 4, fill: "#fff", opacity: 0.22, transform: "rotate(14 36 -33)" }, head);
    // mud on head
    P.mudHead = g(head, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[46, -4, 10, 6], [30, 2, 7, 4], [-6, -8, 7, 5], [52, -16, 5, 4]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudHead);
    el("path", { d: "M44 2q1 6-1 9", stroke: "#5b3a1f", "stroke-width": 3, "stroke-linecap": "round", fill: "none" }, P.mudHead);

    // near leg (in front of body)
    const nearLeg = g(rb);
    P.nlTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 24 }, nearLeg);
    P.nlSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 20.5 }, nearLeg);
    P.nlT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.5 }, nearLeg);
    P.nlS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 15 }, nearLeg);
    P.nlFoot = this.buildFoot(nearLeg, false);
    P.mudLeg = el("path", { fill: "none", stroke: "#5b3a1f", "stroke-width": 15, "stroke-linecap": "round", opacity: 0 }, nearLeg);

    // ---------- front root (above the rope): near arm
    const rf = g(layers.front);
    this.roots.push(rf);
    P.rootF = rf;
    P.naUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.5 }, rf);
    P.naFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 17 }, rf);
    P.naU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 13 }, rf);
    P.naF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 11.5 }, rf);
    P.naHighlight = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 2, stroke: "#fff", opacity: 0.3 }, rf);
    P.wristO = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 17, stroke: "#2a1a10" }, rf);
    P.wrist = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 13, stroke: teamColor }, rf);
    P.wristHi = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 2.2, stroke: "#ffffff", opacity: 0.6 }, rf);
    P.naHand = this.buildHand(rf, false);

    this.buildLabel(layers.label);
    this.applyPalette();
  }

  /** The name tag above the head: symbol on top, live move below. The same for every animal. */
  protected buildLabel(layer: SVGGElement) {
    const lg = g(layer);
    const bg = el("rect", { rx: 12, ry: 12, height: 36, y: -36, fill: "#fff6e4", stroke: "#2a1a10", "stroke-width": 2.4 }, lg);
    const text = el("text", { "font-family": "Nunito, system-ui, sans-serif", "font-weight": 900, "font-size": 12.5, y: -21, "text-anchor": "middle", fill: "#2a1a10", "letter-spacing": 0.4 }, lg);
    const sub = el("text", { "font-family": "Nunito, system-ui, sans-serif", "font-weight": 900, "font-size": 12.5, y: -7, "text-anchor": "middle", fill: "#6b5443" }, lg);
    el("path", { d: "M-5 -1L0 6L5 -1Z", fill: "#fff6e4", stroke: "#2a1a10", "stroke-width": 2.4, "stroke-linejoin": "round" }, lg);
    el("rect", { x: -6, y: -3.2, width: 12, height: 3.4, fill: "#fff6e4" }, lg);
    this.label = { g: lg, text, sub, bg, val: "", w: 0 };
    this.setLabel(this.o.symbol.toUpperCase(), 0);
  }

  protected buildHand(parent: SVGGElement, far: boolean) {
    const h = g(parent);
    const pads: SVGCircleElement[] = [];
    const fingers: SVGPathElement[] = [];
    for (let i = 0; i < 4; i++) {
      fingers.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 5.4 : 6 }, h));
    }
    const palm = el("ellipse", { rx: 8.6, ry: 7.6, "stroke-width": 2.5 }, h);
    for (let i = 0; i < 4; i++) pads.push(el("circle", { r: far ? 3.8 : 4.3, "stroke-width": 2 }, h));
    (h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[]; _palm: SVGEllipseElement })._pads = pads;
    (h as unknown as { _fingers: SVGPathElement[] })._fingers = fingers;
    (h as unknown as { _palm: SVGEllipseElement })._palm = palm;
    return h;
  }

  protected buildFoot(parent: SVGGElement, far: boolean) {
    const f = g(parent);
    const toes: SVGPathElement[] = [];
    const pads: SVGCircleElement[] = [];
    for (let i = 0; i < 5; i++) toes.push(el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": far ? 5.6 : 6.2 }, f));
    const base = el("ellipse", { cx: 5, cy: -5, rx: 14, ry: 8, "stroke-width": 2.6 }, f);
    for (let i = 0; i < 5; i++) pads.push(el("circle", { r: far ? 4 : 4.6, "stroke-width": 2 }, f));
    // fixed toe layout (local foot space, ankle at 0,0; ground at y=0)
    const layout = [
      [-10, -3, -17, -1],
      [10, -6, 17, -6],
      [12, -4, 24, -2],
      [11, -2, 27, 1],
      [7, -1, 20, 3],
    ];
    layout.forEach(([x1, y1, x2, y2], i) => {
      set(toes[i], { d: `M${x1} ${y1}L${x2} ${y2}` });
      set(pads[i], { cx: x2, cy: y2 });
    });
    (f as unknown as { _toes: SVGPathElement[]; _pads: SVGCircleElement[]; _base: SVGEllipseElement })._toes = toes;
    (f as unknown as { _pads: SVGCircleElement[] })._pads = pads;
    (f as unknown as { _base: SVGEllipseElement })._base = base;
    return f;
  }

  protected applyPalette() {
    const P = this.parts;
    const c = this.pal;
    set(P.bg0, { "stop-color": c.skinLight });
    set(P.bg1, { "stop-color": c.skin });
    set(P.bg2, { "stop-color": c.skinShade });
    set(P.hg0, { "stop-color": c.skinLight });
    set(P.hg1, { "stop-color": c.skin });
    set(P.hg2, { "stop-color": c.skinShade });
    set(P.body, { stroke: c.outline });
    set(P.jerseyOutline, { stroke: c.outline });
    set(P.belly, { fill: c.belly });
    set(P.bellyLines, { stroke: c.skinShade });
    for (const e of Array.from(P.backSpots.children)) set(e, { fill: c.spots, opacity: 0.8 });
    for (const e of Array.from(P.headSpots.children)) set(e, { fill: c.spots, opacity: 0.75 });
    for (const e of Array.from(P.tailSpots.children)) set(e, { fill: c.spots, opacity: 0.8 });
    set(P.tailO, { fill: c.outline, stroke: c.outline });
    set(P.tailF, { fill: c.skin });
    set(P.tailShade, { stroke: c.skinShade });
    set(P.headO, { stroke: c.outline });
    set(P.sockO, { stroke: c.outline });
    set(P.farSocketO, { stroke: c.outline });
    set(P.farSocket, { fill: c.skinShade });
    set(P.farLid, { fill: c.skinShade });
    set(P.farLidLine, { stroke: c.outline });
    set(P.lid, { fill: c.skin });
    set(P.lidLo, { fill: c.skinLight });
    set(P.lidLine, { stroke: c.outline });
    set(P.happy, { stroke: c.outline });
    set(P.brow, { stroke: c.outline });
    set(P.cheek, { fill: c.skinLight });
    set(P.lipUp, { stroke: c.outline });
    set(P.lipLo, { stroke: c.outline });
    set(P.crease, { stroke: c.outline });
    set(P.nostril, { fill: c.outline });
    set(P.jaw, { stroke: c.outline });
    set(P.badgeRing, { stroke: c.outline });
    // limbs
    for (const k of ["faUO", "faFO", "flTO", "flSO", "nlTO", "nlSO", "naUO", "naFO"]) set(P[k], { stroke: c.outline });
    for (const k of ["faU", "faF", "flT", "flS"]) set(P[k], { stroke: c.skinShade });
    for (const k of ["nlT", "nlS", "naU", "naF"]) set(P[k], { stroke: c.skin });
    this.paintHand(P.faHand as SVGGElement, true);
    this.paintHand(P.naHand as SVGGElement, false);
    this.paintFoot(P.flFoot as SVGGElement, true);
    this.paintFoot(P.nlFoot as SVGGElement, false);
  }

  protected paintHand(h: SVGGElement, far: boolean) {
    const c = this.pal;
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[]; _palm: SVGEllipseElement };
    set(x._palm, { fill: far ? c.skinShade : c.skin, stroke: c.outline });
    for (const f of x._fingers) set(f, { stroke: far ? c.skinShade : c.skin });
    for (const p of x._pads) set(p, { fill: far ? c.skin : c.skinLight, stroke: c.outline });
  }

  protected paintFoot(f: SVGGElement, far: boolean) {
    const c = this.pal;
    const x = f as unknown as { _toes: SVGPathElement[]; _pads: SVGCircleElement[]; _base: SVGEllipseElement };
    set(x._base, { fill: far ? c.skinShade : c.skin, stroke: c.outline });
    for (const t of x._toes) set(t, { stroke: far ? c.skinShade : c.skin });
    for (const p of x._pads) set(p, { fill: far ? c.skin : c.skinLight, stroke: c.outline });
  }

  private labelScale = 1;
  private lastLabel: [string, number] = ["", 0];
  setLabelScale(k: number) {
    if (k === this.labelScale) return;
    this.labelScale = k;
    if (this.lastLabel[0]) this.setLabel(...this.lastLabel);
  }

  setLabel(text: string, dir: number) {
    const L = this.label;
    if (!L) return;
    this.lastLabel = [text, dir];
    const key = `${text}|${dir}|${this.labelScale}`;
    if (L.val === key) return;
    L.val = key;
    const [full, ...rest] = text.split(" ");
    // enlarged phone labels: keep long tickers inside their gecko's slot
    const sym = this.labelScale > 1 && full.length > 6 ? `${full.slice(0, 5)}…` : full;
    const move = rest.join(" ");
    L.text.textContent = sym;
    L.sub.textContent = move ? `${dir > 0 ? "▲" : dir < 0 ? "▼" : ""} ${move.replace(/^[+−-]/, "")}`.trim() : "";
    const w = Math.max(50, Math.max(sym.length, move.length + 1) * 8 + 16);
    L.w = w;
    set(L.bg, { width: w, x: -w / 2, height: move ? 36 : 22, y: move ? -36 : -22, fill: dir > 0 ? "#e6fbea" : dir < 0 ? "#ffe8e4" : "#fff6e4" });
    set(L.text, { y: move ? -21 : -6.5 });
    set(L.sub, { fill: dir > 0 ? "#127a45" : dir < 0 ? "#c0262d" : "#6b5443" });
  }

  // ------------------------------------------------------------------ impulses
  doHeave(k: number) {
    this.heave = clamp(this.heave + k, 0, 1.4);
  }
  doSlip(k: number) {
    this.slip = clamp(this.slip + k, 0, 1.4);
    this.feet[0].slide = Math.max(this.feet[0].slide, k);
  }

  setMode(m: GeckoMode) {
    if (this.mode === m) return;
    this.mode = m;
    this.modeT = 0;
    if (m === "celebrate") this.celebratePhase = this.rand() * Math.PI;
  }

  // ------------------------------------------------------------------ update
  update(dt: number, F: GeckoFrame, fx: ParticleSink) {
    const s = this.s;
    const fc = this.facing;
    const t = F.t + this.phase;
    this.modeT += dt;
    this.heave = damp(this.heave, 0, 3.2, dt);
    this.slip = damp(this.slip, 0, 2.8, dt);

    // --- choose pose targets
    let targetLean = 0;
    let targetHipH = 74; // height of pelvis above ground (unscaled)
    let reachN = 0;
    let reachF = 0;
    let holding = false;
    let armsUp = 0;
    let lieDown = 0;
    let sit = 0;
    const m = this.mode;
    const breathe = Math.sin(t * 2.1) * 0.5 + 0.5;

    if (m === "idle") {
      targetLean = 3 + Math.sin(t * 0.9) * 2.5;
      targetHipH = 55 - breathe * 1.5 - Math.max(0, Math.sin(t * 3.3)) * (this.index % 2 ? 3 : 0);
    } else if (m === "ready") {
      targetLean = -14 + noise1(t * 3) * 2;
      targetHipH = 48;
      holding = true;
      reachN = 40;
      reachF = 28;
    } else if (m === "pull") {
      const strain = F.tension;
      targetLean = -24 - strain * 10 - this.heave * 16 + this.slip * 18 + noise1(t * 2.3) * 2.5;
      targetHipH = 45 - strain * 3 + this.slip * 5 - this.heave * 2;
      holding = true;
      reachN = 40;
      reachF = 28;
    } else if (m === "dragged") {
      const k = Math.min(1, this.modeT / 0.35);
      targetLean = lerp(-10, 62, k);
      targetHipH = lerp(42, 24, k);
      holding = this.grip;
      reachN = 44;
      reachF = 36;
      lieDown = k;
    } else if (m === "sit") {
      targetLean = -6 + Math.sin(t * 1.3) * 3;
      targetHipH = 22;
      sit = 1;
    } else if (m === "celebrate") {
      this.celebratePhase += dt * 7.2;
      const hop = Math.max(0, Math.sin(this.celebratePhase));
      this.jumpY = hop * 46;
      targetLean = 6 + Math.sin(this.celebratePhase * 0.5) * 8;
      targetHipH = 54;
      armsUp = 1;
    }
    if (m !== "celebrate") this.jumpY = damp(this.jumpY, 0, 12, dt);
    this.holding = holding;

    // --- position
    const follow = m === "dragged" ? 14 : m === "pull" ? 7 : 5;
    const heaveBack = -fc * this.heave * 7 * s;
    this.x = damp(this.x, F.targetX + heaveBack, follow, dt);
    const sinkTarget = F.sink * 30;
    this.sinkY = damp(this.sinkY, sinkTarget, 4, dt);
    const hipH = targetHipH * s;
    this.y = damp(this.y, GROUND - hipH - this.jumpY + this.sinkY, m === "celebrate" ? 30 : 9, dt);
    const jitter = m === "pull" ? (noise1(t * 26) * F.tension * 1.6 + noise1(t * 31 + 7) * this.heave * 2.2) : 0;
    this.lean = damp(this.lean, targetLean, m === "dragged" ? 6 : 8, dt) ;
    const lean = this.lean + jitter;
    const leanR = lean / DEG;

    // head counter-rotation: keep the face looking at the rope
    const tiltTarget = m === "dragged" ? -lean * 0.75 : m === "sit" ? 8 + Math.sin(t * 2) * 6 : -lean * 0.55 + noise1(t * 1.7) * 3;
    this.tilt = damp(this.tilt, tiltTarget, 10, dt);

    // --- feet (world)
    const groundY = GROUND + this.sinkY;
    const dN = fc * (m === "pull" || m === "ready" ? 31 : m === "dragged" ? -30 : m === "sit" ? 36 : 12) * s;
    const dF = fc * (m === "pull" || m === "ready" ? 13 : m === "dragged" ? -40 : m === "sit" ? 20 : -9) * s;
    const desired = [this.x + dN, this.x + dF];
    for (let i = 0; i < 2; i++) {
      const ft = this.feet[i];
      const other = this.feet[1 - i];
      if (m === "celebrate") {
        // tuck feet under during hops
        ft.x = damp(ft.x, this.x + fc * (i ? -8 : 10) * s, 18, dt);
        ft.lift = this.jumpY > 4 ? Math.min(1, this.jumpY / 30) : 0;
        ft.y = groundY - this.jumpY * 0.9;
        ft.step = null;
        continue;
      }
      if (m === "dragged") {
        // legs trail behind, toes dragging
        const was = ft.x;
        ft.x = damp(ft.x, desired[i], 10, dt);
        ft.y = damp(ft.y, groundY - (i ? 10 : 4) * s, 8, dt);
        ft.lift = 0.6;
        const v = Math.abs(ft.x - was) / Math.max(dt, 1e-4);
        if (v > 30 && Math.random() < dt * 14) fx.dust(ft.x, groundY, 0.8, -fc);
        continue;
      }
      if (ft.step) {
        const st = ft.step;
        st.t += dt;
        const k = Math.min(1, st.t / st.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        ft.x = lerp(st.fromX, st.toX, e);
        ft.y = groundY - Math.sin(k * Math.PI) * 13 * s;
        ft.lift = Math.sin(k * Math.PI);
        if (k >= 1) {
          ft.step = null;
          ft.y = groundY;
          ft.lift = 0;
          fx.dust(ft.x, groundY, 0.45, fc);
        }
        continue;
      }
      ft.y = groundY;
      ft.lift = damp(ft.lift, 0, 10, dt);
      const err = (ft.x - desired[i]) * fc; // + : foot ahead of where it should be (hips moved back)
      const stepThresh = (m === "idle" || m === "sit" ? 12 : 20) * s;
      if (err > stepThresh && !other.step) {
        ft.step = { fromX: ft.x, toX: desired[i] - fc * 5 * s, t: 0, dur: m === "idle" ? 0.28 : 0.2 };
      } else if (err < -stepThresh * 0.15 || ft.slide > 0.05) {
        // being dragged forward: skid
        const was = ft.x;
        const target = desired[i] - fc * 3 * s + fc * ft.slide * 10 * s;
        if (m === "idle" || m === "sit") {
          if (err < -stepThresh) ft.step = { fromX: ft.x, toX: desired[i], t: 0, dur: 0.28 };
        } else {
          ft.x = damp(ft.x, target, 16, dt);
          const v = Math.abs(ft.x - was) / Math.max(dt, 1e-4);
          if (v > 18 && Math.random() < dt * (6 + v * 0.25)) fx.dust(ft.x + fc * 12 * s, groundY, Math.min(1.2, v / 80), fc);
        }
      }
      ft.slide = damp(ft.slide, 0, 5, dt);
    }

    // --- blink & glance
    this.blinkT -= dt;
    if (this.blinkT <= 0) {
      this.blink = 1;
      this.blinkT = 1.8 + this.rand() * 3.6;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      this.glance = m === "idle" ? (this.rand() * 2 - 1) : 0;
      this.glanceT = 0.8 + this.rand() * 2.4;
    }

    // --- face
    this.emotion = F.emotion;
    const target = { ...PRESETS[F.emotion] };
    if (m === "idle") target.lookX = this.glance;
    if (this.heave > 0.35 && (m === "pull")) {
      target.teeth = 1;
      target.puff = Math.max(target.puff, 0.9);
      target.lidAngle = Math.max(target.lidAngle, 0.7);
    }
    blendFace(this.face, target, dt, 1);
    const happyEyes = this.face.happy > 0.5;
    const blinkAmt = happyEyes ? 0 : Math.sin(Math.min(1, this.blink) * Math.PI);

    // --- particles from emotion
    if (m === "pull" || m === "dragged") {
      const em = F.emotion;
      const headWX = this.x + fc * (lean > 0 ? 30 : -2) * s;
      const headWY = this.y - 105 * s;
      if ((em === "worried" || em === "panic" || em === "strain") && Math.random() < dt * (em === "panic" ? 6 : em === "worried" ? 2.6 : 0.8)) fx.sweat(headWX, headWY, -fc);
      if (em === "beast" && Math.random() < dt * 4) fx.steam(this.x + fc * 60 * s, this.y - 82 * s, fc);
    }
    if (m === "sit" && this.mud > 0.5 && F.emotion === "angry" && Math.random() < dt * 1.2) fx.steam(this.x + fc * 52 * s, this.y - 120 * s, fc);
    this.mud = damp(this.mud, F.sink > 0 ? 1 : this.mud, 3, dt);

    // ================================================================= render
    const P = this.parts;
    const tr = `translate(${f1(this.x)} ${f1(this.y)}) scale(${fc * s} ${s})`;
    set(P.rootB, { transform: tr });
    set(P.rootF, { transform: tr });
    const breathS = 1 + (m === "idle" ? breathe * 0.025 : 0.01 * breathe);
    set(P.torso, { transform: `rotate(${f1(lean)}) scale(1 ${f2(breathS)})` });
    // the head is authored with the neck joint at its local origin
    set(P.head, { transform: `translate(${NECK[0]} ${NECK[1]}) rotate(${f1(this.tilt)}) scale(1.1)` });

    set(this.shadow, { cx: f1(this.x + fc * 8 * s), rx: f1((36 - this.jumpY * 0.3) * s), opacity: f2(0.24 - this.jumpY * 0.003) });

    // shoulders in root space
    const [snx, sny] = rot(SHOULDER_N[0], SHOULDER_N[1] * breathS, leanR);
    const [sfx, sfy] = rot(SHOULDER_F[0], SHOULDER_F[1] * breathS, leanR);
    const toLocalX = (wx: number) => (wx - this.x) / (fc * s);
    const toLocalY = (wy: number) => (wy - this.y) / s;
    const ropeLY = toLocalY(F.ropeY);

    // arm targets
    let hnx: number, hny: number, hfx: number, hfy: number;
    if (holding) {
      hnx = snx + reachN;
      hny = ropeLY + 1.5;
      hfx = sfx + reachF;
      hfy = ropeLY;
      if (m === "dragged") {
        hny = Math.min(hny, sny + 10);
        hfy = Math.min(hfy, sfy + 12);
      }
    } else if (m === "dragged") {
      // let go of the rope: arms flung forward
      const fl = Math.sin(t * 14) * 6;
      hnx = snx + 42;
      hny = sny + 2 + fl;
      hfx = sfx + 35;
      hfy = sfy + 8 - fl;
    } else if (armsUp > 0) {
      // both arms thrown up past the big head (rubber-hose stretch keeps the happy face clear)
      const w = Math.sin(this.celebratePhase * 1.4);
      hnx = snx - 30 + w * 7;
      hny = sny - 76 - Math.abs(w) * 8;
      hfx = sfx + 50 + w * 7;
      hfy = sfy - 72 - Math.abs(w) * 8;
    } else if (sit > 0) {
      hnx = snx + 18;
      hny = toLocalY(groundY) - 4;
      hfx = sfx + 6;
      hfy = toLocalY(groundY) - 6;
    } else {
      // relaxed: hands by the belly, swinging a bit
      const sw = Math.sin(t * 2.2) * 3;
      hnx = snx + 13 + sw;
      hny = sny + 33;
      hfx = sfx + 7 - sw;
      hfy = sny + 32;
    }
    const stretch = armsUp > 0 ? 2.1 : 1;
    const aN = ik2(snx, sny, hnx, hny, UPPER * stretch, FORE * stretch, armsUp > 0 ? -1 : 1);
    const aF = ik2(sfx, sfy, hfx, hfy, UPPER * stretch, FORE * stretch, 1);
    this.hands[0] = [this.x + aN.ex * fc * s, this.y + aN.ey * s];
    this.hands[1] = [this.x + aF.ex * fc * s, this.y + aF.ey * s];

    const seg = (x1: number, y1: number, x2: number, y2: number) => `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`;
    const nU = seg(snx, sny, aN.jx, aN.jy);
    const nF = seg(aN.jx, aN.jy, aN.ex, aN.ey);
    set(P.naUO, { d: nU });
    set(P.naU, { d: nU });
    set(P.naFO, { d: nF });
    set(P.naF, { d: nF });
    set(P.naHighlight, { d: seg(snx + 1, sny - 3, aN.jx + 1, aN.jy - 3) });
    const fU = seg(sfx, sfy, aF.jx, aF.jy);
    const fF = seg(aF.jx, aF.jy, aF.ex, aF.ey);
    set(P.faUO, { d: fU });
    set(P.faU, { d: fU });
    set(P.faFO, { d: fF });
    set(P.faF, { d: fF });
    {
      const lx = (k: number) => aN.jx + (aN.ex - aN.jx) * k;
      const ly = (k: number) => aN.jy + (aN.ey - aN.jy) * k;
      const wd = `M${f1(lx(0.58))} ${f1(ly(0.58))}L${f1(lx(0.82))} ${f1(ly(0.82))}`;
      set(P.wristO, { d: wd });
      set(P.wrist, { d: wd });
      const nx = -(aN.ey - aN.jy), ny = aN.ex - aN.jx, nl = Math.hypot(nx, ny) || 1;
      set(P.wristHi, { d: `M${f1(lx(0.6) + (nx / nl) * 3.5)} ${f1(ly(0.6) + (ny / nl) * 3.5)}L${f1(lx(0.8) + (nx / nl) * 3.5)} ${f1(ly(0.8) + (ny / nl) * 3.5)}` });
    }
    this.poseHand(P.naHand as SVGGElement, aN.jx, aN.jy, aN.ex, aN.ey, holding, armsUp > 0);
    this.poseHand(P.faHand as SVGGElement, aF.jx, aF.jy, aF.ex, aF.ey, holding, armsUp > 0);

    // legs
    const hipRot = leanR * 0.35;
    const [hnX, hnY] = rot(HIP_N[0], HIP_N[1], hipRot);
    const [hfX, hfY] = rot(HIP_F[0], HIP_F[1], hipRot);
    const fN = this.feet[0];
    const fF2 = this.feet[1];
    const lN = ik2(hnX, hnY, toLocalX(fN.x), toLocalY(fN.y) - 5, THIGH, SHIN, -1);
    const lF = ik2(hfX, hfY, toLocalX(fF2.x), toLocalY(fF2.y) - 5, THIGH, SHIN, -1);
    const tN = seg(hnX, hnY, lN.jx, lN.jy);
    const sN = seg(lN.jx, lN.jy, lN.ex, lN.ey);
    set(P.nlTO, { d: tN });
    set(P.nlT, { d: tN });
    set(P.nlSO, { d: sN });
    set(P.nlS, { d: sN });
    set(P.mudLeg, { d: sN, opacity: f2(this.mud * 0.85) });
    const tF = seg(hfX, hfY, lF.jx, lF.jy);
    const sF = seg(lF.jx, lF.jy, lF.ex, lF.ey);
    set(P.flTO, { d: tF });
    set(P.flT, { d: tF });
    set(P.flSO, { d: sF });
    set(P.flS, { d: sF });
    const footAng = (ft: Foot) => (m === "dragged" ? 50 : ft.lift * 28);
    set(P.nlFoot, { transform: `translate(${f1(lN.ex)} ${f1(lN.ey + 5)}) rotate(${f1(footAng(fN))})` });
    set(P.flFoot, { transform: `translate(${f1(lF.ex)} ${f1(lF.ey + 5)}) rotate(${f1(footAng(fF2))})` });

    // tail
    this.renderTail(t, dt, lean, groundY, m);

    // face render
    this.renderFace(blinkAmt);
    set(P.mudTorso, { opacity: f2(this.mud) });
    set(P.mudHead, { opacity: f2(this.mud * 0.9) });

    // label (world space, above the head)
    if (this.label) {
      const hx = this.x + fc * (rot(NECK[0] + 22, NECK[1] - 40, leanR)[0]) * s;
      const hy = this.y + rot(NECK[0] + 22, NECK[1] - 40, leanR)[1] * s - 26;
      set(this.label.g, { transform: `translate(${f1(hx)} ${f1(Math.min(hy, this.y - 128 * s) - 4)}) scale(${this.labelScale})` });
    }
  }

  setLabelVisible(v: boolean) {
    if (this.label) this.label.g.style.opacity = v ? "1" : "0";
  }

  protected poseHand(h: SVGGElement, jx: number, jy: number, ex: number, ey: number, grip: boolean, open: boolean) {
    const ang = Math.atan2(ey - jy, ex - jx) * DEG;
    set(h, { transform: `translate(${f1(ex)} ${f1(ey)}) rotate(${f1(ang)})` });
    const x = h as unknown as { _pads: SVGCircleElement[]; _fingers: SVGPathElement[] };
    const spread = open ? 1 : grip ? 0 : 0.5;
    for (let i = 0; i < 4; i++) {
      const a = (-0.9 + i * 0.6) * (0.55 + spread * 0.6);
      const len = grip ? 7.5 : 10 + spread * 3;
      // gripping fingers curl down over the rope (local +y after rotation)
      const px = grip ? 4 + Math.cos(a) * 3 : Math.cos(a) * len;
      const py = grip ? 2 + i * 2.6 - 2 : Math.sin(a) * len;
      set(x._fingers[i], { d: `M0 0L${f1(px)} ${f1(py)}` });
      set(x._pads[i], { cx: f1(px), cy: f1(py) });
    }
  }

  protected tailPts = new Float64Array((TAIL_SEGS + 1) * 2);
  protected renderTail(t: number, _dt: number, lean: number, groundY: number, m: GeckoMode) {
    const P = this.parts;
    const s = this.s;
    const pts = this.tailPts;
    const agit = m === "celebrate" ? 1.6 : m === "pull" ? 0.6 + this.heave : m === "dragged" ? 1.4 : 0.4;
    // base behind pelvis, rotated a little with lean
    const [bx, by] = rot(-18, 2, (lean / DEG) * 0.4);
    let x = bx;
    let y = by;
    pts[0] = x;
    pts[1] = y;
    let ang = (m === "dragged" ? 175 : m === "sit" ? 170 : 155) / DEG + (lean / DEG) * 0.35;
    const groundLocal = (groundY - this.y) / s;
    const curl = m === "celebrate" ? 15 : m === "pull" ? 11 - this.heave * 4 : 9;
    for (let i = 1; i <= TAIL_SEGS; i++) {
      const wave = Math.sin(t * (2.4 + agit) - i * 0.6) * (3 + agit * 4) + noise1(t * 1.3 + i * 0.3) * 3;
      ang += (curl * (i > 3 ? 1.2 : 0.4) + wave) / DEG;
      x += Math.cos(ang) * TAIL_LEN;
      y += Math.sin(ang) * TAIL_LEN;
      const w = this.tailW(i);
      if (y > groundLocal - w) {
        y = groundLocal - w;
        ang = Math.min(ang, Math.PI);
      }
      pts[i * 2] = x;
      pts[i * 2 + 1] = y;
    }
    // outline polygon from spine + normals
    const n = TAIL_SEGS + 1;
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(n - 1, i + 1);
      const dx = pts[i1 * 2] - pts[i0 * 2];
      const dy = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const w = this.tailW(i);
      left.push(pts[i * 2] + nx * w, pts[i * 2 + 1] + ny * w);
      right.push(pts[i * 2] - nx * w, pts[i * 2 + 1] - ny * w);
    }
    const poly: number[] = [...left];
    // round tip
    poly.push(pts[(n - 1) * 2] + (pts[(n - 1) * 2] - pts[(n - 2) * 2]) * 0.3, pts[(n - 1) * 2 + 1] + (pts[(n - 1) * 2 + 1] - pts[(n - 2) * 2 + 1]) * 0.3);
    for (let i = n - 1; i >= 0; i--) poly.push(right[i * 2], right[i * 2 + 1]);
    const d = smoothPath(poly, poly.length / 2, true, 0.9);
    set(P.tailO, { d });
    set(P.tailF, { d });
    // belly-side shade line
    let sd = "";
    for (let i = 1; i < n - 1; i++) sd += `${i === 1 ? "M" : "L"}${f1(right[i * 2] * 0.6 + pts[i * 2] * 0.4)} ${f1(right[i * 2 + 1] * 0.6 + pts[i * 2 + 1] * 0.4)}`;
    set(P.tailShade, { d: sd });
    const spots = P.tailSpots.children;
    for (let k = 0; k < spots.length; k++) {
      const i = 2 + k * 2;
      const dx = pts[(i + 1) * 2] - pts[i * 2];
      const dy = pts[(i + 1) * 2 + 1] - pts[i * 2 + 1];
      const a = Math.atan2(dy, dx) * DEG;
      set(spots[k], { transform: `translate(${f1(left[i * 2] * 0.45 + pts[i * 2] * 0.55)} ${f1(left[i * 2 + 1] * 0.45 + pts[i * 2 + 1] * 0.55)}) rotate(${f1(a)})` });
    }
  }

  protected tailW(i: number) {
    const k = i / TAIL_SEGS;
    return lerp(12.5, 2.4, Math.pow(k, 0.8));
  }

  protected renderFace(blinkAmt: number) {
    const P = this.parts;
    const F = this.face;
    const [ex, ey] = EYE;
    const R = EYE_R;
    // pupil
    const pw = lerp(1.6, 8.4, F.pupilW) * F.pupilScale;
    const ph = lerp(10.6, 8.6, F.pupilW) * F.pupilScale;
    const px = ex + F.lookX * 4.2;
    const py = ey + F.lookY * 3.6;
    set(P.pupil, { cx: f1(px), cy: f1(py), rx: f1(pw), ry: f1(ph) });
    set(P.hl1, { cx: f1(ex - 4.6 + F.lookX * 1.2), cy: f1(ey - 5.6) });
    set(P.hl2, { cx: f1(ex + 4.4 + F.lookX), cy: f1(ey + 4.8) });
    // upper lid
    const lt = clamp(Math.max(F.lidTop, blinkAmt), 0, 1);
    const k = F.lidAngle * 0.78;
    const y0 = ey - R + 2 * R * lt;
    const xa = ex - R - 3;
    const xb = ex + R + 3;
    const ya = y0 + k * (xa - ex);
    const yb = y0 + k * (xb - ex);
    const sag = 2.6 * (1 - lt);
    set(P.lid, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}L${f1(xb)} ${f1(ey - R - 8)}L${f1(xa)} ${f1(ey - R - 8)}Z` });
    set(P.lidLine, { d: `M${f1(xa)} ${f1(ya)}Q${f1(ex)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}`, opacity: lt > 0.04 ? 1 : 0 });
    // lower lid
    const lb = F.lidBottom;
    const yl = ey + R - 2 * R * lb * 0.7;
    set(P.lidLo, { d: `M${f1(xa)} ${f1(ey + R + 6)}L${f1(xa)} ${f1(yl + 2)}Q${f1(ex)} ${f1(yl - 4 * lb)} ${f1(xb)} ${f1(yl + 2)}L${f1(xb)} ${f1(ey + R + 6)}Z` });
    // far eye mirrors (with the same lid)
    const [fx0, fy0] = FAR_EYE;
    const fR = FAR_EYE_R;
    const fy = fy0 - fR + 2 * fR * lt;
    set(P.farPupil, { cx: f1(fx0 + F.lookX * 3), cy: f1(fy0 + F.lookY * 3), rx: f1(pw * 0.8), ry: f1(ph * 0.85) });
    set(P.farLid, { d: `M${fx0 - fR - 3} ${f1(fy + k * (-fR - 3))}L${fx0 + fR + 3} ${f1(fy + k * (fR + 3))}L${fx0 + fR + 3} ${fy0 - fR - 8}L${fx0 - fR - 3} ${fy0 - fR - 8}Z` });
    set(P.farLidLine, { d: `M${fx0 - fR - 3} ${f1(fy + k * (-fR - 3))}L${fx0 + fR + 3} ${f1(fy + k * (fR + 3))}`, opacity: lt > 0.04 ? 1 : 0 });
    // happy ^^ crossfade
    set(P.eyeIn, { opacity: f2(1 - F.happy) });
    set(P.happy, { opacity: f2(F.happy) });
    // brow
    set(P.brow, { transform: `translate(0 ${f1(F.browY * 4.2)}) rotate(${f1(F.brow * 27)} ${ex} ${ey - R - 6})` });
    // tear
    const tc = ((this.phase * 0.37 + performance.now() / 1000) % 1.3) / 1.3;
    set(P.tear, { transform: `translate(${f1(ex - 3 - tc * 4)} ${f1(ey + R + 2 + tc * 24)}) scale(${f1(0.9 + tc * 0.3)})`, opacity: f2(F.tear * (tc < 0.85 ? 1 : (1 - tc) / 0.15)) });
    // mouth
    const sm = F.smile;
    const op = F.open;
    const S = [58, -5 - sm * 1];
    const C = [19, -1 - sm * 8.5];
    const M1 = [38, -1 + sm * 4];
    const S2 = [54, -2];
    const M2 = [36, -1 + op * 22 + sm * 3];
    const up = `M${f1(S[0])} ${f1(S[1])}Q${f1(M1[0])} ${f1(M1[1])} ${f1(C[0])} ${f1(C[1])}`;
    set(P.lipUp, { d: up });
    const interior = `${up}Q${f1(M2[0])} ${f1(M2[1])} ${f1(S2[0])} ${f1(S2[1])}Z`;
    const isOpen = op > 0.035;
    set(P.mouthIn, { d: interior, opacity: isOpen ? 1 : 0 });
    set(P.mouthClipPath, { d: interior });
    set(P.lipLo, { d: `M${f1(C[0])} ${f1(C[1])}Q${f1(M2[0])} ${f1(M2[1])} ${f1(S2[0])} ${f1(S2[1])}`, opacity: isOpen ? 1 : 0 });
    set(P.tongue, { cy: f1(-1 + op * 14), rx: f1(9 + F.tongue * 4), ry: f1(3 + op * 5 * (0.4 + F.tongue)), opacity: f2(Math.min(1, F.tongue * 1.4 + op * 0.4)) });
    const teethW = (3 + op * 4) * F.teeth;
    set(P.teeth, { d: `M${f1(S[0] - 2)} ${f1(S[1] + 1.5)}Q${f1(M1[0])} ${f1(M1[1] + 2)} ${f1(C[0] + 2)} ${f1(C[1] + 1.5)}`, "stroke-width": f1(teethW * 1.6), opacity: F.teeth > 0.05 ? 1 : 0 });
    set(P.teethGap, { d: `M${f1(S[0] - 2)} ${f1(S[1] + 1.5)}Q${f1(M1[0])} ${f1(M1[1] + 2)} ${f1(C[0] + 2)} ${f1(C[1] + 1.5)}`, "stroke-width": f1(teethW * 1.6), opacity: F.teeth > 0.3 ? 0.7 : 0 });
    set(P.crease, { d: `M${f1(C[0] + 3)} ${f1(C[1] - 3.5 - sm * 1.5)}Q${f1(C[0] - 2.5)} ${f1(C[1])} ${f1(C[0] + 2.5)} ${f1(C[1] + 3.5)}` });
    set(P.cheek, { rx: f1(9 + F.puff * 4), ry: f1(6 + F.puff * 3), cy: f1(-7 - F.puff * 1.5), opacity: f2(0.35 + F.puff * 0.35) });
    set(P.blush, { opacity: f2(F.blush * 0.55) });
  }
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
