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

export function CgBadge() {
  return (
    <a className="cg-badge" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="11" fill="#8ee07a" stroke="#fff4de" strokeWidth="1.5" />
        <circle cx="15" cy="9" r="3" fill="#fff" />
        <circle cx="15.6" cy="9" r="1.4" fill="#2a1a10" />
      </svg>
      Data by <b>CoinGecko API</b>
    </a>
  );
}

export function wiggleLevel(sigma1m: number) {
  // usual one-minute move → 1..5 bars
  return Math.max(1, Math.min(5, Math.round((Math.log10(sigma1m * 100) + 1.3) * 3.2)));
}
