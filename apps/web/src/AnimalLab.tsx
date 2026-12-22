// Dev: the animals side by side. Open with ?dev=animals
//   &view=faces (default): every emotion at 2×, for one animal (&animal=dog|cat|frog|gecko) in one mode (&mode=pull|idle|…)
//   &view=poses: the animals through every pose (&rows=gecko,dog,cat), with a rope to hold, heaves and slips on a loop
import { useEffect, useRef } from "react";
import { Gecko, GROUND, type GeckoMode } from "./game/gecko";
import { RIGS } from "./game/rigs";
import { Particles } from "./game/particles";
import { el, g, radGrad } from "./game/svg";
import { paletteForToken, fallbackPalette } from "./game/palette";
import type { Emotion } from "./game/face";
import { DEV_TOKENS } from "./DevArena";

const EMOTIONS: Emotion[] = ["idle", "ready", "strain", "confident", "beast", "worried", "panic", "joy", "sad", "angry"];
type Animal = "gecko" | "dog" | "cat" | "frog";
interface Cell {
  gk: Gecko;
  mode: GeckoMode;
  emo: Emotion;
  tension: number;
  sink: number;
  /** Heave or slip on a loop, to see the impulses. */
  kick?: "heave" | "slip";
}
const POSES: { label: string; mode: GeckoMode; emo: Emotion; tension?: number; sink?: number; kick?: "heave" | "slip" }[] = [
  { label: "idle", mode: "idle", emo: "idle" },
  { label: "ready", mode: "ready", emo: "ready" },
  { label: "pull", mode: "pull", emo: "strain", tension: 0.7 },
  { label: "heave", mode: "pull", emo: "beast", tension: 0.9, kick: "heave" },
  { label: "slip", mode: "pull", emo: "worried", tension: 0.6, kick: "slip" },
  { label: "celebrate", mode: "celebrate", emo: "joy" },
  { label: "dragged", mode: "dragged", emo: "panic", sink: 0.6 },
  { label: "muddy", mode: "sit", emo: "angry", sink: 1 },
];

export function AnimalLab() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current!;
    svg.setAttribute("viewBox", "0 0 1920 1080");
    const q = new URLSearchParams(location.search);
    const view = q.get("view") ?? "faces";
    const defs = el("defs", {}, svg);
    radGrad(defs, "iris", [[0, "#ffe98d"], [0.5, "#f8b847"], [0.82, "#d77a22"], [1, "#9a4c15"]], { cx: 0.42, cy: 0.38, r: 0.65 });
    el("rect", { width: 1920, height: 1080, fill: "#f3d6a3" }, svg);
    const fx = new Particles(g(svg), 40);
    const cells: Cell[] = [];
    const make = (animal: Animal, i: number, wrap: SVGGElement, side: -1 | 1) => {
      const layers = { shadow: g(wrap), back: g(wrap), front: g(wrap), label: g(wrap) };
      const t = DEV_TOKENS[i % DEV_TOKENS.length];
      const opts = { id: t.id, symbol: t.symbol, image: t.image, palette: fallbackPalette(t.id), side, index: 0, scale: 1, teamColor: side < 0 ? "#19c3b1" : "#ff6a4d", teamDark: side < 0 ? "#0b7f73" : "#b8402a", layers, defs, seed: i * 31 + 7 };
      const gk = new RIGS[animal](opts);
      gk.place(0);
      paletteForToken(t.id, t.image).then((p) => gk.setPalette(p));
      return gk;
    };
    const caption = (x: number, y: number, text: string, size = 28) => {
      const tx = el("text", { x, y, "text-anchor": "middle", "font-family": "Nunito", "font-weight": 900, "font-size": size, fill: "#2a1a10" }, svg);
      tx.textContent = text;
    };
    const rope = (wrap: SVGGElement) => el("line", { x1: -60, x2: 160, y1: GROUND - 80, y2: GROUND - 80, stroke: "#a8702f", "stroke-width": 7, "stroke-linecap": "round" }, wrap);

    if (view === "poses") {
      const rows = (q.get("rows") ?? "gecko,dog,cat,frog").split(",") as Animal[];
      const rowH = 1000 / rows.length;
      const k = Math.min(1.55, rowH / 300);
      rows.forEach((animal, row) => {
        POSES.forEach((p, i) => {
          const cx = 130 + i * 236;
          const cy = 90 + rowH * (row + 1) - 30;
          const wrap = g(svg, { transform: `translate(${cx} ${cy}) scale(${k}) translate(0 ${-GROUND})` });
          if (p.mode === "pull" || p.mode === "ready") rope(wrap);
          const gk = make(animal, i, wrap, -1);
          gk.setMode(p.mode);
          cells.push({ gk, mode: p.mode, emo: p.emo, tension: p.tension ?? 0.5, sink: p.sink ?? 0, kick: p.kick });
          if (row === 0) caption(cx, 70, p.label, 26);
        });
      });
    } else {
      const animal = (q.get("animal") ?? "dog") as Animal;
      const mode = (q.get("mode") ?? "pull") as GeckoMode;
      EMOTIONS.forEach((emo, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        const cx = 200 + col * 380;
        const cy = 470 + row * 520;
        const wrap = g(svg, { transform: `translate(${cx} ${cy}) scale(2.1) translate(0 ${-GROUND})` });
        if (mode === "pull" || mode === "ready") rope(wrap);
        const gk = make(animal, i, wrap, -1);
        gk.setMode(mode);
        cells.push({ gk, mode, emo, tension: 0.7, sink: mode === "sit" ? 1 : 0 });
        caption(cx, cy + 50, emo);
      });
    }

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let kickT = 0;
    const step = (dt: number) => {
      t += dt;
      kickT += dt;
      const kick = kickT > 1.4;
      if (kick) kickT = 0;
      for (const c of cells) {
        if (kick && c.kick === "heave") c.gk.doHeave(0.9);
        if (kick && c.kick === "slip") c.gk.doSlip(0.9);
        c.gk.update(dt, { mode: c.mode, targetX: 0, ropeY: GROUND - 80, tension: c.tension, emotion: c.emo, t, sink: c.sink }, fx);
      }
      fx.update(dt, t);
    };
    const loop = (now: number) => {
      step(Math.min(0.05, (now - last) / 1000));
      last = now;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    (window as unknown as Record<string, unknown>).labAdvance = (sec: number) => {
      for (let i = 0; i < sec * 60; i++) step(1 / 60);
    };
    return () => {
      cancelAnimationFrame(raf);
      svg.replaceChildren();
    };
  }, []);
  return <svg ref={ref} style={{ position: "fixed", inset: 0, width: "100%", height: "100%", background: "#f3d6a3" }} />;
}
