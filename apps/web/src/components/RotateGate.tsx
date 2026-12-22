import { motion } from "motion/react";

/** Blocks the match on an upright phone until it's turned sideways (or we turn the page for it). */
const WHY = {
  start: "Tug of war needs room. The match starts as soon as you turn.",
  live: "Your team is pulling right now. Turn your phone to see them!",
  done: "Tug of war needs room. Turn to see how it ended.",
};

export function RotateGate({ scene = "start", onForce, onBack }: { scene?: keyof typeof WHY; onForce: () => void; onBack: () => void }) {
  return (
    <motion.div className="rotate-gate" role="dialog" aria-modal="true" aria-labelledby="rot-title" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <div className="rot-art" aria-hidden>
        <svg viewBox="-110 -110 220 220">
          <circle r="104" fill="#ffd894" opacity=".35" />
          <path d="M-78 -46A90 90 0 0 1 -30 -85" fill="none" stroke="#2a1a10" strokeWidth="7" strokeLinecap="round" />
          <path d="M-84 -66L-79 -44L-57 -50" fill="none" stroke="#2a1a10" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <g className="rot-phone">
            <rect x="-40" y="-74" width="80" height="148" rx="16" fill="#2a1a10" />
            <rect x="-33" y="-64" width="66" height="128" rx="8" fill="#fff4de" />
            {/* drawn sideways, so it reads upright once the phone is turned */}
            <g transform="rotate(90)">
              <rect x="-64" y="12" width="128" height="21" fill="#e4ae6d" />
              <ellipse cx="0" cy="21" rx="17" ry="6" fill="#5b3920" />
              <path d="M-46 6Q0 13 46 6" fill="none" stroke="#a8702f" strokeWidth="4" strokeLinecap="round" />
              <g stroke="#2a1a10" strokeWidth="3">
                <ellipse cx="-44" cy="4" rx="11" ry="13" fill="#19c3b1" />
                <ellipse cx="-41" cy="-12" rx="14" ry="10" fill="#7ed957" />
                <circle cx="-42" cy="-19" r="6" fill="#f8b847" />
                <ellipse cx="44" cy="4" rx="11" ry="13" fill="#ff6a4d" />
                <ellipse cx="41" cy="-12" rx="14" ry="10" fill="#9a8ff0" />
                <circle cx="42" cy="-19" r="6" fill="#f8b847" />
              </g>
              <ellipse cx="-41" cy="-19" rx="1.8" ry="4.2" fill="#1a0d07" />
              <ellipse cx="41" cy="-19" rx="1.8" ry="4.2" fill="#1a0d07" />
            </g>
          </g>
        </svg>
      </div>
      <h2 id="rot-title">Turn your phone sideways</h2>
      <p>{WHY[scene]}</p>
      <button className="btn gold" onClick={onForce}>
        Rotate it for me
      </button>
      <p className="rot-hint">Rotation lock on? Tap that, then turn your phone.</p>
      <button className="btn cream small" onClick={onBack}>
        Back
      </button>
    </motion.div>
  );
}
