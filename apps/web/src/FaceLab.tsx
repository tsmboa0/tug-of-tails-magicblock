// Dev: every emotion at 2× size. Open with ?dev=faces (add &mode=pull|idle|sit|celebrate|dragged)
import { useEffect, useRef } from "react";
import { Gecko, GROUND, type GeckoMode } from "./game/gecko";
import { Particles } from "./game/particles";
import { el, g } from "./game/svg";
import { paletteForToken, fallbackPalette } from "./game/palette";
import { radGrad } from "./game/svg";
import type { Emotion } from "./game/face";
import { DEV_TOKENS } from "./DevArena";

const EMOTIONS: Emotion[] = ["idle", "ready", "strain", "confident", "beast", "worried", "panic", "joy", "sad", "angry"];

export function FaceLab() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current!;
    svg.setAttribute("viewBox", "0 0 1920 1080");
    const defs = el("defs", {}, svg);
    radGrad(defs, "iris", [[0, "#ffe98d"], [0.5, "#f8b847"], [0.82, "#d77a22"], [1, "#9a4c15"]], { cx: 0.42, cy: 0.38, r: 0.65 });
    el("rect", { width: 1920, height: 1080, fill: "#f3d6a3" }, svg);
    const fxLayer = g(svg);
    const fx = new Particles(fxLayer, 40);
    const mode = (new URLSearchParams(location.search).get("mode") ?? "pull") as GeckoMode;
    const geckos: { gk: Gecko; emo: Emotion }[] = [];
    EMOTIONS.forEach((emo, i) => {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const cx = 200 + col * 380;
      const cy = 470 + row * 520;
      const wrap = g(svg, { transform: `translate(${cx} ${cy}) scale(2.1) translate(0 ${-GROUND})` });
      const layers = { shadow: g(wrap), back: g(wrap), front: g(wrap), label: g(wrap) };
      const t = DEV_TOKENS[i];
      const gk = new Gecko({ id: t.id, symbol: emo, image: t.image, palette: fallbackPalette(t.id), side: i % 2 ? 1 : -1, index: 0, scale: 1, teamColor: i % 2 ? "#ff6a4d" : "#19c3b1", teamDark: i % 2 ? "#b8402a" : "#0b7f73", layers, defs, seed: i * 31 + 7 });
      gk.place(0);
      gk.setMode(mode);
      paletteForToken(t.id, t.image).then((p) => gk.setPalette(p));
      geckos.push({ gk, emo });
      const tx = el("text", { x: cx, y: cy + 50, "text-anchor": "middle", "font-family": "Nunito", "font-weight": 900, "font-size": 30, fill: "#2a1a10" }, svg);
      tx.textContent = emo;
    });
    let raf = 0;
    let last = performance.now();
    let t = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      for (const { gk, emo } of geckos) gk.update(dt, { mode, targetX: 0, ropeY: GROUND - 80, tension: 0.7, emotion: emo, t, sink: 0 }, fx);
      fx.update(dt, t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    (window as unknown as Record<string, unknown>).labAdvance = (sec: number) => {
      for (let i = 0; i < sec * 60; i++) {
        t += 1 / 60;
        for (const { gk, emo } of geckos) gk.update(1 / 60, { mode, targetX: 0, ropeY: GROUND - 80, tension: 0.7, emotion: emo, t, sink: 0 }, fx);
      }
    };
    return () => {
      cancelAnimationFrame(raf);
      svg.replaceChildren();
    };
  }, []);
  return <svg ref={ref} style={{ position: "fixed", inset: 0, width: "100%", height: "100%", background: "#f3d6a3" }} />;
}
