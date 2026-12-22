// Wallet UI: the connect button, the wallet picker and the account menu (balance, devnet SOL, disconnect).
import { useCallback, useState } from "react";
import { motion } from "motion/react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { api } from "../net/api";
import type { Staking } from "./StakePanel";

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function WalletIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M4 7.5C4 5.6 5.4 4.5 7 4.5h10.2c1 0 1.8.8 1.8 1.8v1.2" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <rect x="3" y="7" width="18.4" height="13" rx="3.4" fill="none" stroke="currentColor" strokeWidth="2.6" />
      <path d="M21 11.2h-4.2a2.4 2.4 0 0 0 0 4.8H21" fill="none" stroke="currentColor" strokeWidth="2.6" />
      <circle cx="17" cy="13.6" r="1.1" fill="currentColor" />
    </svg>
  );
}

/** Devnet SOL from the game's own faucet. */
export function useFaucet(staking: Staking, onToast: (s: string) => void) {
  const [dripping, setDripping] = useState(false);
  const drip = useCallback(async () => {
    if (!staking.address) return;
    setDripping(true);
    try {
      await api.post("/api/faucet", { wallet: staking.address });
      onToast("0.5 devnet SOL added to your wallet!");
      setTimeout(staking.refreshBalance, 1200);
    } catch (e) {
      onToast((e as Error).message);
    } finally {
      setDripping(false);
    }
  }, [staking.address, staking.refreshBalance, onToast]);
  return { dripping, drip };
}

export function WalletButton({ staking, onConnect, onPlay, onToast }: { staking: Staking; onConnect: () => void; onPlay?: () => void; onToast: (s: string) => void }) {
  const { connected, connecting, disconnect, wallet } = useWallet();
  const [open, setOpen] = useState(false);
  const { dripping, drip } = useFaucet(staking, onToast);

  if (!connected || !staking.address)
    return (
      <button className="btn small sky wallet-btn" onClick={onConnect} disabled={connecting}>
        <WalletIcon /> {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );

  return (
    <div className="wallet-wrap">
      <button className="btn small cream wallet-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu">
        {wallet?.adapter.icon ? <img src={wallet.adapter.icon} alt="" width={20} height={20} /> : <WalletIcon />}
        <span className="num">{staking.balance === null ? shortAddr(staking.address) : `${staking.balance.toFixed(2)} SOL`}</span>
      </button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={() => setOpen(false)} />
          <motion.div className="wallet-menu panel" role="menu" initial={{ opacity: 0, y: -8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.14 }}>
            <div className="wm-head">
              <b>{shortAddr(staking.address)}</b>
              <span className="chip">Devnet</span>
            </div>
            <div className="wm-balance num">{staking.balance === null ? "…" : staking.balance.toFixed(3)} SOL</div>
            {onPlay && (
              <button role="menuitem" className="btn small gold" onClick={() => (setOpen(false), onPlay())}>
                Play for SOL
              </button>
            )}
            <button role="menuitem" className="btn small sky" onClick={drip} disabled={dripping}>
              {dripping ? "Sending…" : "Get 0.5 devnet SOL"}
            </button>
            <button
              role="menuitem"
              className="btn small cream"
              onClick={() =>
                navigator.clipboard
                  ?.writeText(staking.address!)
                  .then(() => onToast("Address copied"))
                  .catch(() => onToast(staking.address!))
              }
            >
              Copy address
            </button>
            <button role="menuitem" className="btn small cream" onClick={() => (setOpen(false), void disconnect())}>
              Disconnect
            </button>
          </motion.div>
        </>
      )}
    </div>
  );
}

const INSTALL = [
  { name: "Phantom", url: "https://phantom.com/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
  { name: "Backpack", url: "https://backpack.app/download" },
];

/** Phone browsers can't see wallet apps, so reopen this page inside the wallet's own browser. */
function openInWallet() {
  const here = encodeURIComponent(location.href);
  const ref = encodeURIComponent(location.origin);
  return [
    { name: "Phantom", url: `https://phantom.app/ul/browse/${here}?ref=${ref}` },
    { name: "Solflare", url: `https://solflare.com/ul/v1/browse/${here}?ref=${ref}` },
  ];
}

export function WalletPicker({ onClose, touch }: { onClose: () => void; touch: boolean }) {
  const { wallets, select } = useWallet();
  const usable = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  return (
    <div className="modal-bg" onClick={onClose}>
      <motion.div className="modal panel wallet-modal" role="dialog" aria-modal="true" aria-labelledby="wallet-title" onClick={(e) => e.stopPropagation()} initial={{ scale: 0.92, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}>
        <h2 id="wallet-title">Connect a wallet</h2>
        <p>You only need one to play for SOL. Everything runs on devnet, so it's play money.</p>
        <div className="wallet-list">
          {usable.map((w) => (
            <button
              key={w.adapter.name}
              className="btn cream"
              onClick={() => {
                select(w.adapter.name); // the provider connects as soon as a wallet is selected
                onClose();
              }}
            >
              <img src={w.adapter.icon} alt="" width={28} height={28} /> {w.adapter.name}
            </button>
          ))}
          {!usable.length &&
            (touch ? openInWallet() : INSTALL).map((w) => (
              <a key={w.name} className="btn cream" href={w.url} {...(touch ? {} : { target: "_blank", rel: "noreferrer" })}>
                {touch ? `Open in ${w.name}` : `Get ${w.name}`}
              </a>
            ))}
        </div>
        {!usable.length && <p>{touch ? "This reopens the game inside your wallet app, where it can connect." : "Install one, then reload this page."}</p>}
        <p className="fine">In Phantom, turn on devnet under Settings → Developer Settings → Testnet Mode.</p>
        <button className="btn small cream" onClick={onClose}>
          Close
        </button>
      </motion.div>
    </div>
  );
}
