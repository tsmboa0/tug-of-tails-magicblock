// The golden-hour tropical arena. Everything is procedural vector art.
import { el, g, set, linGrad, radGrad } from "./svg";
import { rng, noise1, f1, smoothPath } from "./math";
import { GROUND } from "./gecko";
import { hsl } from "./palette";

export const PIT_X = 960;
export const PIT_Y = 868;
export const PIT_RX = 132;
export const PIT_RY = 34;
/** Half-width of the pit along the feet line (KO edge). */
export const PIT_HALF = 112;

export interface EnvLayers {
  sky: SVGGElement;
  sun: SVGGElement;
  clouds: SVGGElement;
  mtnFar: SVGGElement;
  mtnNear: SVGGElement;
  jungle: SVGGElement;
  arena: SVGGElement;
  ground: SVGGElement;
  pitFront: SVGGElement;
  fg: SVGGElement;
  motes: SVGGElement;
  overlay: SVGGElement;
}

interface CrowdMember {
  g: SVGGElement;
  x: number;
  y: number;
  side: -1 | 1;
  ph: number;
  w: number;
  arm?: SVGGElement;
}

export class Environment {
  private clouds: { g: SVGGElement; x: number; y: number; v: number; s: number }[] = [];
  private rays!: SVGGElement;
  private crowd: CrowdMember[] = [];
  private flags: { e: SVGPathElement; ph: number; x: number; y: number }[] = [];
  private bubbles: { e: SVGCircleElement; hl: SVGCircleElement; x: number; y: number; t: number; dur: number; r: number }[] = [];
  private motes: { e: SVGCircleElement; x: number; y: number; ph: number; v: number }[] = [];
  private ripples: { e: SVGEllipseElement; t: number; x: number }[] = [];
  private gloss!: SVGGElement;
  letterTop!: SVGRectElement;
  letterBot!: SVGRectElement;
  flash!: SVGRectElement;
  private banners: SVGGElement[] = [];
  private refFlag!: SVGPathElement;
  private centrePole: SVGElement[] = [];

  constructor(private defs: SVGDefsElement, private L: EnvLayers) {
    this.buildDefs();
    this.buildSky();
    this.buildSun();
    this.buildClouds();
    this.buildMountains();
    this.buildJungle();
    this.buildArena();
    this.buildGround();
    this.buildPit();
    this.buildForeground();
    this.buildMotes();
    this.buildOverlay();
  }

  private buildDefs() {
    const d = this.defs;
    linGrad(d, "sky", 0, -400, 0, 1100, [
      [0, "#5a68e0"],
      [0.28, "#9a8ff0"],
      [0.52, "#f7b0a6"],
      [0.7, "#ffd3a0"],
      [0.86, "#ffe6b2"],
    ], "userSpaceOnUse");
    radGrad(d, "sunGlow", [
      [0, "#fffbe6", 1],
      [0.1, "#fff1c2", 0.95],
      [0.26, "#ffd894", 0.5],
      [0.55, "#ffb877", 0.14],
      [1, "#ff9e6b", 0],
    ]);
    linGrad(d, "mtnFar", 0, 0, 0, 1, [
      [0, "#c0a9f0"],
      [0.6, "#e5b9d6"],
      [1, "#f7cdb8"],
    ]);
    linGrad(d, "mtnNear", 0, 0, 0, 1, [
      [0, "#9a80dc"],
      [0.7, "#c996c4"],
      [1, "#e9aaa8"],
    ]);
    linGrad(d, "jungleBack", 0, 0, 0, 1, [
      [0, "#77b096"],
      [1, "#5d9a80"],
    ]);
    linGrad(d, "jungleFront", 0, 0, 0, 1, [
      [0, "#4b8f71"],
      [1, "#326c55"],
    ]);
    linGrad(d, "grass", 0, 0, 0, 1, [
      [0, "#a3cf6c"],
      [1, "#6c9f46"],
    ]);
    linGrad(d, "dirt", 0, 716, 0, 1216, [
      [0, "#f2cf96"],
      [0.35, "#ebbb7b"],
      [0.7, "#dca064"],
      [1, "#c88a50"],
    ], "userSpaceOnUse");
    radGrad(d, "mud", [
      [0, "#7a5030"],
      [0.55, "#5b3920"],
      [1, "#3c2413"],
    ], { cx: 0.45, cy: 0.4, r: 0.62 });
    radGrad(d, "vignette", [
      [0.5, "#2a1a10", 0],
      [0.82, "#2a1a10", 0.18],
      [1, "#1d1008", 0.5],
    ], { cx: 0.5, cy: 0.55, r: 0.75 });
    linGrad(d, "beam", 0, 0, 1, 1, [
      [0, "#fff6d6", 0.5],
      [1, "#fff6d6", 0],
    ]);
    radGrad(d, "iris", [
      [0, "#ffe98d"],
      [0.5, "#f8b847"],
      [0.82, "#d77a22"],
      [1, "#9a4c15"],
    ], { cx: 0.42, cy: 0.38, r: 0.65 });
    linGrad(d, "board", 0, 0, 0, 1, [
      [0, "#fff6e2"],
      [1, "#f4dfb8"],
    ]);
  }

  private buildSky() {
    el("rect", { x: -1400, y: -3200, width: 4720, height: 4400, fill: "url(#sky)" }, this.L.sky);
  }

  private buildSun() {
    const s = g(this.L.sun, { transform: "translate(1500 500)" });
    this.rays = g(s, { opacity: 0.55 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const w = 0.06 + (i % 3) * 0.025;
      const len = 900 + (i % 4) * 200;
      el("path", {
        d: `M0 0L${f1(Math.cos(a - w) * len)} ${f1(Math.sin(a - w) * len)}L${f1(Math.cos(a + w) * len)} ${f1(Math.sin(a + w) * len)}Z`,
        fill: "#fff3cf",
        opacity: 0.11,
      }, this.rays);
    }
    el("circle", { r: 460, fill: "url(#sunGlow)" }, s);
    el("circle", { r: 70, fill: "#fff7dc" }, s);
    el("circle", { r: 70, fill: "none", stroke: "#fff", "stroke-width": 3, opacity: 0.6 }, s);
  }

  private buildClouds() {
    const r = rng(7);
    const specs = [
      [120, 190, 1.1], [620, 120, 0.8], [1080, 230, 1.25], [1640, 150, 0.95], [-260, 300, 0.7], [1900, 280, 0.85], [820, 330, 0.6],
      // only visible on tall (portrait) screens
      [560, -220, 1.1], [1150, -420, 1.3], [760, -700, 0.95], [1080, -980, 1.1],
    ];
    for (const [x, y, s] of specs) {
      const c = g(this.L.clouds);
      const blobs: [number, number, number][] = [];
      const n = 5 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) blobs.push([i * 34 + r() * 10, -Math.sin((i / (n - 1)) * Math.PI) * 30 - r() * 10, 26 + Math.sin((i / (n - 1)) * Math.PI) * 18 + r() * 8]);
      const w = (n - 1) * 34;
      // underside shade
      for (const [bx, by, br] of blobs) el("circle", { cx: bx, cy: by + 8, r: br, fill: "#f9b9a2" }, c);
      el("rect", { x: -18, y: -6, width: w + 36, height: 28, rx: 14, fill: "#f9b9a2" }, c);
      for (const [bx, by, br] of blobs) el("circle", { cx: bx, cy: by, r: br, fill: "#fff1e4" }, c);
      el("rect", { x: -14, y: -10, width: w + 28, height: 24, rx: 12, fill: "#fff1e4" }, c);
      for (const [bx, by, br] of blobs.slice(1, -1)) el("circle", { cx: bx - br * 0.2, cy: by - br * 0.25, r: br * 0.45, fill: "#ffffff", opacity: 0.55 }, c);
      this.clouds.push({ g: c, x, y, v: 6 + r() * 8, s });
    }
  }

  private ridge(seed: number, base: number, a1: number, a2: number, step = 28) {
    const pts: number[] = [];
    for (let x = -700; x <= 2620; x += step) {
      const h = a1 * (noise1(x / 430 + seed) * 0.5 + 0.5) + a2 * (noise1(x / 140 + seed * 3) * 0.5 + 0.5) + 18 * noise1(x / 50 + seed * 7);
      pts.push(x, base - h);
    }
    return pts;
  }

  private buildMountains() {
    const far = this.ridge(11.3, 620, 230, 70);
    el("path", { d: `${smoothPath(far, far.length / 2)}L2620 1100L-700 1100Z`, fill: "url(#mtnFar)" }, this.L.mtnFar);
    el("path", { d: smoothPath(far, far.length / 2), fill: "none", stroke: "#ffe0c8", "stroke-width": 2.5, opacity: 0.55 }, this.L.mtnFar);
    const near = this.ridge(3.7, 660, 150, 60);
    el("path", { d: `${smoothPath(near, near.length / 2)}L2620 1100L-700 1100Z`, fill: "url(#mtnNear)" }, this.L.mtnNear);
    el("path", { d: smoothPath(near, near.length / 2), fill: "none", stroke: "#ffd6c0", "stroke-width": 2, opacity: 0.45 }, this.L.mtnNear);
  }

  private palm(parent: SVGGElement, x: number, base: number, h: number, lean: number, trunk: string, leaf: string, scale = 1) {
    const p = g(parent, { transform: `translate(${x} ${base}) scale(${scale})` });
    const tx = lean;
    const ty = -h;
    // tapered trunk
    el("path", {
      d: `M-9 0Q${f1(tx * 0.3 - 6)} ${f1(ty * 0.5)} ${f1(tx - 4)} ${f1(ty)}L${f1(tx + 4)} ${f1(ty)}Q${f1(tx * 0.3 + 6)} ${f1(ty * 0.5)} 9 0Z`,
      fill: trunk,
    }, p);
    for (let i = 1; i < 9; i++) {
      const k = i / 9;
      const cx = tx * (k * k * 0.7 + k * 0.3) ;
      el("path", { d: `M${f1(cx - 8 + k * 3)} ${f1(ty * k)}q${f1(8 - k * 3)} 4 ${f1(16 - k * 6)} 0`, fill: "none", stroke: leaf, "stroke-width": 2, opacity: 0.5 }, p);
    }
    const leaves = [-168, -140, -112, -70, -40, -12, -90];
    for (const a0 of leaves) {
      const a = (a0 * Math.PI) / 180;
      const len = 95 + Math.abs(Math.cos(a)) * 30;
      const ex = tx + Math.cos(a) * len;
      const ey = ty + Math.sin(a) * len * 0.6 + 38;
      const mx = tx + Math.cos(a) * len * 0.5;
      const my = ty + Math.sin(a) * len * 0.5 - 6;
      const nx = -Math.sin(a) * 16;
      const ny = Math.cos(a) * 16;
      el("path", { d: `M${f1(tx)} ${f1(ty)}Q${f1(mx + nx)} ${f1(my + ny)} ${f1(ex)} ${f1(ey)}Q${f1(mx - nx)} ${f1(my - ny)} ${f1(tx)} ${f1(ty)}Z`, fill: leaf }, p);
    }
    el("circle", { cx: tx, cy: ty + 4, r: 9, fill: trunk }, p);
    return p;
  }

  private buildJungle() {
    const J = this.L.jungle;
    // back canopy
    const r = rng(21);
    let d = "M-700 1100L-700 620";
    for (let x = -700; x <= 2620; x += 0) {
      const rr = 40 + r() * 45;
      const y = 620 - r() * 30;
      d += `A${f1(rr)} ${f1(rr * 0.8)} 0 0 1 ${f1(x + rr * 1.6)} ${f1(y)}`;
      x += rr * 1.6;
      if (x > 2620) break;
    }
    d += "L2620 1100Z";
    el("path", { d, fill: "url(#jungleBack)" }, J);
    this.palm(J, 140, 640, 230, 30, "#5d977d", "#5d977d", 0.9);
    this.palm(J, 470, 640, 270, -40, "#5d977d", "#5d977d", 0.8);
    this.palm(J, 1370, 640, 250, 40, "#5d977d", "#5d977d", 0.85);
    this.palm(J, 1820, 640, 280, -30, "#5d977d", "#5d977d", 0.95);
    // front canopy
    let d2 = "M-700 1100L-700 660";
    for (let x = -700; x <= 2620; x += 0) {
      const rr = 28 + r() * 36;
      const y = 660 - r() * 18;
      d2 += `A${f1(rr)} ${f1(rr * 0.75)} 0 0 1 ${f1(x + rr * 1.5)} ${f1(y)}`;
      x += rr * 1.5;
      if (x > 2620) break;
    }
    d2 += "L2620 1100Z";
    this.palm(J, -40, 680, 330, 60, "#356f58", "#3b7a60", 1);
    this.palm(J, 300, 680, 300, 26, "#356f58", "#3b7a60", 0.92);
    this.palm(J, 1620, 680, 320, -36, "#356f58", "#3b7a60", 0.95);
    this.palm(J, 1990, 680, 340, -64, "#356f58", "#3b7a60", 1.05);
    el("path", { d: d2, fill: "url(#jungleFront)" }, J);
  }

  private buildArena() {
    const A = this.L.arena;
    const r = rng(99);
    // grass strip behind the arena
    let gd = "M-700 724L-700 664";
    for (let x = -700; x <= 2620; x += 14) gd += `L${x} ${f1(664 - (r() < 0.35 ? r() * 14 : r() * 5))}`;
    gd += "L2620 724Z";
    el("path", { d: gd, fill: "url(#grass)" }, A);

    // bunting poles + strings
    const poles = [-120, 420, 960, 1500, 2040];
    for (const px of poles) {
      const post = [
        el("rect", { x: px - 5, y: 430, width: 10, height: 250, rx: 4, fill: "#7a4c2a" }, A),
        el("rect", { x: px - 5, y: 430, width: 3.5, height: 250, rx: 2, fill: "#b07a48", opacity: 0.8 }, A),
        el("circle", { cx: px, cy: 428, r: 8, fill: "#ffc93c", stroke: "#7a4c2a", "stroke-width": 3 }, A),
      ];
      if (px === 960) this.centrePole = post;
    }
    // referee flag on the centre pole
    this.refFlag = el("path", { d: "", fill: "#e5484d", stroke: "#7a2a22", "stroke-width": 2 }, A);
    const colors = ["#19c3b1", "#ffc93c", "#ff6a4d", "#fff4de", "#7a86f5"];
    for (let i = 0; i < poles.length - 1; i++) {
      const x0 = poles[i];
      const x1 = poles[i + 1];
      const y0 = 446;
      const sag = 46;
      el("path", { d: `M${x0} ${y0}Q${(x0 + x1) / 2} ${y0 + sag * 2} ${x1} ${y0}`, fill: "none", stroke: "#6b4423", "stroke-width": 2.4 }, A);
      const n = 13;
      for (let k = 1; k < n; k++) {
        const u = k / n;
        const x = x0 + (x1 - x0) * u;
        const y = y0 + sag * 2 * 2 * u * (1 - u) * 1;
        const f = el("path", { d: "M-11 0L11 0L0 26Z", fill: colors[(k + i) % colors.length], stroke: "#5a3a20", "stroke-width": 1.6, "stroke-linejoin": "round" }, A);
        this.flags.push({ e: f, ph: r() * 10, x, y });
      }
    }

    // crowd (two rows)
    const rows: [number, number, number][] = [
      [676, 44, 0.86],
      [700, 50, 1],
    ];
    for (const [ry, step, sc] of rows) {
      for (let x = -60 + r() * 20; x < 1990; x += step * (0.8 + r() * 0.4)) {
        if (Math.abs(x - 960) < 30) continue;
        const side: -1 | 1 = x < 960 ? -1 : 1;
        const hue = r() * 360;
        const m = g(A);
        const body = hsl(hue, 34, sc < 1 ? 52 : 46);
        const dark = hsl(hue, 30, 26);
        const inner = g(m, { transform: `scale(${sc})` });
        el("ellipse", { cx: 0, cy: -18, rx: 16, ry: 20, fill: body, stroke: dark, "stroke-width": 2.4 }, inner);
        // scarf in team colours
        el("path", { d: "M-12-30Q0-24 12-30L12-25Q0-19-12-25Z", fill: side < 0 ? "#19c3b1" : "#ff6a4d", stroke: dark, "stroke-width": 1.4 }, inner);
        el("circle", { cx: 0, cy: -44, r: 14, fill: body, stroke: dark, "stroke-width": 2.4 }, inner);
        el("circle", { cx: -7, cy: -55, r: 6.4, fill: body, stroke: dark, "stroke-width": 2 }, inner);
        el("circle", { cx: 7, cy: -55, r: 6.4, fill: body, stroke: dark, "stroke-width": 2 }, inner);
        el("circle", { cx: -7, cy: -55, r: 4.2, fill: "#fff8ea" }, inner);
        el("circle", { cx: 7, cy: -55, r: 4.2, fill: "#fff8ea" }, inner);
        const look = side < 0 ? 1.4 : -1.4;
        el("circle", { cx: -7 + look, cy: -55, r: 2.1, fill: "#2a1a10" }, inner);
        el("circle", { cx: 7 + look, cy: -55, r: 2.1, fill: "#2a1a10" }, inner);
        el("path", { d: "M-6-40Q0-35 6-40", fill: "none", stroke: dark, "stroke-width": 2, "stroke-linecap": "round" }, inner);
        let arm: SVGGElement | undefined;
        if (r() < 0.38) {
          arm = g(inner);
          el("path", { d: "M10-26L22-52", stroke: dark, "stroke-width": 2.5, "stroke-linecap": "round" }, arm);
          el("path", { d: "M22-52L22-72L44-66Z", fill: side < 0 ? "#19c3b1" : "#ff6a4d", stroke: dark, "stroke-width": 1.8, "stroke-linejoin": "round" }, arm);
        }
        this.crowd.push({ g: m, x, y: ry, side, ph: r() * 10, w: 6 + r() * 4, arm });
      }
    }

    // fence: posts + sagging rope rails
    for (let i = 0; i < 26; i++) {
      const x = -640 + i * 140;
      el("rect", { x: x - 8, y: 676, width: 16, height: 56, rx: 5, fill: "#8b5a34", stroke: "#4e2f17", "stroke-width": 2.4 }, A);
      el("rect", { x: x - 5, y: 679, width: 4, height: 48, rx: 2, fill: "#c08350", opacity: 0.7 }, A);
      if (i < 25) {
        const x1 = x + 140;
        for (const [y, sag] of [[690, 10], [712, 8]]) {
          el("path", { d: `M${x} ${y}Q${x + 70} ${y + sag * 2} ${x1} ${y}`, fill: "none", stroke: "#4e2f17", "stroke-width": 6.5 }, A);
          el("path", { d: `M${x} ${y}Q${x + 70} ${y + sag * 2} ${x1} ${y}`, fill: "none", stroke: "#d6a565", "stroke-width": 3.4 }, A);
        }
      }
    }
    // banners on the fence
    for (const [bx, team] of [[330, "#19c3b1"], [1590, "#ff6a4d"]] as const) {
      const b = g(A, { transform: `translate(${bx} 600)` });
      el("rect", { x: -8, y: 40, width: 12, height: 100, fill: "#6e4423", stroke: "#4e2f17", "stroke-width": 2 }, b);
      el("rect", { x: 240, y: 40, width: 12, height: 100, fill: "#6e4423", stroke: "#4e2f17", "stroke-width": 2 }, b);
      el("rect", { x: -16, y: -6, width: 284, height: 82, rx: 14, fill: "#4e2f17" }, b);
      el("rect", { x: -12, y: -10, width: 276, height: 78, rx: 12, fill: "url(#board)", stroke: "#4e2f17", "stroke-width": 3 }, b);
      el("rect", { x: -12, y: 54, width: 276, height: 14, fill: team, opacity: 0.95 }, b);
      el("rect", { x: -12, y: -10, width: 276, height: 78, rx: 12, fill: "none", stroke: "#4e2f17", "stroke-width": 3 }, b);
      const tx = el("text", { x: 126, y: 40, "text-anchor": "middle", "font-family": "'Lilita One', system-ui", "font-size": 40, fill: "#2a1a10", "letter-spacing": 1 }, b);
      tx.textContent = "TUG OF TAILS";
      this.banners.push(b);
    }
  }

  private buildGround() {
    const G = this.L.ground;
    el("rect", { x: -1400, y: 716, width: 4720, height: 2600, fill: "url(#dirt)" }, G);
    // back edge shadow under the fence
    el("rect", { x: -700, y: 716, width: 3320, height: 22, fill: "#a86f3d", opacity: 0.35 }, G);
    // sunlit pool
    el("ellipse", { cx: 1180, cy: 830, rx: 820, ry: 120, fill: "#fff1c9", opacity: 0.2 }, G);
    const r = rng(5);
    for (let i = 0; i < 170; i++) {
      const y = 726 + r() * 360;
      const depth = (y - 716) / 360;
      el("ellipse", {
        cx: f1(-300 + r() * 2520),
        cy: f1(y),
        rx: f1((1.6 + r() * 3.2) * (0.6 + depth)),
        ry: f1((1 + r() * 1.6) * (0.6 + depth)),
        fill: r() < 0.55 ? "#b97c45" : "#fbe2b6",
        opacity: f1(0.35 + r() * 0.35),
      }, G);
    }
    // trampled tracks along the rope line
    for (let i = 0; i < 26; i++) {
      const x = 120 + r() * 1680;
      if (Math.abs(x - 960) < 150) continue;
      const y = 846 + r() * 26;
      el("path", { d: `M${f1(x)} ${f1(y)}q${f1(14 + r() * 20)} ${f1(-2 + r() * 4)} ${f1(30 + r() * 30)} ${f1(r() * 3)}`, fill: "none", stroke: "#b77b45", "stroke-width": f1(2 + r() * 2), opacity: 0.45, "stroke-linecap": "round" }, G);
    }
    // chalk centre line + start marks
    el("path", { d: `M${PIT_X} 724L${PIT_X} 1100`, stroke: "#fffaf0", "stroke-width": 5, "stroke-dasharray": "16 12", opacity: 0.7 }, G);
    for (const sx of [-1, 1]) {
      const x = PIT_X + sx * 300;
      el("path", { d: `M${x} 812L${x + sx * 6} 904`, stroke: "#fffaf0", "stroke-width": 4, opacity: 0.45, "stroke-linecap": "round" }, G);
    }
  }

  private pitShapes(parent: SVGGElement, front: boolean) {
    // irregular wet splat around the pit
    const r = rng(42);
    const pts: number[] = [];
    const N = 28;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const k = 1.16 + r() * 0.16 + (i % 4 === 0 ? 0.12 : 0);
      pts.push(PIT_X + Math.cos(a) * PIT_RX * k, PIT_Y + Math.sin(a) * PIT_RY * k * 1.12);
    }
    el("path", { d: smoothPath(pts, N, true), fill: "#a66d3c", opacity: 0.85 }, parent);
    el("ellipse", { cx: PIT_X, cy: PIT_Y + 2, rx: PIT_RX + 10, ry: PIT_RY + 7, fill: "#7d4f2a" }, parent);
    el("ellipse", { cx: PIT_X, cy: PIT_Y, rx: PIT_RX, ry: PIT_RY, fill: "url(#mud)" }, parent);
    if (!front) {
      el("ellipse", { cx: PIT_X - 10, cy: PIT_Y - 22, rx: PIT_RX - 20, ry: 8, fill: "#2f1b0d", opacity: 0.35 }, parent);
    } else {
      // near lip: lighter wet edge
      el("path", { d: `M${PIT_X - PIT_RX + 4} ${PIT_Y + 4}Q${PIT_X} ${PIT_Y + PIT_RY * 2.05} ${PIT_X + PIT_RX - 4} ${PIT_Y + 4}`, fill: "none", stroke: "#a56d3d", "stroke-width": 5, opacity: 0.8 }, parent);
    }
  }

  private buildPit() {
    const G = this.L.ground;
    this.pitShapes(G, false);
    this.gloss = g(G);
    el("ellipse", { cx: PIT_X - 34, cy: PIT_Y - 6, rx: 54, ry: 7, fill: "#fff", opacity: 0.16 }, this.gloss);
    el("ellipse", { cx: PIT_X + 52, cy: PIT_Y + 10, rx: 26, ry: 4, fill: "#fff", opacity: 0.12 }, this.gloss);
    el("ellipse", { cx: PIT_X - 70, cy: PIT_Y + 6, rx: 8, ry: 2.4, fill: "#fff", opacity: 0.3 }, this.gloss);
    // bubbles
    const r = rng(77);
    for (let i = 0; i < 7; i++) {
      const e = el("circle", { r: 0, fill: "#6b4426", stroke: "#3c2413", "stroke-width": 1.5 }, G);
      const hl = el("circle", { r: 0, fill: "#fff", opacity: 0.5 }, G);
      this.bubbles.push({ e, hl, x: PIT_X + (r() - 0.5) * PIT_RX * 1.4, y: PIT_Y + (r() - 0.5) * PIT_RY, t: r() * 3, dur: 1.6 + r() * 2.2, r: 3 + r() * 5 });
    }
    for (let i = 0; i < 4; i++) {
      this.ripples.push({ e: el("ellipse", { cx: PIT_X, cy: PIT_Y, rx: 0, ry: 0, fill: "none", stroke: "#a77445", "stroke-width": 3, opacity: 0 }, G), t: 99, x: PIT_X });
    }
    // front half of the pit (drawn over sunk geckos)
    const clip = el("clipPath", { id: "pitFrontClip" }, this.defs);
    el("rect", { x: 0, y: GROUND - 7, width: 1920, height: 300 }, clip);
    const front = g(this.L.pitFront, { "clip-path": "url(#pitFrontClip)" });
    this.pitShapes(front, true);
  }

  private leaf(parent: SVGGElement, x: number, y: number, ang: number, len: number, w: number, fill: string, vein: string) {
    const a = (ang * Math.PI) / 180;
    const ex = x + Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    const mx = (x + ex) / 2;
    const my = (y + ey) / 2;
    const nx = -Math.sin(a) * w;
    const ny = Math.cos(a) * w;
    el("path", { d: `M${f1(x)} ${f1(y)}Q${f1(mx + nx)} ${f1(my + ny)} ${f1(ex)} ${f1(ey)}Q${f1(mx - nx)} ${f1(my - ny)} ${f1(x)} ${f1(y)}Z`, fill }, parent);
    el("path", { d: `M${f1(x)} ${f1(y)}Q${f1(mx + nx * 0.1)} ${f1(my + ny * 0.1)} ${f1(ex)} ${f1(ey)}`, fill: "none", stroke: vein, "stroke-width": 2.4, opacity: 0.6 }, parent);
  }

  private buildForeground() {
    const F = this.L.fg;
    const r = rng(8);
    for (const [cx, dir] of [[-40, 1], [1960, -1]] as const) {
      for (let i = 0; i < 9; i++) {
        const ang = dir > 0 ? -90 + r() * 70 : -90 - r() * 70;
        this.leaf(F, cx + dir * r() * 160, 1110, ang, 130 + r() * 130, 26 + r() * 16, i % 2 ? "#2c5c3c" : "#376e48", "#5c9a6b");
      }
      for (let i = 0; i < 26; i++) {
        const x = cx + dir * r() * 340;
        const h = 40 + r() * 90;
        el("path", { d: `M${f1(x - 5)} 1100Q${f1(x + dir * 6)} ${f1(1100 - h * 0.6)} ${f1(x + dir * (8 + r() * 20))} ${f1(1100 - h)}Q${f1(x + dir * 4)} ${f1(1100 - h * 0.5)} ${f1(x + 5)} 1100Z`, fill: r() < 0.5 ? "#3a7449" : "#2a5a39" }, F);
      }
    }
    // pebbles on the near ground
    for (let i = 0; i < 14; i++) {
      const x = 300 + r() * 1320;
      el("ellipse", { cx: f1(x), cy: f1(1050 + r() * 30), rx: f1(6 + r() * 10), ry: f1(4 + r() * 5), fill: "#b98b5e", stroke: "#7a5533", "stroke-width": 2 }, F);
    }
  }

  private buildMotes() {
    const r = rng(3);
    for (let i = 0; i < 36; i++) {
      const e = el("circle", { r: f1(1.4 + r() * 2.6), fill: "#fff4cc", opacity: 0 }, this.L.motes);
      this.motes.push({ e, x: r() * 1920, y: 260 + r() * 640, ph: r() * 10, v: 6 + r() * 14 });
    }
  }

  private buildOverlay() {
    const O = this.L.overlay;
    // light beams from the sun
    this.beams = [
      el("path", { d: "M1500 500L-200 1100L300 1100Z", fill: "url(#beam)", opacity: 0.16, style: "mix-blend-mode:screen" }, O),
      el("path", { d: "M1500 500L700 1100L1000 1100Z", fill: "url(#beam)", opacity: 0.12, style: "mix-blend-mode:screen" }, O),
    ];
    el("rect", { x: 0, y: 0, width: 1920, height: 1080, fill: "url(#vignette)" }, O);
    this.flash = el("rect", { x: 0, y: 0, width: 1920, height: 1080, fill: "#fff8e6", opacity: 0 }, O);
    this.letterTop = el("rect", { x: 0, y: -1, width: 1920, height: 0, fill: "#120a05" }, O);
    this.letterBot = el("rect", { x: 0, y: 1081, width: 1920, height: 0, fill: "#120a05" }, O);
  }

  private beams: SVGPathElement[] = [];
  private lite = false;

  /** Cheaper scene for phones: half the crowd, no drifting motes, no blended light beams. */
  setLite(v: boolean) {
    if (v === this.lite) return;
    this.lite = v;
    const show = (e: SVGElement, on: boolean) => (e.style.display = on ? "" : "none");
    this.crowd.forEach((m, i) => show(m.g, !v || i % 2 === 0));
    for (const m of this.motes) show(m.e, !v);
    for (const b of this.beams) show(b, !v);
  }

  /** Share cards: a clean backdrop without signs or the referee's pole behind the lettering. */
  clearForCard() {
    for (const e of [...this.banners, ...this.centrePole, this.refFlag]) e.style.display = "none";
  }

  splash(x: number) {
    const rp = this.ripples.find((q) => q.t > 1.2) ?? this.ripples[0];
    rp.t = 0;
    rp.x = x;
  }

  update(t: number, dt: number, cheer: { L: number; R: number; all: number }) {
    set(this.rays, { transform: `rotate(${f1(t * 1.6)})` });
    for (const c of this.clouds) {
      c.x += c.v * dt;
      if (c.x > 2300) c.x = -500;
      set(c.g, { transform: `translate(${f1(c.x)} ${f1(c.y + Math.sin(t * 0.2 + c.v) * 4)}) scale(${c.s})` });
    }
    for (const f of this.flags) {
      const a = Math.sin(t * 2.2 + f.ph) * 7 + noise1(t * 0.8 + f.ph) * 10;
      set(f.e, { transform: `translate(${f1(f.x)} ${f1(f.y)}) rotate(${f1(a)})` });
    }
    set(this.refFlag, { d: `M960 440L${f1(1010 + Math.sin(t * 4) * 6)} ${f1(452 + Math.sin(t * 3.3) * 5)}L${f1(1004 + Math.sin(t * 5) * 4)} ${f1(474 + Math.sin(t * 4.1) * 4)}L960 470Z` });
    for (let i = 0; i < this.crowd.length; i += this.lite ? 2 : 1) {
      const m = this.crowd[i];
      const ch = m.side < 0 ? cheer.L : cheer.R;
      const amp = 1.5 + ch * 16 + cheer.all * 4;
      const sp = 5 + ch * 7;
      const bob = Math.abs(Math.sin(t * sp + m.ph)) * amp;
      set(m.g, { transform: `translate(${f1(m.x)} ${f1(m.y - bob)})` });
      if (m.arm) set(m.arm, { transform: `rotate(${f1(Math.sin(t * (4 + ch * 8) + m.ph) * (6 + ch * 20))} 10 -26)` });
    }
    for (const b of this.bubbles) {
      b.t += dt;
      if (b.t > b.dur) {
        b.t = 0;
        b.x = PIT_X + (Math.random() - 0.5) * PIT_RX * 1.5;
        b.y = PIT_Y + (Math.random() - 0.3) * PIT_RY * 0.9;
      }
      const k = b.t / b.dur;
      const rr = k < 0.85 ? b.r * Math.sin((k / 0.85) * Math.PI * 0.5) : 0;
      set(b.e, { cx: f1(b.x), cy: f1(b.y), r: f1(rr) });
      set(b.hl, { cx: f1(b.x - rr * 0.35), cy: f1(b.y - rr * 0.35), r: f1(rr * 0.3) });
    }
    for (const rp of this.ripples) {
      if (rp.t > 1.2) continue;
      rp.t += dt;
      const k = rp.t / 1.2;
      set(rp.e, { cx: f1(rp.x), rx: f1(20 + k * 120), ry: f1(5 + k * 28), opacity: f1((1 - k) * 0.8) });
    }
    if (!this.lite) for (const m of this.motes) {
      m.y -= m.v * dt;
      if (m.y < 200) m.y = 920;
      const tw = (Math.sin(t * 2 + m.ph) * 0.5 + 0.5) * 0.7;
      set(m.e, { cx: f1(m.x + Math.sin(t * 0.7 + m.ph) * 20), cy: f1(m.y), opacity: f1(tw) });
    }
    const sway = Math.sin(t * 0.8) * 0.6;
    for (const b of this.banners) b.style.transform = "";
    void sway;
  }
}
