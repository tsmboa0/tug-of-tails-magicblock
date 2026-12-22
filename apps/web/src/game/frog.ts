// The frog: the gecko's rig (skeleton, IK, footwork, poses and face rig) drawn as an upright cartoon frog.
// A wide, flat head that runs straight into the body, big domed eyes on top (the far one peeking up behind), a grin
// from ear to ear, a throat sac that balloons when it croaks, skinny arms, chunky thighs and sticky toe pads. No tail.
// Frogs really do come in every colour (dart frogs are blue, red, yellow…), so a frog wears its token's colour, with
// dart-frog spots, a tree frog's stripe or plain skin from its seed; green frogs get a red-eyed tree frog's eyes.
// Local space as the gecko: faces +x, y down, origin at the pelvis; the head is authored around the neck joint.
import { Gecko, GROUND, type GeckoMode } from "./gecko";
import { el, g, set, nextId } from "./svg";
import { clamp, f1 } from "./math";

// --- head (neck joint at the origin): low and wide, overlapping the top of the body so there's no neck
const HEAD_D = "M-14 8C-22-2-20-20-8-27C4-33 22-33 38-29C50-26 59-20 62-12C64-5 60 1 53 4C42 9 26 11 10 11C-1 11-10 11-14 8Z";
const NE: [number, number] = [27, -31];
const NE_R = 13;
const NB_R = 10.2;
const FE: [number, number] = [7, -34];
const FE_R = 11.4;
const FB_R = 8.6;
/** Dart-frog spots on the head and on the back. */
const HEAD_SPOTS = [[-6, -16, 4.2], [6, -22, 3], [-13, -4, 3.4], [44, -21, 2.6], [36, -10, 2.2]] as const;
const BACK_SPOTS = [[-27, -30, 4.2], [-29, -13, 3.6], [-21, -45, 3.2], [-31, 1, 3]] as const;
// --- body (pelvis at the origin): the dog's frame, so the jersey and badge sit the same
const TORSO_D = "M-26 6C-38-10-35-38-18-53C-8-62 12-62 22-51C35-39 38-12 28 5C18 18-16 20-26 6Z";
const CHEST_D = "M4-49C16-50 26-44 29-34C31-24 26-14 18-12C10-11 3-20 2-31C1-39 1-46 4-49Z";

export class Frog extends Gecko {
  // Set while the base constructor builds the frog, so `declare`d: a field initialiser would wipe them.
  declare private pattern: number;
  declare private croak: number;

  // ------------------------------------------------------------------ build
  protected override build() {
    const { layers, defs, teamColor, teamDark } = this.o;
    const P = this.parts;
    const uid = nextId("fr");
    this.pattern = Math.floor(this.rand() * 3);
    this.croak = this.rand() * 10;

    const bodyGrad = el("linearGradient", { id: `${uid}-bg`, x1: 0, y1: -70, x2: 0, y2: 16, gradientUnits: "userSpaceOnUse" }, defs);
    P.bg0 = el("stop", { offset: 0 }, bodyGrad);
    P.bg1 = el("stop", { offset: 0.55 }, bodyGrad);
    P.bg2 = el("stop", { offset: 1 }, bodyGrad);
    const headGrad = el("linearGradient", { id: `${uid}-hg`, x1: 10, y1: -40, x2: 18, y2: 12, gradientUnits: "userSpaceOnUse" }, defs);
    P.hg0 = el("stop", { offset: 0 }, headGrad);
    P.hg1 = el("stop", { offset: 0.55 }, headGrad);
    P.hg2 = el("stop", { offset: 1 }, headGrad);
    const irisGrad = el("radialGradient", { id: `${uid}-ig`, cx: 0.4, cy: 0.36, r: 0.7 }, defs);
    P.ig0 = el("stop", { offset: 0 }, irisGrad);
    P.ig1 = el("stop", { offset: 0.6 }, irisGrad);
    P.ig2 = el("stop", { offset: 1 }, irisGrad);
    const nearBall = el("clipPath", { id: `${uid}-nb` }, defs);
    el("circle", { cx: NE[0], cy: NE[1], r: NB_R - 0.4 }, nearBall);
    const farBall = el("clipPath", { id: `${uid}-fb` }, defs);
    el("circle", { cx: FE[0], cy: FE[1], r: FB_R - 0.4 }, farBall);
    const mouthClip = el("clipPath", { id: `${uid}-mc` }, defs);
    P.mouthClipPath = el("path", { d: "" }, mouthClip);
    const badgeClip = el("clipPath", { id: `${uid}-bc` }, defs);
    el("circle", { cx: 0, cy: 0, r: 11.2 }, badgeClip);
    const headClip = el("clipPath", { id: `${uid}-hc` }, defs);
    el("path", { d: HEAD_D }, headClip);
    const torsoClip = el("clipPath", { id: `${uid}-tc` }, defs);
    el("path", { d: TORSO_D }, torsoClip);

    this.shadow = el("ellipse", { cx: 0, cy: GROUND + 3, rx: 38 * this.s, ry: 7.5, fill: "#3b2210", opacity: 0.22 }, layers.shadow);

    // ---------- back root
    const rb = g(layers.back);
    this.roots.push(rb);
    P.rootB = rb;

    // far arm (behind the body): a frog's arms are skinny
    const farArm = g(rb);
    P.faUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 15.5 }, farArm);
    P.faFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14 }, farArm);
    P.faU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 10.6 }, farArm);
    P.faF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 9.4 }, farArm);
    P.faHand = this.buildHand(farArm, true);

    // far leg: big thighs, slim shins
    const farLeg = g(rb);
    P.flTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 27 }, farLeg);
    P.flSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 18.5 }, farLeg);
    P.flT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 21.5 }, farLeg);
    P.flS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 13.5 }, farLeg);
    P.flFoot = this.buildFoot(farLeg, true);

    // torso
    const torso = g(rb);
    P.torso = torso;
    P.body = el("path", { d: TORSO_D, "stroke-width": 5.5, "stroke-linejoin": "round", fill: `url(#${uid}-bg)`, "paint-order": "stroke" }, torso);
    const skin = g(torso, { "clip-path": `url(#${uid}-tc)` });
    P.backSpots = g(skin, { opacity: 0 });
    for (const [cx, cy, r] of BACK_SPOTS) el("circle", { cx, cy, r }, P.backSpots);
    P.chest = el("path", { d: CHEST_D }, skin);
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
    P.rim = el("path", { d: "M-28-18C-30-32-25-45-15-52", fill: "none", stroke: "#ffffff", "stroke-width": 2.6, "stroke-linecap": "round", opacity: 0.3 }, torso);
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
    const head = g(P.head, { transform: "translate(-2 6) scale(1.12)" });
    // the far eye peeks up over the top of the head, behind it
    const farEye = g(head);
    P.farSockO = el("circle", { cx: FE[0], cy: FE[1], r: FE_R, "stroke-width": 4.6 }, farEye);
    P.farEyeIn = g(farEye);
    el("circle", { cx: FE[0], cy: FE[1], r: FB_R, fill: `url(#${uid}-ig)`, stroke: "#2a1a10", "stroke-width": 1.8 }, P.farEyeIn);
    P.farPupil = el("ellipse", { cx: FE[0], cy: FE[1], rx: 4.4, ry: 2.4, fill: "#120806", "clip-path": `url(#${uid}-fb)` }, P.farEyeIn);
    P.farHl = el("circle", { r: 1.8, fill: "#fff" }, P.farEyeIn);
    P.farLid = el("path", { "clip-path": `url(#${uid}-fb)` }, P.farEyeIn);
    P.farLidLine = el("path", { fill: "none", "stroke-width": 2.2, "stroke-linecap": "round", "clip-path": `url(#${uid}-fb)` }, P.farEyeIn);
    P.farHappy = el("path", { d: `M${FE[0] - 6} ${FE[1] + 2}Q${FE[0]} ${FE[1] - 5} ${FE[0] + 6} ${FE[1] + 2}`, fill: "none", "stroke-width": 3.4, "stroke-linecap": "round", opacity: 0 }, farEye);
    // head silhouette: outline pass, then fill pass, for one clean contour
    P.headO = el("path", { d: HEAD_D, fill: "none", "stroke-width": 5.5, "stroke-linejoin": "round" }, head);
    P.headF = el("path", { d: HEAD_D, fill: `url(#${uid}-hg)` }, head);
    const headSkin = g(head, { "clip-path": `url(#${uid}-hc)` });
    // pale jaw and throat
    P.jawPale = el("path", { d: "M-16 6C4 6 28 6 58-2L64 14L-20 14Z" }, headSkin);
    P.headSpots = g(headSkin, { opacity: 0 });
    for (const [cx, cy, r] of HEAD_SPOTS) el("circle", { cx, cy, r }, P.headSpots);
    P.stripe = el("path", { d: "M-16-12C-2-15 10-16 18-20", fill: "none", "stroke-width": 3.4, "stroke-linecap": "round", opacity: 0 }, headSkin);
    P.cheek = el("ellipse", { cx: 40, cy: -10, rx: 7, ry: 4.5, opacity: 0.35 }, head);
    P.blush = el("ellipse", { cx: 40, cy: -12, rx: 6.4, ry: 3.6, fill: "#ff6b81", opacity: 0 }, head);
    // the throat sac, under the jaw: it balloons when the frog croaks
    P.sac = el("ellipse", { cx: 30, cy: 8, rx: 12, ry: 6, "stroke-width": 2.6, opacity: 0 }, head);
    P.sacShine = el("ellipse", { cx: 26, cy: 5, rx: 4, ry: 1.8, fill: "#fff", opacity: 0 }, head);
    // nostrils
    el("ellipse", { cx: 54.5, cy: -19.5, rx: 1.4, ry: 1, fill: "#2a1a10", opacity: 0.7 }, head);
    el("ellipse", { cx: 58.6, cy: -17.6, rx: 1.3, ry: 0.9, fill: "#2a1a10", opacity: 0.7 }, head);
    // mouth: a grin from the snout back under the eye
    const mouth = g(head);
    P.mouthIn = el("path", { fill: "#5a1a22" }, mouth);
    const mclip = g(mouth, { "clip-path": `url(#${uid}-mc)` });
    P.tongue = el("ellipse", { cx: 36, cy: 2, rx: 10, ry: 4, fill: "#ff7d95" }, mclip);
    P.lipUp = el("path", { fill: "none", "stroke-width": 2.8, "stroke-linecap": "round", "stroke-linejoin": "round" }, mouth);
    P.lipLo = el("path", { fill: "none", "stroke-width": 2.4, "stroke-linecap": "round" }, mouth);
    P.tongueOut = el("path", { fill: "#ff7d95", stroke: "#2a1a10", "stroke-width": 2, "stroke-linejoin": "round", opacity: 0 }, head);
    // near eye: a dome on top of the head with the eyeball in it
    const eye = g(head);
    P.sockO = el("circle", { cx: NE[0], cy: NE[1], r: NE_R, "stroke-width": 4.8 }, eye);
    P.sockShine = el("path", { d: `M${NE[0] - 8} ${NE[1] - 7}A${NE_R - 2} ${NE_R - 2} 0 0 1 ${NE[0] + 3} ${NE[1] - 11}`, fill: "none", stroke: "#fff", "stroke-width": 2.2, "stroke-linecap": "round", opacity: 0.4 }, eye);
    P.eyeIn = g(eye);
    P.ball = el("circle", { cx: NE[0], cy: NE[1], r: NB_R, fill: `url(#${uid}-ig)`, stroke: "#2a1a10", "stroke-width": 2 }, P.eyeIn);
    P.pupil = el("ellipse", { cx: NE[0], cy: NE[1], rx: 5.2, ry: 2.8, fill: "#120806", "clip-path": `url(#${uid}-nb)` }, P.eyeIn);
    P.hl1 = el("circle", { r: 2.6, fill: "#fff" }, P.eyeIn);
    P.hl2 = el("circle", { r: 1.2, fill: "#fff", opacity: 0.85 }, P.eyeIn);
    P.lidLo = el("path", { "clip-path": `url(#${uid}-nb)` }, P.eyeIn);
    P.lid = el("path", { "clip-path": `url(#${uid}-nb)` }, P.eyeIn);
    P.lidLine = el("path", { fill: "none", "stroke-width": 2.4, "stroke-linecap": "round", "clip-path": `url(#${uid}-nb)` }, P.eyeIn);
    P.happy = el("path", { d: `M${NE[0] - 7} ${NE[1] + 2.5}Q${NE[0]} ${NE[1] - 6.5} ${NE[0] + 7} ${NE[1] + 2.5}`, fill: "none", "stroke-width": 3.8, "stroke-linecap": "round", opacity: 0 }, eye);
    P.tear = el("path", { d: "M0-6C2.6-2 3.6 0 3.6 1.6a3.6 3.6 0 0 1-7.2 0C-3.6 0-2.6-2 0-6Z", fill: "#8fdcff", stroke: "#2a6f9c", "stroke-width": 1.4, opacity: 0 }, head);
    P.shine = el("ellipse", { cx: 46, cy: -24, rx: 7, ry: 2.6, fill: "#fff", opacity: 0.3, transform: "rotate(12 46 -24)" }, head);
    P.mudHead = g(head, { opacity: 0 });
    for (const [cx, cy, rx, ry] of [[46, -6, 8, 5], [30, 2, 7, 4], [-8, -8, 7, 5], [52, -14, 4, 3]] as const)
      el("ellipse", { cx, cy, rx, ry, fill: "#5b3a1f" }, P.mudHead);
    el("path", { d: "M44-2q1 6-1 9", stroke: "#5b3a1f", "stroke-width": 3, "stroke-linecap": "round", fill: "none" }, P.mudHead);

    // near leg (in front of the body)
    const nearLeg = g(rb);
    P.nlTO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 28 }, nearLeg);
    P.nlSO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 19.5 }, nearLeg);
    P.nlT = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 22.5 }, nearLeg);
    P.nlS = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14.5 }, nearLeg);
    P.nlFoot = this.buildFoot(nearLeg, false);
    P.mudLeg = el("path", { fill: "none", stroke: "#5b3a1f", "stroke-width": 14.5, "stroke-linecap": "round", opacity: 0 }, nearLeg);

    // ---------- front root (above the rope): near arm
    const rf = g(layers.front);
    this.roots.push(rf);
    P.rootF = rf;
    P.naUO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 16 }, rf);
    P.naFO = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 14.5 }, rf);
    P.naU = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 11.1 }, rf);
    P.naF = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 9.9 }, rf);
    P.naHighlight = el("path", { "stroke-linecap": "round", fill: "none", "stroke-width": 2, stroke: "#fff", opacity: 0.35 }, rf);
    P.wristO = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 15, stroke: "#2a1a10" }, rf);
    P.wrist = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 11, stroke: teamColor }, rf);
    P.wristHi = el("path", { "stroke-linecap": "butt", fill: "none", "stroke-width": 2, stroke: "#ffffff", opacity: 0.6 }, rf);
    P.naHand = this.buildHand(rf, false);

    this.buildLabel(layers.label);
    this.applyPalette();
  }

  /** Green frogs get a red-eyed tree frog's eyes; everyone else a gold one. */
  private irisColors(): [string, string, string] {
    const h = ((this.pal.hue % 360) + 360) % 360;
    return h >= 80 && h < 170 ? ["#ff8a6b", "#e8332a", "#8e1511"] : ["#ffe98d", "#f4b83a", "#b06a12"];
  }

  protected override applyPalette() {
    const P = this.parts;
    if (!P.body) return;
    const c = this.pal;
    set(P.bg0, { "stop-color": c.skinLight });
    set(P.bg1, { "stop-color": c.skin });
    set(P.bg2, { "stop-color": c.skinShade });
    set(P.hg0, { "stop-color": c.skinLight });
    set(P.hg1, { "stop-color": c.skin });
    set(P.hg2, { "stop-color": c.skinShade });
    const [i0, i1, i2] = this.irisColors();
    set(P.ig0, { "stop-color": i0 });
    set(P.ig1, { "stop-color": i1 });
    set(P.ig2, { "stop-color": i2 });
    for (const k of ["body", "jerseyOutline", "headO", "lidLine", "farLidLine", "happy", "farHappy", "lipUp", "lipLo", "badgeRing", "sac"]) set(P[k], { stroke: c.outline });
    set(P.chest, { fill: c.belly });
    set(P.jawPale, { fill: c.belly });
    set(P.sac, { fill: c.belly });
    set(P.sockO, { fill: c.skin, stroke: c.outline });
    set(P.farSockO, { fill: c.skinShade, stroke: c.outline });
    set(P.lid, { fill: c.skin });
    set(P.farLid, { fill: c.skinShade });
    set(P.lidLo, { fill: c.skinLight });
    set(P.cheek, { fill: c.skinLight });
    // pattern: dart-frog spots, a tree frog's pale stripe, or plain
    set(P.headSpots, { fill: c.spots, opacity: this.pattern === 0 ? 0.9 : 0 });
    set(P.backSpots, { fill: c.spots, opacity: this.pattern === 0 ? 0.9 : 0 });
    set(P.stripe, { stroke: c.belly, opacity: this.pattern === 1 ? 0.95 : 0 });
    for (const k of ["faUO", "faFO", "flTO", "flSO", "nlTO", "nlSO", "naUO", "naFO"]) set(P[k], { stroke: c.outline });
    for (const k of ["faU", "faF", "flT", "flS"]) set(P[k], { stroke: c.skinShade });
    for (const k of ["nlT", "nlS", "naU", "naF"]) set(P[k], { stroke: c.skin });
    // the gecko's sticky toe pads suit a frog: the base paints them in the skin's colours
    this.paintHand(P.faHand as SVGGElement, true);
    this.paintHand(P.naHand as SVGGElement, false);
    this.paintFoot(P.flFoot as SVGGElement, true);
    this.paintFoot(P.nlFoot as SVGGElement, false);
  }

  // ------------------------------------------------------------------ no tail: the throat sac instead
  /** Called every frame by the rig. A frog has no tail; this is where it croaks: the sac balloons in time while it
   *  celebrates, puffs a little when it strains, and stays tucked away otherwise. */
  protected override renderTail(_t: number, dt: number, _lean: number, _groundY: number, m: GeckoMode) {
    if (!(dt > 0)) dt = 1 / 60;
    const P = this.parts;
    const emo = this.emotion;
    this.croak += dt * (m === "celebrate" ? 5.2 : 3);
    const pulse = (Math.sin(this.croak) + 1) / 2;
    const fill = m === "celebrate" || emo === "joy" ? 0.45 + pulse * 0.75 : emo === "beast" || emo === "strain" ? 0.35 : this.face.puff * 0.8;
    const k = clamp(fill, 0, 1.2);
    set(P.sac, { rx: f1(8 + k * 9), ry: f1(4 + k * 6), cy: f1(7 + k * 3.5), opacity: k > 0.06 ? 1 : 0 });
    set(P.sacShine, { cx: f1(26 - k * 2), cy: f1(4 + k * 1.5), opacity: k > 0.3 ? f2(0.25 + k * 0.3) : 0 });
  }

  // ------------------------------------------------------------------ face
  protected override renderFace(blinkAmt: number) {
    const P = this.parts;
    const F = this.face;
    const [ex, ey] = NE;
    const R = NB_R;
    // the pupil is a wide bar that rounds out with surprise; both eyes look the same way
    const px = ex + F.lookX * 2.6;
    const py = ey + F.lookY * 2.4;
    const pw = clamp(F.pupilW, 0.15, 1);
    set(P.pupil, { cx: f1(px), cy: f1(py), rx: f1((4.6 + pw * 1.4) * F.pupilScale), ry: f1((1.3 + pw * 3.4) * F.pupilScale) });
    set(P.hl1, { cx: f1(px - 2.6), cy: f1(py - 3.4) });
    set(P.hl2, { cx: f1(px + 2.8), cy: f1(py + 2.4) });
    const [fx, fy] = FE;
    set(P.farPupil, { cx: f1(fx + F.lookX * 2.1), cy: f1(fy + F.lookY * 1.9), rx: f1((3.8 + pw * 1.1) * F.pupilScale), ry: f1((1.1 + pw * 2.7) * F.pupilScale) });
    set(P.farHl, { cx: f1(fx + F.lookX * 2.1 - 2), cy: f1(fy + F.lookY * 1.9 - 2.6) });
    // lids: an upper lid comes down over each eyeball, slanting with the mood
    const lt = clamp(Math.max(F.lidTop, blinkAmt), 0, 1);
    const lid = (cx: number, cy: number, r: number) => {
      const k = F.lidAngle * 0.7;
      const y0 = cy - r + 2 * r * lt;
      const xa = cx - r - 3;
      const xb = cx + r + 3;
      const ya = y0 + k * (xa - cx);
      const yb = y0 + k * (xb - cx);
      const sag = 2 * (1 - lt);
      return {
        fill: `M${f1(xa)} ${f1(ya)}Q${f1(cx)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}L${f1(xb)} ${f1(cy - r - 8)}L${f1(xa)} ${f1(cy - r - 8)}Z`,
        line: `M${f1(xa)} ${f1(ya)}Q${f1(cx)} ${f1(y0 + sag)} ${f1(xb)} ${f1(yb)}`,
      };
    }
    const near = lid(ex, ey, R);
    set(P.lid, { d: near.fill });
    set(P.lidLine, { d: near.line, opacity: lt > 0.04 ? 1 : 0 });
    const far = lid(fx, fy, FB_R);
    set(P.farLid, { d: far.fill });
    set(P.farLidLine, { d: far.line, opacity: lt > 0.04 ? 1 : 0 });
    const lb = F.lidBottom;
    const yl = ey + R - 2 * R * lb * 0.6;
    set(P.lidLo, { d: `M${f1(ex - R - 3)} ${f1(ey + R + 6)}L${f1(ex - R - 3)} ${f1(yl + 2)}Q${f1(ex)} ${f1(yl - 4 * lb)} ${f1(ex + R + 3)} ${f1(yl + 2)}L${f1(ex + R + 3)} ${f1(ey + R + 6)}Z` });
    set(P.eyeIn, { opacity: f2(1 - F.happy) });
    set(P.farEyeIn, { opacity: f2(1 - F.happy) });
    set(P.happy, { opacity: f2(F.happy) });
    set(P.farHappy, { opacity: f2(F.happy) });
    // tear
    const tc = ((this.phase * 0.37 + performance.now() / 1000) % 1.3) / 1.3;
    set(P.tear, { transform: `translate(${f1(ex + 2 - tc * 3)} ${f1(ey + NE_R + 2 + tc * 20)}) scale(${f1(0.9 + tc * 0.3)})`, opacity: f2(F.tear * (tc < 0.85 ? 1 : (1 - tc) / 0.15)) });
    // mouth: a long grin from the snout back under the eye; the jaw drops to open it wide
    const sm = F.smile;
    const op = F.open;
    const Sx = 59;
    const Sy = -6;
    const Cx = 14;
    const Cy = -3 - sm * 5 + Math.max(0, -sm) * 3;
    const upMid = [36, 1 - sm * 2 + Math.max(0, -sm) * 3 - op * 1];
    const loMid = [34, 3 + op * 16];
    const Jx = Sx - 4;
    const Jy = Sy + 3 + op * 6;
    set(P.lipUp, { d: `M${Sx} ${Sy}Q${f1(upMid[0])} ${f1(upMid[1])} ${f1(Cx)} ${f1(Cy)}`, "stroke-width": f1(2.8 + F.teeth * 1.2) });
    const interior = `M${Sx} ${Sy}Q${f1(upMid[0])} ${f1(upMid[1])} ${f1(Cx)} ${f1(Cy)}Q${f1(loMid[0])} ${f1(loMid[1])} ${f1(Jx)} ${f1(Jy)}Z`;
    const isOpen = op > 0.04;
    set(P.mouthIn, { d: interior, opacity: isOpen ? 1 : 0 });
    set(P.mouthClipPath, { d: interior });
    set(P.lipLo, { d: `M${f1(Cx)} ${f1(Cy)}Q${f1(loMid[0])} ${f1(loMid[1])} ${f1(Jx)} ${f1(Jy)}`, opacity: isOpen ? 1 : 0 });
    set(P.tongue, { cy: f1(2 + op * 9), rx: f1(9 + F.tongue * 3), ry: f1(3 + op * 4), opacity: f2(Math.min(1, F.tongue * 1.3 + op * 0.6)) });
    // a big happy frog sticks its tongue out
    const out = clamp((F.tongue - 0.4) / 0.6, 0, 1) * clamp(op / 0.3, 0, 1);
    if (out > 0.02) {
      const L = 6 + out * 12;
      set(P.tongueOut, { d: `M42 ${f1(Jy - 1)}C40 ${f1(Jy + L * 0.7)} 45 ${f1(Jy + L)} 49 ${f1(Jy + L)}C53 ${f1(Jy + L)} 55 ${f1(Jy + L * 0.6)} 52 ${f1(Jy - 1)}Z`, opacity: 1 });
    } else set(P.tongueOut, { opacity: 0 });
    set(P.cheek, { rx: f1(7 + F.puff * 2.6), ry: f1(4.5 + F.puff * 2), opacity: f2(0.32 + F.puff * 0.35) });
    set(P.blush, { opacity: f2(F.blush * 0.55) });
  }
}

const f2 = (n: number) => (Math.round(n * 100) / 100).toString();
