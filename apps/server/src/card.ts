// The picture X shows under a shared link: the game's logo, the winner's name and their five animals,
// drawn by the same code as the arena and rasterised on the server.
import sharp from "sharp";
import { el, g, set, radGrad, linGrad } from "../../web/src/game/svg";
import { Environment, type EnvLayers } from "../../web/src/game/env";
import { Gecko, GROUND, type ParticleSink } from "../../web/src/game/gecko";
import { RIGS } from "../../web/src/game/rigs";
import { fallbackPalette, hueFromPixels, paletteFromHue, type GeckoPalette } from "../../web/src/game/palette";
import { rng, hashStr } from "../../web/src/game/math";
import { animalOf, type Animal, type MatchView, type Side } from "@tug/shared";
import { withSvgDom } from "./svgdom";
import { fit, lettering, type Face } from "./lettering";

export const CARD_W = 1200;
export const CARD_H = 630;

const INK = "#2a1a10";
const CREAM = "#fff4de";
const GOLD = "#ffc93c";
const JADE = "#19c3b1";
const JADE_DARK = "#0b7f73";
const EMBER = "#ff6a4d";
const EMBER_DARK = "#b8402a";
const PARTY = [JADE, GOLD, EMBER, CREAM, "#7a86f5"];

/** Text column on the left, the animals on the right. X may overlay the link title at the bottom left, so nothing goes there. */
const TEXT_X = 300;
const TEXT_W = 520;

interface Player {
  id: string;
  symbol: string;
  mcap: number;
  palette: GeckoPalette;
  logo?: string;
  mvp: boolean;
  jersey: [string, string];
  animal: Animal;
}

const nothing: ParticleSink = { dust() {}, sweat() {}, steam() {}, mud() {} };

async function loadPlayer(view: MatchView, id: string, side: Side, fetchLogo: (id: string) => Promise<ArrayBuffer | null>, jersey: [string, string]): Promise<Player> {
  const t = view.tokens[id];
  let palette = fallbackPalette(id);
  let logo: string | undefined;
  try {
    const raw = await fetchLogo(id);
    if (raw) {
      const img = sharp(Buffer.from(raw));
      const px = await img.clone().resize(28, 28, { fit: "fill" }).ensureAlpha().raw().toBuffer();
      const hue = hueFromPixels(px);
      if (hue) palette = paletteFromHue(hue.h, hue.s);
      logo = `data:image/png;base64,${(await img.clone().resize(96, 96, { fit: "cover" }).png().toBuffer()).toString("base64")}`;
    }
  } catch {
    /* a missing logo only costs the badge picture */
  }
  return { id, symbol: t?.symbol ?? id, mcap: t?.mcap ?? 0, palette, logo, mvp: view.result?.mvp === id && side === view.result?.winner, jersey, animal: animalOf(view.teams[side]) };
}

/** Chunky 3D lettering like the in-game logo: ink outline and depth, a coloured lip, a bright face. */
function chunky(parent: SVGGElement, word: { d: string; width: number }, x: number, y: number, o: { face: string; lip?: string; stroke: number; depth: number; lipDepth?: number }) {
  const left = x - word.width / 2;
  const at = (dy: number) => `translate(${left.toFixed(1)} ${(y + dy).toFixed(1)})`;
  for (let dy = o.depth; dy >= 0; dy -= 3) el("path", { d: word.d, transform: at(dy), fill: INK, stroke: INK, "stroke-width": o.stroke, "stroke-linejoin": "round" }, parent);
  if (o.lip) el("path", { d: word.d, transform: at(o.lipDepth ?? 6), fill: o.lip }, parent);
  el("path", { d: word.d, transform: at(0), fill: o.face }, parent);
}

function drawLogo(parent: SVGGElement, x: number, y: number, S: number) {
  const L = g(parent, { transform: `translate(${x} ${y}) rotate(-3)` });
  chunky(L, lettering("TUG", "display", S, 3), 0, 0, { face: CREAM, lip: JADE, stroke: S * 0.15, depth: S * 0.11, lipDepth: S * 0.062 });
  chunky(L, lettering("TAILS", "display", S * 1.12, 3), 0, S * 1.34, { face: CREAM, lip: EMBER, stroke: S * 0.15, depth: S * 0.11, lipDepth: S * 0.066 });
  // rope through the middle, knotted at the coin
  const cy = S * 0.265;
  const half = S * 1.3;
  for (const s of [-1, 1]) {
    const rope = `M${s * S * 0.2} ${cy}L${s * half} ${cy}`;
    el("path", { d: rope, transform: "translate(0 5)", stroke: INK, "stroke-width": S * 0.15, "stroke-linecap": "round" }, L);
    el("path", { d: rope, stroke: INK, "stroke-width": S * 0.15, "stroke-linecap": "round" }, L);
    el("path", { d: rope, stroke: "#d9a55e", "stroke-width": S * 0.085, "stroke-linecap": "round" }, L);
    el("path", { d: rope, stroke: "#a8702f", "stroke-width": S * 0.085, "stroke-dasharray": `${S * 0.03} ${S * 0.055}`, opacity: 0.8 }, L);
  }
  el("circle", { cx: 0, cy: cy + 4, r: S * 0.265, fill: INK }, L);
  el("circle", { cx: 0, cy, r: S * 0.265, fill: INK }, L);
  el("circle", { cx: 0, cy, r: S * 0.215, fill: "#d69a12" }, L);
  el("circle", { cx: 0, cy: cy - S * 0.018, r: S * 0.2, fill: GOLD }, L);
  const of = lettering("of", "display", S * 0.27);
  el("path", { d: of.d, transform: `translate(${-of.width / 2} ${cy + S * 0.075})`, fill: INK }, L);
}

function pill(parent: SVGGElement, text: string, x: number, y: number, size: number, maxW: number, face: Face = "ui") {
  const t = fit(text, face, size, maxW - 56);
  const w = t.width + 56;
  const h = size * 1.75;
  el("rect", { x: x - w / 2, y: y - h / 2 + 5, width: w, height: h, rx: h / 2, fill: INK }, parent);
  el("rect", { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: h / 2, fill: CREAM, stroke: INK, "stroke-width": 4 }, parent);
  el("path", { d: t.d, transform: `translate(${x - t.width / 2} ${y + t.size * 0.35})`, fill: INK }, parent);
}

function confetti(parent: SVGGElement, seed: number, n: number, box: [number, number, number, number], size: [number, number]) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const k = size[0] + r() * (size[1] - size[0]);
    const tf = `translate(${(box[0] + r() * box[2]).toFixed(0)} ${(box[1] + r() * box[3]).toFixed(0)}) rotate(${(r() * 360).toFixed(0)}) scale(${k.toFixed(1)} ${(k * (0.5 + r() * 0.5)).toFixed(1)})`;
    const star = r() < 0.22;
    el("path", { d: star ? "M0-1.3L.32-.32 1.3 0 .32.32 0 1.3-.32.32-1.3 0-.32-.32Z" : "M-1-.55h2v1.1h-2Z", transform: tf, fill: PARTY[i % PARTY.length], opacity: 0.95 }, parent);
  }
}

function crown(head: SVGElement, animal: Animal) {
  // on the crown of the head: a gecko's flat skull, a dog's dome, between a cat's ears, between a frog's eyes
  const AT: Record<Animal, string> = {
    gecko: "translate(13 -53) rotate(-4) scale(1.1)",
    dog: "translate(17 -58) rotate(-5) scale(1.06)",
    cat: "translate(8 -63) rotate(-4) scale(1)",
    frog: "translate(13 -36) rotate(-3) scale(0.95)",
  };
  const c = g(head, { transform: AT[animal] });
  const d = "M-17 2L-20-17L-9.5-8L0-23L9.5-8L20-17L17 2Z";
  el("path", { d, fill: GOLD, stroke: INK, "stroke-width": 3.6, "stroke-linejoin": "round" }, c);
  el("path", { d: "M-15.4-3.4Q0 1 15.4-3.4L15.8 1Q0 5 -15.8 1Z", fill: "#d69a12" }, c);
  for (const [x, y, f] of [[-20, -18, EMBER], [0, -24, JADE], [20, -18, EMBER]] as const) el("circle", { cx: x, cy: y, r: 3.6, fill: f, stroke: INK, "stroke-width": 2.2 }, c);
}

interface Spot {
  x: number;
  y: number;
  k: number;
  side: -1 | 1;
  /** 0 on the ground … 1 top of the jump */
  hop: number;
  /** Extra height in card pixels, for the two leaping up behind. */
  lift?: number;
}

/** Winners: two leaping up behind, two in front, the MVP in the middle. Spaced so every face shows. */
const PODIUM: Spot[] = [
  { x: 768, y: 520, k: 1.26, side: -1, hop: 1, lift: 34 },
  { x: 1020, y: 520, k: 1.26, side: 1, hop: 1, lift: 22 },
  { x: 648, y: 560, k: 1.26, side: -1, hop: 0.08 },
  { x: 1112, y: 560, k: 1.26, side: 1, hop: 0.25 },
  { x: 900, y: 590, k: 1.52, side: 1, hop: 0.1 },
];
/** Draw: both teams sitting down, facing each other. */
const BENCH: Spot[] = [0, 1, 2, 3, 4, 5].map((i) => ({ x: [650, 742, 834, 958, 1050, 1142][i], y: 572, k: 1.12, side: (i < 3 ? -1 : 1) as -1 | 1, hop: 0 }));

function placeAnimal(stage: SVGGElement, defs: SVGDefsElement, p: Player, s: Spot, cheer: boolean, i: number) {
  const size = s.k * (0.97 + Math.min(1, Math.max(0, (Math.log10(Math.max(p.mcap, 1)) - 7) / 3.5)) * 0.06);
  const wrap = g(stage, { transform: `translate(${s.x} ${s.y}) scale(${size.toFixed(3)}) translate(0 ${-GROUND})` });
  const up = { transform: `translate(0 ${-(s.lift ?? 0) / size})` };
  const layers = { shadow: g(wrap), back: g(wrap, up), front: g(wrap, up), label: g(wrap) };
  const Rig = RIGS[p.animal];
  const gk = new Rig({ id: p.id, symbol: p.symbol, image: p.logo, palette: p.palette, side: s.side, index: i, scale: 1, teamColor: p.jersey[0], teamDark: p.jersey[1], layers, defs, seed: hashStr(p.id) });
  gk.setLabelVisible(false);
  layers.label.style.display = "none";
  gk.place(0);
  gk.setMode(cheer ? "celebrate" : "sit");
  const phase = Math.asin(s.hop);
  for (let n = 0; n < 90; n++) {
    gk.celebratePhase = phase - 7.2 / 60;
    gk.blinkT = 9;
    gk.update(1 / 60, { mode: cheer ? "celebrate" : "sit", targetX: 0, ropeY: GROUND - 80, tension: 0, emotion: cheer ? "joy" : "dizzy", t: 3 + i * 1.7 + n / 60, sink: 0 }, nothing);
  }
  if (p.mvp) crown((gk as unknown as { parts: { head: SVGElement } }).parts.head, p.animal);
}

interface Words {
  seed: string;
  /** Big gold line under the logo. */
  title: string | null;
  line: string;
}

function wordsFor(view: MatchView): Words {
  const r = view.result!;
  const clean = (n: string | undefined, other: string) => lettering(n ?? "", "ui", 10).text || other;
  const a = clean(view.teams.A.name, "Team Jade");
  const b = clean(view.teams.B?.name, "Team Ember");
  if (r.winner === "draw") return { seed: view.id, title: "It's a draw!", line: `${a} vs ${b}` };
  const [won, lost] = r.winner === "A" ? [a, b] : [b, a];
  return { seed: view.id, title: won, line: r.reason === "ko" ? `knocked out ${lost} in ${Math.round(r.durationMs / 1000)}s` : `dragged ${lost} into the mud` };
}

function draw(words: Words, players: Player[], isDraw: boolean): string {
  return withSvgDom(() => {
    const svg = el("svg", { xmlns: "http://www.w3.org/2000/svg", "xmlns:xlink": "http://www.w3.org/1999/xlink", width: CARD_W, height: CARD_H, viewBox: `0 0 ${CARD_W} ${CARD_H}` });
    const defs = el("defs", {}, svg);
    // the arena, framed so the sun sits right behind the winners
    const world = g(svg, { transform: "scale(0.8) translate(-384 -152)" });
    const spare = el("g");
    const mk = (p: Element = world) => g(p);
    const layers: EnvLayers = { sky: mk(), sun: mk(), clouds: mk(), mtnFar: mk(), mtnNear: mk(), jungle: mk(), arena: mk(), ground: mk(), pitFront: mk(spare), fg: mk(spare), motes: mk(spare), overlay: mk(spare) };
    const env = new Environment(defs, layers);
    env.clearForCard();
    for (let i = 0; i < 24; i++) env.update(40 + i / 24, 1 / 24, { L: 1, R: 1, all: 1 });

    radGrad(defs, "halo", [[0, "#fff6cf", 0.95], [0.45, "#ffe3a0", 0.5], [1, "#ffd08a", 0]]);
    el("ellipse", { cx: 894, cy: 330, rx: 400, ry: 330, fill: "url(#halo)" }, svg);
    linGrad(defs, "scrim", 0, 0, 1, 0, [[0, "#3a2f86", 0.42], [0.62, "#4b3f9e", 0.2], [1, "#4b3f9e", 0]]);
    el("rect", { x: 0, y: 0, width: 640, height: CARD_H, fill: "url(#scrim)" }, svg);

    const seed = hashStr(words.seed);
    if (!isDraw) confetti(g(svg), seed, 70, [560, 10, 640, 420], [6, 12]);
    const stage = g(svg);
    const spots = isDraw ? BENCH : PODIUM;
    players.forEach((p, i) => placeAnimal(stage, defs, p, spots[i], !isDraw, i));
    if (!isDraw) confetti(g(svg), seed + 1, 10, [600, 16, 580, 150], [9, 14]); // a few big pieces up front, clear of the faces

    const text = g(svg);
    if (words.title) {
      drawLogo(text, TEXT_X, 122, 124);
      chunky(text, fit(words.title, "display", 82, TEXT_W, 1), TEXT_X, 404, { face: GOLD, stroke: 17, depth: 9 });
      pill(text, words.line, TEXT_X, 464, 31, TEXT_W + 20);
    } else {
      drawLogo(text, TEXT_X, 170, 142);
      pill(text, words.line, TEXT_X, 446, 31, TEXT_W + 20);
    }

    // data credit, small and out of the way
    const credit = lettering("Refereed on-chain by MagicBlock", "ui", 17);
    el("rect", { x: CARD_W - credit.width - 42, y: CARD_H - 44, width: credit.width + 28, height: 30, rx: 15, fill: INK, opacity: 0.72 }, svg);
    el("path", { d: credit.d, transform: `translate(${CARD_W - credit.width - 28} ${CARD_H - 23})`, fill: CREAM }, svg);
    return String(svg);
  });
}

type FetchLogo = (id: string) => Promise<ArrayBuffer | null>;
const toJpeg = (svg: string) => sharp(Buffer.from(svg)).resize(CARD_W, CARD_H).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();

/** A finished match: the winner's name and their five animals. */
export async function renderCard(view: MatchView, fetchLogo: FetchLogo): Promise<Buffer> {
  const r = view.result;
  if (!r || !view.teams.B) throw new Error("No result yet");
  let players: Player[];
  if (r.winner === "draw") {
    const load = (side: Side, jersey: [string, string]) => view.teams[side]!.tokens.slice(0, 3).map((id) => loadPlayer(view, id, side, fetchLogo, jersey));
    players = await Promise.all([...load("A", [JADE, JADE_DARK]), ...load("B", [EMBER, EMBER_DARK])]);
  } else {
    const side = r.winner;
    players = await Promise.all(view.teams[side]!.tokens.map((id) => loadPlayer(view, id, side, fetchLogo, [JADE, JADE_DARK])));
    players.sort((a, b) => Number(a.mvp) - Number(b.mvp)); // the MVP is drawn last, front and centre
  }
  return toJpeg(draw(wordsFor(view), players, r.winner === "draw"));
}

/** The general card for the home page link. */
export async function renderBrandCard(view: MatchView, fetchLogo: FetchLogo): Promise<Buffer> {
  const players = await Promise.all(view.teams.A.tokens.map((id) => loadPlayer(view, id, "A", fetchLogo, [JADE, JADE_DARK])));
  return toJpeg(draw({ seed: "tug-of-tails", title: null, line: "The market pulls the rope" }, players.map((p) => ({ ...p, mvp: false })), false));
}
