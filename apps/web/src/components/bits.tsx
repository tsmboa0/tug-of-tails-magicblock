import type { MatchView } from "@tug/shared";
import { explorerAccount } from "../net/rollup";
import type { CSSProperties } from "react";

export function Spark({ data, up, className }: { data: number[]; up: boolean; className?: string }) {
  if (!data?.length) return <svg className={className} />;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const w = 160;
  const h = 30;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, h - 3 - ((v - min) / (max - min || 1)) * (h - 6)]);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const c = up ? "#17935a" : "#d63c41";
  return (
    <svg className={className} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <path d={`${d}L${w} ${h}L0 ${h}Z`} fill={c} opacity={0.12} />
      <path d={d} fill="none" stroke={c} strokeWidth={2.2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function TokenImg({ src, size = 28, style }: { src: string; size?: number; style?: CSSProperties }) {
  return <img src={src} width={size} height={size} alt="" loading="lazy" style={{ borderRadius: "50%", ...style }} />;
}

export function Logo({ size = 120 }: { size?: number | string }) {
  return (
    <div className="logo" style={{ ["--logo-size" as string]: typeof size === "number" ? `${size}px` : size }} aria-label="Tug of Tails">
      <span className="w tug">TUG</span>
      <span className="of">of</span>
      <span className="w tails">TAILS</span>
    </div>
  );
}

/** The match is refereed on-chain: on the MagicBlock rollup during play, prices from its Pyth oracle. */
export function OnChainBadge({ m, rollup }: { m?: MatchView | null; rollup?: { ticks: number; direct: boolean } | null }) {
  const live = !!rollup?.direct && (m?.phase === "live" || m?.phase === "countdown");
  const href = m?.chain ? explorerAccount(m.chain.match) : "https://www.magicblock.xyz";
  return (
    <a className="cg-badge chain-badge" href={href} target="_blank" rel="noreferrer" title="Every pull is refereed on-chain on a MagicBlock Ephemeral Rollup, from MagicBlock's real-time Pyth price oracle">
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="11" fill="#7c5cff" stroke="#fff4de" strokeWidth="1.5" />
        <path d="M13.5 4.5 7.5 13h4l-1 6.5L16.5 11h-4z" fill="#fff" />
      </svg>
      {live ? (
        <>
          Live from the <b>MagicBlock</b> rollup · tick {rollup!.ticks}
        </>
      ) : (
        <>
          On-chain on <b>MagicBlock</b> · prices by Pyth
        </>
      )}
    </a>
  );
}

export function wiggleLevel(sigma1m: number) {
  // usual one-minute move → 1..5 bars
  return Math.max(1, Math.min(5, Math.round((Math.log10(sigma1m * 100) + 1.3) * 3.2)));
}
