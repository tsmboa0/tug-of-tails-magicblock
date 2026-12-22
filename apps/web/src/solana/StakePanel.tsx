// Staked play on Solana devnet: connect a wallet, stake into the escrow PDA, the house matches it.
import { useCallback, useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, Transaction } from "@solana/web3.js";
import { api } from "../net/api";
import { pollConfirm } from "./tx";
import type { Animal, MatchView } from "@tug/shared";
import { shortAddr, useFaucet } from "./Wallet";

export interface Staking {
  enabled: boolean;
  connected: boolean;
  /** Connected with enough devnet SOL for the chosen stake. */
  ready: boolean;
  stakeSol: number;
  setStakeSol: (n: number) => void;
  programId?: string;
  houseSol?: number;
  balance: number | null;
  address: string | null;
  refreshBalance: () => void;
  play: (team: string[], name: string, animal: Animal) => Promise<string | null>;
}

export function useStaking(): Staking {
  const [enabled, setEnabled] = useState(false);
  const [programId, setProgramId] = useState<string | undefined>();
  const [houseSol, setHouseSol] = useState<number | undefined>();
  const [stakeSol, setStakeSol] = useState(0.05);
  const [balance, setBalance] = useState<number | null>(null);
  const { publicKey, signTransaction, connected } = useWallet();
  const { connection } = useConnection();

  useEffect(() => {
    const load = () =>
      api
        .health()
        .then((h) => {
          const e = h.escrow as { enabled: boolean; programId?: string; houseSol?: number };
          setEnabled(!!e?.enabled);
          setProgramId(e?.programId);
          setHouseSol(e?.houseSol);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  const refreshBalance = useCallback(() => {
    if (!publicKey) return setBalance(null);
    connection.getBalance(publicKey, "confirmed").then((b) => setBalance(b / LAMPORTS_PER_SOL)).catch(() => {});
  }, [publicKey, connection]);
  useEffect(() => {
    refreshBalance();
    const t = setInterval(refreshBalance, 15_000);
    return () => clearInterval(t);
  }, [refreshBalance]);

  const play = useCallback(
    async (team: string[], name: string, animal: Animal) => {
      if (!enabled) throw new Error("Staking is offline right now. Try a free match!");
      if (!publicKey || !signTransaction) throw new Error("Connect a wallet first.");
      const lamports = Math.round(stakeSol * LAMPORTS_PER_SOL);
      const res = await api.create({ mode: "cpu", team, name, animal, wallet: publicKey.toBase58(), stakeLamports: lamports });
      if (!res.escrow) throw new Error("Could not prepare the stake.");
      const tx = Transaction.from(Uint8Array.from(atob(res.escrow.tx), (c) => c.charCodeAt(0)));
      const signed = await signTransaction(tx);
      const raw = signed.serialize();
      const sig = await connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 0 });
      const ok = await pollConfirm(connection, sig, tx.lastValidBlockHeight, raw);
      if (!ok) throw new Error("Devnet didn't confirm the stake in time. Nothing was taken. Please try again.");
      const out = await api.post<{ match: MatchView }>("/api/escrow/confirm", { matchId: res.escrow.matchId, sig });
      refreshBalance();
      return out.match.id;
    },
    [enabled, publicKey, signTransaction, connection, stakeSol, refreshBalance],
  );

  return {
    enabled,
    connected: connected && !!publicKey,
    ready: enabled && connected && balance !== null && balance >= stakeSol + 0.005,
    stakeSol,
    setStakeSol,
    programId,
    houseSol,
    balance,
    address: publicKey?.toBase58() ?? null,
    refreshBalance,
    play,
  };
}

export function StakePanel({ staking, onToast }: { staking: Staking; onToast: (s: string) => void }) {
  const { dripping, drip } = useFaucet(staking, onToast);

  if (!staking.enabled) return <div className="stake-row">On-chain escrow is warming up. Free matches work right now.</div>;

  // the main button says "Connect wallet" until there is one
  if (!staking.connected) return <div className="stake-row">Connect a wallet to stake. It's devnet SOL, so it's play money.</div>;

  return (
    <div className="stake-box">
      <div className="stake-row">
        <span className="chip" title={staking.address ?? ""}>
          ◎ {staking.address ? shortAddr(staking.address) : ""} · {staking.balance === null ? "…" : `${staking.balance.toFixed(2)} SOL`}
        </span>
        <button className="btn small sky" disabled={dripping} onClick={drip}>
          {dripping ? "Sending…" : "Get devnet SOL"}
        </button>
      </div>
      <div className="stake-row">
        <b>Stake</b>
        {[0.05, 0.1, 0.25].map((v) => (
          <button key={v} className={`tab ${staking.stakeSol === v ? "on" : ""}`} aria-pressed={staking.stakeSol === v} onClick={() => staking.setStakeSol(v)}>
            {v}
          </button>
        ))}
        <span className="stake-note">Win {(staking.stakeSol * 2).toFixed(2)} SOL. Held in escrow until the whistle.</span>
      </div>
    </div>
  );
}
