// The first step of every draft: which animal pulls for you. Each card is a little live tug, drawn by the arena's own
// rigs.
import { useEffect, useRef } from "react";
import { ANIMALS, type Animal } from "@tug/shared";
import { GROUND, type ParticleSink } from "../game/gecko";
import { RIGS } from "../game/rigs";
import { el, g, radGrad } from "../game/svg";
import { paletteFromHue } from "../game/palette";
import { BACKUP_LINEUP } from "../lib/backup";

const COPY: Record<Animal, { name: string; blurb: string }> = {
  gecko: { name: "Geckos", blurb: "Sticky toes. They never let go." },
  dog: { name: "Dogs", blurb: "Born to play tug. Very good dogs." },
  cat: { name: "Cats", blurb: "Nine lives. Zero chill." },
  frog: { name: "Frogs", blurb: "Big legs. Bigger croaks." },
};
/** Two pullers per card, coloured by hand so they differ: green and purple geckos, a golden dog and a black and tan,
 *  a ginger tabby and a tuxedo, a red-eyed green frog and a purple one. */
const CAST: Record<Animal, { id: string; hue: number }[]> = {
  gecko: [{ id: "jupiter-exchange-solana", hue: 150 }, { id: "solana", hue: 275 }],
  dog: [{ id: "bonk", hue: 32 }, { id: "solana", hue: 236 }],
  cat: [{ id: "bonk", hue: 22 }, { id: "solana", hue: 120 }],
  frog: [{ id: "jupiter-exchange-solana", hue: 120 }, { id: "solana", hue: 268 }],
};
const nothing: ParticleSink = { dust() {}, sweat() {}, steam() {}, mud() {} };
const VIEW = `-205 ${GROUND - 178} 420 206`;

/** Two animals on a short rope, pulling, with a heave every couple of seconds. */
function Portrait({ animal }: { animal: Animal }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current!;
    const defs = el("defs", {}, svg);
    radGrad(defs, "iris", [[0, "#ffe98d"], [0.5, "#f8b847"], [0.82, "#d77a22"], [1, "#9a4c15"]], { cx: 0.42, cy: 0.38, r: 0.65 });
    const ropeY = GROUND - 80;
    el("ellipse", { cx: 10, cy: GROUND + 4, rx: 190, ry: 14, fill: "#d9a868", opacity: 0.55 }, svg);
    el("path", { d: `M-170 ${ropeY + 6}L230 ${ropeY - 2}`, stroke: "#5b3920", "stroke-width": 11, "stroke-linecap": "round" }, svg);
    el("path", { d: `M-170 ${ropeY + 6}L230 ${ropeY - 2}`, stroke: "#c98f4a", "stroke-width": 6, "stroke-linecap": "round" }, svg);
    const cast = CAST[animal].flatMap((c) => {
      const t = BACKUP_LINEUP.find((x) => x.id === c.id);
      return t ? [{ t, hue: c.hue }] : [];
    });
    const Rig = RIGS[animal];
    // where each one stands on the rope: the back one first, so the front one overlaps it
    const xs = [-78, 40];
    const pullers = cast.map(({ t, hue }, i) => {
      const wrap = g(svg);
      const layers = { shadow: g(wrap), back: g(wrap), front: g(wrap), label: g(wrap) };
      const gk = new Rig({ id: t.id, symbol: t.symbol, image: t.image, palette: paletteFromHue(hue), side: -1, index: 1 - i, scale: i ? 1.04 : 0.98, teamColor: "#19c3b1", teamDark: "#0b7f73", layers, defs, seed: (i + 3) * 7919 + 13 });
      gk.setLabelVisible(false);
      gk.place(xs[i]);
      gk.setMode("pull");
      return gk;
    });
    let raf = 0;
    let last = performance.now();
    let t = Math.random() * 2;
    let kick = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      kick += dt;
      if (kick > 2.2) {
        kick = 0;
        pullers.forEach((p, i) => window.setTimeout(() => p.doHeave(0.75), i * 120));
      }
      pullers.forEach((p, i) => p.update(dt, { mode: "pull", targetX: xs[i], ropeY, tension: 0.75, emotion: kick < 0.7 ? "beast" : "confident", t, sink: 0 }, nothing));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      for (const p of pullers) p.destroy();
      svg.replaceChildren();
    };
  }, [animal]);
  return <svg ref={ref} className="animal-art" viewBox={VIEW} aria-hidden />;
}

/** Geckos, dogs, cats or frogs: tap one to start drafting with it. The player's last choice is ringed. */
export function AnimalPick({ last, onPick }: { last: Animal | null; onPick: (a: Animal) => void }) {
  return (
    <div className="animal-pick">
      {ANIMALS.map((a) => (
        <button key={a.id} className={`animal-card ${a.id}${a.id === last ? " last" : ""}`} onClick={() => onPick(a.id)} aria-label={`${COPY[a.id].name}. ${COPY[a.id].blurb}`}>
          <Portrait animal={a.id} />
          <span className="animal-name">{COPY[a.id].name}</span>
          <span className="animal-blurb">{COPY[a.id].blurb}</span>
        </button>
      ))}
    </div>
  );
}
