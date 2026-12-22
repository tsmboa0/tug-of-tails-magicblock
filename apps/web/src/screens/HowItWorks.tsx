import { motion } from "motion/react";
import { D_KO, KO_GRACE_SECONDS, Z_CLAMP } from "@tug/shared";

export function HowItWorks({ onClose, programId }: { onClose: () => void; programId?: string }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <motion.div className="modal panel" onClick={(e) => e.stopPropagation()} initial={{ scale: 0.9, opacity: 0, y: 30 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 22 }}>
        <h2>How it works</h2>
        <p>Tug of war, where every animal on the rope is a live Solana token and the market does the pulling.</p>
        <div className="steps">
          <div className="step">
            <div className="n">1</div>
            <h4>Pick five</h4>
            <p>Choose geckos, dogs, cats or frogs, then five tokens from the live Solana roster. Each token joins your team as one of them, wearing its logo.</p>
          </div>
          <div className="step">
            <div className="n">2</div>
            <h4>Prices pull</h4>
            <p>For 60 seconds, live prices from MagicBlock&apos;s Pyth oracle move the rope five times a second. When a token rises, its animal heaves. When it falls, it slips. The whole match is refereed on-chain on a MagicBlock Ephemeral Rollup: a crank reads the oracle and scores every pull, and the result is committed back to Solana.</p>
          </div>
          <div className="step">
            <div className="n">3</div>
            <h4>Into the mud</h4>
            <p>Whoever has the rope on their side at the whistle wins. Pull the other team over the edge first and it's an instant KO.</p>
          </div>
        </div>
        <h4 style={{ fontFamily: "var(--display)", fontWeight: 400, fontSize: 22, margin: "6px 0" }}>Why Bitcoin can beat a memecoin</h4>
        <p>
          Every token is measured against its own <b>usual wiggle</b>: how much that token normally moves in a minute (measured from the oracle&apos;s own recent prices). If Bitcoin usually moves 0.09% a minute and moves +0.18%, it pulls with strength <b>+2</b>. A memecoin that usually moves 0.5% needs +1% to pull as hard. So picks are about which way tokens will move, not who picked the wildest coins.
        </p>
        <ul>
          <li>Team pull = the sum of your five tokens' pulls. The rope sits on the side with more pull.</li>
          <li>One token can pull at most {Z_CLAMP}, so it takes a team to win.</li>
          <li>After the first {KO_GRACE_SECONDS} seconds, a lead of {D_KO.toFixed(1)} pull drags the other team into the mud: KO.</li>
          <li>The server referees every match from the live price stream and publishes the full price log with a hash, so anyone can check the result.</li>
        </ul>
        <h4 style={{ fontFamily: "var(--display)", fontWeight: 400, fontSize: 22, margin: "10px 0 6px" }}>Playing for SOL (devnet)</h4>
        <p>
          Stakes go into a small Solana escrow program, one account per match, never into our wallet. The referee can only pay the winner or refund both players, and if it ever goes quiet, anyone can trigger a refund after the deadline. Devnet only for now.
          {programId && (
            <>
              {" "}
              Program: <code style={{ fontSize: 12 }}>{programId}</code>
            </>
          )}
        </p>
        <div style={{ textAlign: "center", marginTop: 18 }}>
          <button className="btn" onClick={onClose}>
            Got it, let's pull
          </button>
        </div>
      </motion.div>
    </div>
  );
}
