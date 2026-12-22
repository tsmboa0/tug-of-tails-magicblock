// Reads a match straight off the MagicBlock Ephemeral Rollup it's delegated to: the browser subscribes
// to the match account over the rollup's websocket and decodes it itself, so the rope moves on the
// program's own numbers, not on anything the game server says.
import { Connection, PublicKey } from "@solana/web3.js";
import { decodeMatch, ropeOf, MATCH_ACCOUNT_SIZE, type ChainInfo, type ChainMatch } from "@tug/shared";

export interface RollupTick {
  /** Coins whose price changed in this update. */
  changed: string[];
  prices: Record<string, number>;
  baseline: Record<string, number>;
  z: Record<string, number>;
  pulls: [number, number];
  D: number;
  rope: number;
  raw: ChainMatch;
}

export class RollupFeed {
  private conn: Connection;
  private sub: number | null = null;
  private prices: Record<string, number> = {};
  lastAt = 0;
  updates = 0;
  ticks = 0;

  constructor(private info: ChainInfo, private on: (t: RollupTick) => void) {
    this.conn = new Connection(info.rpc, { commitment: "confirmed", wsEndpoint: info.ws });
    this.sub = this.conn.onAccountChange(
      new PublicKey(info.match),
      (a) => {
        // once the result is committed back to Solana the rollup's copy goes away: nothing left to follow
        if (a.data.length < MATCH_ACCOUNT_SIZE) return this.close();
        this.handle(decodeMatch(a.data));
      },
      { commitment: "confirmed" },
    );
  }

  /** Fresh data within the last 1.5 s. */
  healthy() {
    return Date.now() - this.lastAt < 1500;
  }

  private handle(cm: ChainMatch) {
    const slots = this.info.slots;
    const expo = this.info.expo;
    if (!slots || !expo) return;
    this.lastAt = Date.now();
    this.updates++;
    this.ticks = cm.ticks;
    const live = cm.phase === "live" || cm.phase === "done";
    const prices: Record<string, number> = {};
    const baseline: Record<string, number> = {};
    const z: Record<string, number> = {};
    const changed: string[] = [];
    slots.forEach((id, i) => {
      if (cm.price[i] <= 0n) return;
      const p = Number(cm.price[i]) * 10 ** expo[i];
      prices[id] = p;
      baseline[id] = Number(cm.base[i]) * 10 ** expo[i];
      z[id] = live ? cm.z[i] / 1e6 : 0;
      if (live && this.prices[id] !== undefined && this.prices[id] !== p) changed.push(id);
    });
    this.prices = prices;
    const D = cm.d / 1e6;
    this.on({ changed, prices, baseline, z, pulls: [cm.pullA / 1e6, cm.pullB / 1e6], D, rope: ropeOf(D), raw: cm });
  }

  close() {
    if (this.sub !== null) void this.conn.removeAccountChangeListener(this.sub).catch(() => {});
    this.sub = null;
  }
}

/** Explorer links: Solana devnet, or the rollup through the explorer's custom-RPC mode. */
export const explorerTx = (sig: string, rollupRpc?: string) =>
  rollupRpc ? `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(rollupRpc)}` : `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAccount = (key: string) => `https://explorer.solana.com/address/${key}?cluster=devnet`;
