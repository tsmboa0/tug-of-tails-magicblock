import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Logo, OnChainBadge, TokenImg } from "../components/bits";
import { api, apiUrl, type RecentResult } from "../net/api";
import { rosterNow } from "../lib/store";

export function Home({ onPlay, onChallenge, onStaked, onHow, stakingEnabled }: { onPlay: () => void; onChallenge: () => void; onStaked: () => void; onHow: () => void; stakingEnabled: boolean }) {
  const [recent, setRecent] = useState<RecentResult[]>([]);
  useEffect(() => {
    const load = () => api.recent().then((r) => setRecent(r.recent)).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  const img = (id: string) => rosterNow().find((t) => t.id === id)?.image ?? `/coins/${id}.png`;
  const sym = (id: string) => rosterNow().find((t) => t.id === id)?.symbol ?? id;

  return (
    <div className="home">
      <motion.div initial={{ y: -40, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 160, damping: 13 }}>
        <Logo size="clamp(64px, 11.5vh, 118px)" />
      </motion.div>
      <motion.div className="tagline" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}>
        Pick five tokens. The market pulls the rope.
      </motion.div>
      <motion.div className="cta" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, type: "spring", stiffness: 200, damping: 16 }}>
        <button className="btn big" onClick={onPlay}>
          ▶ PLAY
        </button>
        <button className="btn jade" onClick={onChallenge}>
          Challenge a friend
        </button>
        <button className="btn gold" onClick={onStaked} title={stakingEnabled ? "Stake devnet SOL in the on-chain escrow" : "Staking is warming up"}>
          ◎ Play for SOL
        </button>
      </motion.div>
      <motion.div className="sub-cta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}>
        <button className="btn cream small" onClick={onHow}>
          How it works
        </button>
      </motion.div>

      {recent.length > 0 && (
        <div className="ticker" aria-label="Recent results">
          <span className="live-dot" />
          <span style={{ color: "#ffc93c", fontFamily: "var(--display)", fontSize: 14 }}>LIVE RESULTS</span>
          {recent.slice(0, 6).map((r, i) => (
            <span key={r.id} className="item">
              {i > 0 && <span className="sep">•</span>}
              <span style={{ display: "inline-flex", marginRight: 2 }}>
                {(r.winner === "B" ? r.b.tokens : r.a.tokens).slice(0, 3).map((id) => (
                  <TokenImg key={id} src={img(id)} size={18} style={{ marginLeft: -4, border: "1.5px solid #2a1a10", background: "#fff" }} />
                ))}
              </span>
              {r.winner === "draw" ? (
                <span>
                  {r.a.name} and {r.b.name} drew
                </span>
              ) : (
                <span>
                  <b>{r.winner === "A" ? r.a.name : r.b.name}</b> beat {r.winner === "A" ? r.b.name : r.a.name}
                  {r.reason === "ko" ? ` by KO in ${Math.round(r.durationMs / 1000)}s` : ` by ${r.margin.toFixed(1)} pull`}
                  {r.mvp ? ` · MVP ${sym(r.mvp)}` : ""}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
      <div className="corner">
        <OnChainBadge />
      </div>
    </div>
  );
}
