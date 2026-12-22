// Dev harness: the arena running on a simulated feed. Open with ?dev=arena
// Keys: r restart · k left KO · l right KO · d draw · f skip to final 8 s · space pause
import { useEffect, useRef, useState } from "react";
import { ArenaEngine, type GeckoSpec } from "./game/engine";
import { paletteForToken, fallbackPalette } from "./game/palette";
import { SimFeed } from "./game/sim";
import { MATCH_SECONDS, fmtPct } from "@tug/shared";

export const DEV_TOKENS = [
  { id: "solana", symbol: "sol", image: "https://coin-images.coingecko.com/coins/images/4128/large/solana.png", mcap: 32.6e9, price: 54.78, sigma1m: 0.00087 },
  { id: "bonk", symbol: "bonk", image: "https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg", mcap: 154e6, price: 1.76e-6, sigma1m: 0.00082 },
  { id: "jupiter-exchange-solana", symbol: "jup", image: "https://coin-images.coingecko.com/coins/images/34188/large/jup.png", mcap: 597e6, price: 0.1799, sigma1m: 0.00114 },
  { id: "dogwifcoin", symbol: "wif", image: "https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg", mcap: 102e6, price: 0.1024, sigma1m: 0.00109 },
  { id: "render-token", symbol: "render", image: "https://coin-images.coingecko.com/coins/images/11636/large/rndr.png", mcap: 537e6, price: 0.9655, sigma1m: 0.00089 },
  { id: "official-trump", symbol: "trump", image: "https://coin-images.coingecko.com/coins/images/53746/large/trump.png", mcap: 232e6, price: 0.718, sigma1m: 0.00142 },
  { id: "pudgy-penguins", symbol: "pengu", image: "https://coin-images.coingecko.com/coins/images/52622/large/PUDGY_PENGUINS_PENGU_PFP.png", mcap: 184e6, price: 0.00293, sigma1m: 0.00113 },
  { id: "coinbase-wrapped-btc", symbol: "cbbtc", image: "https://coin-images.coingecko.com/coins/images/40143/large/cbbtc.webp", mcap: 4.67e9, price: 43665, sigma1m: 0.0009 },
  { id: "popcat", symbol: "popcat", image: "https://coin-images.coingecko.com/coins/images/33760/large/image.jpg", mcap: 21.7e6, price: 0.0222, sigma1m: 0.00118 },
  { id: "fartcoin", symbol: "fartcoin", image: "https://coin-images.coingecko.com/coins/images/50891/large/fart.jpg", mcap: 53e6, price: 0.0529, sigma1m: 0.00128 },
];

export function scaleForMcap(mcap: number) {
  const k = Math.min(1, Math.max(0, (Math.log10(Math.max(mcap, 1)) - 7) / 3.5));
  return 0.98 + k * 0.2;
}

export function DevArena() {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hud, setHud] = useState({ phase: "idle", left: MATCH_SECONDS, rope: 0, D: 0 });

  useEffect(() => {
    const eng = new ArenaEngine();
    eng.mount(svgRef.current!);
    (window as unknown as { eng: ArenaEngine }).eng = eng;
    const left = DEV_TOKENS.slice(0, 5);
    const right = DEV_TOKENS.slice(5, 10);
    const spec = (t: (typeof DEV_TOKENS)[number]): GeckoSpec => ({ id: t.id, symbol: t.symbol, image: t.image, palette: fallbackPalette(t.id), scale: scaleForMcap(t.mcap) });
    eng.setTeams(left.map(spec), right.map(spec));
    for (const t of left) paletteForToken(t.id, t.image).then((p) => eng.setPalette(t.id, -1, p));
    for (const t of right) paletteForToken(t.id, t.image).then((p) => eng.setPalette(t.id, 1, p));
    eng.start();

    const params = new URLSearchParams(location.search);
    let phase: "idle" | "ready" | "live" | "finish" = "idle";
    let phaseT = 0;
    let sim = new SimFeed([...left, ...right], 1.8);
    let paused = false;
    const ids = (a: typeof left) => a.map((t) => t.id);
    const startAt = Number(params.get("start") ?? 2);

    const restart = () => {
      phase = "idle";
      phaseT = 0;
      sim = new SimFeed([...left, ...right], 1.8);
      eng.setPhase("idle");
      eng.setRope(0);
      left.forEach((t, i) => eng.setLabelText(-1, i, t.symbol.toUpperCase(), 0));
      right.forEach((t, i) => eng.setLabelText(1, i, t.symbol.toUpperCase(), 0));
    };
    restart();

    const tick = (dt: number) => {
      if (paused) return;
      phaseT += dt;
      if (phase === "idle" && phaseT > startAt) {
        phase = "ready";
        phaseT = 0;
        eng.setPhase("ready");
      } else if (phase === "ready" && phaseT > 3) {
        phase = "live";
        phaseT = 0;
        eng.setPhase("live");
      } else if (phase === "live") {
        const ticks = sim.step(dt);
        for (const tk of ticks) {
          const side = left.some((t) => t.id === tk.id) ? -1 : 1;
          const arr = side < 0 ? left : right;
          const i = arr.findIndex((t) => t.id === tk.id);
          const prevZ = eng.slots.find((s) => s.side === side && s.index === i)?.z ?? 0;
          const z = sim.z[tk.id];
          const move = sim.prices[tk.id] / sim.baseline[tk.id] - 1;
          eng.setPull(side as -1 | 1, i, z, z - prevZ, `${arr[i].symbol.toUpperCase()} ${fmtPct(move)}`);
        }
        const r = sim.rope(ids(left), ids(right));
        eng.setRope(r.rope);
        const remaining = MATCH_SECONDS - phaseT;
        eng.intensityFor(remaining);
        if (r.ko || remaining <= 0) {
          phase = "finish";
          phaseT = 0;
          eng.finish(Math.abs(r.D) < 0.05 ? 0 : r.D > 0 ? -1 : 1);
        }
        setHud({ phase, left: Math.max(0, remaining), rope: r.rope, D: r.D });
      } else if (phase === "finish" && phaseT > 9 && !params.get("hold")) {
        restart();
      }
    };
    const w = window as unknown as Record<string, unknown>;
    w.devAdvance = (sec: number, fps = 60) => {
      const n = Math.round(sec * fps);
      for (let i = 0; i < n; i++) {
        tick(1 / fps);
        eng.frame(1 / fps);
      }
      return { phase, phaseT: phaseT.toFixed(2) };
    };
    w.devFinish = (wv: -1 | 0 | 1) => {
      if (phase !== "live") {
        phase = "live";
        eng.setPhase("live");
      }
      phase = "finish";
      phaseT = 0;
      eng.finish(wv);
    };
    w.devRope = (u: number) => eng.setRope(u);
    w.devPhase = (p: "idle" | "ready" | "live") => {
      phase = p;
      phaseT = 0;
      eng.setPhase(p);
    };

    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      tick(dt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "r") restart();
      if (e.key === " ") {
        paused = !paused;
        if (paused) eng.stop();
        else eng.start();
      }
      if (e.key === "k" || e.key === "l" || e.key === "d") {
        if (phase !== "live") {
          phase = "live";
          eng.setPhase("live");
        }
        phase = "finish";
        phaseT = 0;
        eng.finish(e.key === "k" ? -1 : e.key === "l" ? 1 : 0);
      }
      if (e.key === "f" && phase === "live") phaseT = MATCH_SECONDS - 8;
      if (e.key === "1") eng.setRope(0.9);
      if (e.key === "2") eng.setRope(-0.9);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      eng.destroy();
    };
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#2a1a10" }}>
      <svg ref={svgRef} style={{ width: "100%", height: "100%", display: "block" }} />
      <div style={{ position: "fixed", left: 12, top: 10, font: "800 13px Nunito", color: "#fff", textShadow: "0 1px 2px #000", pointerEvents: "none" }}>
        {hud.phase} · {hud.left.toFixed(1)}s · rope {hud.rope.toFixed(2)} · D {hud.D.toFixed(2)}
      </div>
    </div>
  );
}
