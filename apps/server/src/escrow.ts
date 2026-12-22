// Solana devnet escrow integration: builds create/join transactions for players to sign,
// joins as the house for staked CPU matches, settles with the result hash, refunds, faucet.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import type { Hono } from "hono";
import type { Animal, Mode, EscrowInfo } from "@tug/shared";
import type { Match, MatchEngine } from "./engine";

interface Helpers {
  limited: (key: string, max: number, windowMs: number) => boolean;
  ipOf: (c: { req: { header: (k: string) => string | undefined } }) => string;
}

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const PROGRAM_ID = process.env.ESCROW_PROGRAM_ID ? new PublicKey(process.env.ESCROW_PROGRAM_ID) : null;
const RPC = process.env.SOLANA_RPC ?? (process.env.HELIUS_API_KEY ? `https://devnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}` : "https://api.devnet.solana.com");
const MIN_STAKE = 0.01 * LAMPORTS_PER_SOL;
const MAX_STAKE = 1 * LAMPORTS_PER_SOL;
const FAUCET_LAMPORTS = 0.5 * LAMPORTS_PER_SOL;

function loadKeypair(): Keypair | null {
  try {
    if (process.env.REFEREE_SECRET) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.REFEREE_SECRET)));
    const p = process.env.REFEREE_KEYPAIR;
    if (!p) return null;
    const full = path.isAbsolute(p) ? p : path.join(ROOT, p);
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(full, "utf8"))));
  } catch (e) {
    console.warn("[escrow] referee keypair unavailable:", (e as Error).message);
    return null;
  }
}


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Confirm by polling signature status over HTTP (websocket confirmations are unreliable on devnet). */
export async function pollConfirm(conn: Connection, sig: string, lastValidBlockHeight?: number, raw?: Buffer | Uint8Array): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    const st = (await conn.getSignatureStatuses([sig]).catch(() => null))?.value[0];
    if (st?.err) throw new Error(`Transaction failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return true;
    if (raw && i % 2 === 0) conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    if (lastValidBlockHeight && i % 5 === 4) {
      const h = await conn.getBlockHeight("confirmed").catch(() => 0);
      if (h > lastValidBlockHeight) return false;
    }
    await sleep(1000);
  }
  return false;
}

/** Sign, send and rebroadcast until confirmed; refreshes the blockhash and retries if it expires. */
async function sendTx(conn: Connection, tx: Transaction, signers: Keypair[], tries = 3): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      tx.recentBlockhash = blockhash;
      tx.lastValidBlockHeight = lastValidBlockHeight;
      tx.feePayer = tx.feePayer ?? signers[0].publicKey;
      tx.signatures = [];
      tx.sign(...signers);
      const raw = tx.serialize();
      const sig = await conn.sendRawTransaction(raw, { skipPreflight: attempt > 0, maxRetries: 0 });
      if (await pollConfirm(conn, sig, lastValidBlockHeight, raw)) return sig;
    } catch (e) {
      last = e;
      if (String((e as Error).message).startsWith("Transaction failed")) throw e;
    }
  }
  throw last ?? new Error("Transaction did not land on devnet");
}

const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const u64 = (n: number | bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const i64 = (n: number | bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(n));
  return b;
};
const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};

export function matchIdBytes(matchId: string) {
  return createHash("sha256").update(`tug:${matchId}`).digest().subarray(0, 16);
}

class Escrow {
  private engine: MatchEngine | null = null;
  private conn = new Connection(RPC, "confirmed");
  private referee = loadKeypair();
  enabled = false;
  private configPda: PublicKey | null = null;
  private faucetLog = new Map<string, number>();
  private lastBalance = 0;

  attach(engine: MatchEngine) {
    this.engine = engine;
    if (!PROGRAM_ID || !this.referee) return;
    this.configPda = PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID)[0];
    void this.boot();
  }

  private async boot() {
    try {
      const info = await this.conn.getAccountInfo(PROGRAM_ID!);
      if (!info?.executable) {
        console.warn("[escrow] program not deployed yet; staking disabled");
        setTimeout(() => void this.boot(), 30_000);
        return;
      }
      const cfg = await this.conn.getAccountInfo(this.configPda!);
      if (!cfg) {
        // initialize: referee = treasury = house key, no fee on devnet
        const ix = new TransactionInstruction({
          programId: PROGRAM_ID!,
          keys: [
            { pubkey: this.configPda!, isSigner: false, isWritable: true },
            { pubkey: this.referee!.publicKey, isSigner: true, isWritable: true },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          ],
          data: Buffer.concat([disc("initialize"), this.referee!.publicKey.toBuffer(), this.referee!.publicKey.toBuffer(), u16(0)]),
        });
        const sig = await sendTx(this.conn, new Transaction().add(ix), [this.referee!]);
        console.log("[escrow] config initialized", sig);
      }
      this.enabled = true;
      this.lastBalance = await this.conn.getBalance(this.referee!.publicKey);
      console.log(`[escrow] ready · program ${PROGRAM_ID!.toBase58()} · house ${this.referee!.publicKey.toBase58()} · ${(this.lastBalance / LAMPORTS_PER_SOL).toFixed(2)} SOL`);
      setInterval(async () => {
        this.lastBalance = await this.conn.getBalance(this.referee!.publicKey).catch(() => this.lastBalance);
      }, 60_000);
    } catch (e) {
      console.warn("[escrow] boot failed", (e as Error).message);
      setTimeout(() => void this.boot(), 30_000);
    }
  }

  status() {
    return {
      enabled: this.enabled,
      programId: PROGRAM_ID?.toBase58(),
      house: this.referee?.publicKey.toBase58(),
      houseSol: Number((this.lastBalance / LAMPORTS_PER_SOL).toFixed(3)),
      cluster: "devnet",
    };
  }

  private pda(matchId: string) {
    return PublicKey.findProgramAddressSync([Buffer.from("match"), matchIdBytes(matchId)], PROGRAM_ID!)[0];
  }

  /** Salted, so nobody can brute-force the picks from the chain before kickoff. The salt is in the match log. */
  private commit(team: string[], matchId: string, salt: string) {
    return createHash("sha256").update(`${[...team].sort().join(",")}:${matchId}:${salt}`).digest();
  }

  private ixCreate(matchId: string, creator: PublicKey, stake: number, team: string[], salt: string) {
    return new TransactionInstruction({
      programId: PROGRAM_ID!,
      keys: [
        { pubkey: this.pda(matchId), isSigner: false, isWritable: true },
        { pubkey: creator, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([disc("create_match"), matchIdBytes(matchId), u64(stake), this.commit(team, matchId, salt), i64(900)]),
    });
  }

  private ixJoin(matchId: string, joiner: PublicKey, team: string[], salt: string) {
    return new TransactionInstruction({
      programId: PROGRAM_ID!,
      keys: [
        { pubkey: this.pda(matchId), isSigner: false, isWritable: true },
        { pubkey: joiner, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([disc("join_match"), this.commit(team, matchId, salt)]),
    });
  }

  private async unsignedTx(ix: TransactionInstruction, payer: PublicKey) {
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 60000 }), ix);
    return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  }

  /** Read the on-chain match account. */
  private async readMatch(matchId: string) {
    const acc = await this.conn.getAccountInfo(this.pda(matchId), "confirmed");
    if (!acc || !acc.owner.equals(PROGRAM_ID!)) return null;
    const d = acc.data;
    let o = 8;
    const id = d.subarray(o, o + 16); o += 16;
    const creator = new PublicKey(d.subarray(o, o + 32)); o += 32;
    const joiner = new PublicKey(d.subarray(o, o + 32)); o += 32;
    const stake = Number(d.readBigUInt64LE(o)); o += 8;
    const state = d[o];
    return { id, creator, joiner, stake, state };
  }

  // ---------------------------------------------------------------- flows
  async prepare(o: { mode: Mode; team: string[]; name: string; animal: Animal; wallet: string | null; stakeLamports: number; persona: string | null }) {
    if (!this.enabled || !this.engine) throw new Error("Staking is offline right now. Try a free match!");
    if (!o.wallet) throw new Error("Connect a wallet first.");
    const stake = Math.round(o.stakeLamports);
    if (!(stake >= MIN_STAKE && stake <= MAX_STAKE)) throw new Error("Stake must be between 0.01 and 1 SOL (devnet).");
    if (o.mode === "cpu" && this.lastBalance < stake + 0.05 * LAMPORTS_PER_SOL) throw new Error("The house is out of devnet SOL. Try a smaller stake.");
    const wallet = new PublicKey(o.wallet);
    const m = this.engine.create({ mode: o.mode, team: o.team, name: o.name, animal: o.animal, persona: o.persona, wallet: o.wallet, autoStart: false });
    m.escrow = { matchPda: this.pda(m.id).toBase58(), stakeLamports: stake, state: "none" } satisfies EscrowInfo;
    m.onDone = (mm) => void this.settle(mm);
    const tx = await this.unsignedTx(this.ixCreate(m.id, wallet, stake, o.team, m.salt), wallet);
    return { escrow: { matchId: m.id, tx, matchPda: m.escrow.matchPda, stakeLamports: stake } };
  }

  /** After the player's create tx lands: verify on-chain, then the house joins (CPU) or we wait for a rival (PvP). */
  async confirmCreate(matchId: string, sig: string) {
    const m = this.engine?.matches.get(matchId);
    if (!m || !m.escrow) throw new Error("Match not found.");
    if (m.escrow.state !== "none") return m;
    await pollConfirm(this.conn, sig).catch(() => false);
    const onchain = await this.retry(() => this.readMatch(matchId));
    if (!onchain || onchain.state !== 0 || onchain.stake !== m.escrow.stakeLamports || onchain.creator.toBase58() !== m.teams.A.wallet) throw new Error("Stake not found on-chain yet. Try again in a moment.");
    m.escrow.state = "open";
    m.escrow.createTx = sig;
    if (m.mode === "cpu") {
      const ix = this.ixJoin(m.id, this.referee!.publicKey, m.teams.B!.tokens, m.salt);
      const joinTx = await sendTx(this.conn, new Transaction().add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 60000 }), ix), [this.referee!]);
      m.escrow.joinTx = joinTx;
      m.escrow.state = "joined";
      this.engine!.schedule(m);
    } else {
      this.engine!.push(m);
    }
    return m;
  }

  async prepareJoin(m: Match, o: { team: string[]; name: string; animal: Animal; wallet: string | null }) {
    if (!this.enabled) throw new Error("Staking is offline right now.");
    if (!o.wallet) throw new Error("Connect a wallet to match the stake.");
    if (m.escrow?.state !== "open") throw new Error("This challenge isn't ready for a rival yet.");
    const wallet = new PublicKey(o.wallet);
    pendingJoins.set(m.id, { team: o.team, name: o.name, animal: o.animal, wallet: o.wallet });
    const tx = await this.unsignedTx(this.ixJoin(m.id, wallet, o.team, m.salt), wallet);
    return { escrow: { matchId: m.id, tx, matchPda: m.escrow.matchPda, stakeLamports: m.escrow.stakeLamports } };
  }

  async confirmJoin(matchId: string, sig: string) {
    const m = this.engine?.matches.get(matchId);
    const pj = pendingJoins.get(matchId);
    if (!m || !m.escrow || !pj) throw new Error("Match not found.");
    await pollConfirm(this.conn, sig).catch(() => false);
    const onchain = await this.retry(() => this.readMatch(matchId));
    if (!onchain || onchain.state !== 1 || onchain.joiner.toBase58() !== pj.wallet) throw new Error("Your stake isn't on-chain yet. Try again in a moment.");
    m.escrow.joinTx = sig;
    m.escrow.state = "joined";
    this.engine!.join(m.id, pj);
    this.engine!.schedule(m);
    pendingJoins.delete(matchId);
    return m;
  }

  private async settle(m: Match) {
    if (!m.escrow || m.escrow.state !== "joined") return;
    try {
      const onchain = await this.readMatch(m.id);
      if (!onchain || onchain.state !== 1) return;
      const outcome = !m.result || m.phase === "void" || m.result.winner === "draw" ? 2 : m.result.winner === "A" ? 0 : 1;
      const hash = m.result ? Buffer.from(m.result.resultHash, "hex") : Buffer.alloc(32);
      const ix = new TransactionInstruction({
        programId: PROGRAM_ID!,
        keys: [
          { pubkey: this.pda(m.id), isSigner: false, isWritable: true },
          { pubkey: this.configPda!, isSigner: false, isWritable: false },
          { pubkey: this.referee!.publicKey, isSigner: true, isWritable: false },
          { pubkey: onchain.creator, isSigner: false, isWritable: true },
          { pubkey: onchain.joiner, isSigner: false, isWritable: true },
          { pubkey: this.referee!.publicKey, isSigner: false, isWritable: true },
        ],
        data: Buffer.concat([disc("settle"), Buffer.from([outcome]), hash]),
      });
      const sig = await sendTx(this.conn, new Transaction().add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 60000 }), ix), [this.referee!]);
      m.escrow.settleTx = sig;
      m.escrow.state = outcome === 2 ? "refunded" : "settled";
      this.engine?.push(m);
      this.engine?.archive(m);
      if (m.result) this.engine && this.engineSendResult(m);
      console.log(`[escrow] settled ${m.id} outcome=${outcome} ${sig}`);
    } catch (e) {
      console.warn(`[escrow] settle failed for ${m.id}:`, (e as Error).message);
      setTimeout(() => void this.settle(m), 8000);
    }
  }

  private engineSendResult(m: Match) {
    // re-broadcast the result with the settlement tx attached
    (this.engine as unknown as { send: (id: string, msg: unknown) => void }).send?.(m.id, { type: "result", matchId: m.id, result: m.result, escrow: m.escrow });
  }

  private async retry<T>(f: () => Promise<T | null>, n = 6): Promise<T | null> {
    for (let i = 0; i < n; i++) {
      const v = await f().catch(() => null);
      if (v) return v;
      await new Promise((r) => setTimeout(r, 1200));
    }
    return null;
  }

  async faucet(wallet: string) {
    if (!this.referee) throw new Error("Faucet offline.");
    const to = new PublicKey(wallet);
    const last = this.faucetLog.get(wallet) ?? 0;
    if (Date.now() - last < 60 * 60_000) throw new Error("You already got devnet SOL this hour.");
    if (this.lastBalance < FAUCET_LAMPORTS + 1 * LAMPORTS_PER_SOL) throw new Error("The faucet is dry. Try faucet.solana.com.");
    const sig = await sendTx(this.conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: this.referee.publicKey, toPubkey: to, lamports: FAUCET_LAMPORTS })), [this.referee]);
    this.faucetLog.set(wallet, Date.now());
    this.lastBalance -= FAUCET_LAMPORTS;
    return sig;
  }

  routes(app: Hono, h: Helpers) {
    app.post("/api/escrow/confirm", async (c) => {
      const b = (await c.req.json().catch(() => ({}))) as { matchId?: string; sig?: string; kind?: string };
      try {
        const m = b.kind === "join" ? await this.confirmJoin(String(b.matchId), String(b.sig)) : await this.confirmCreate(String(b.matchId), String(b.sig));
        return c.json({ match: this.engine!.view(m) });
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400);
      }
    });
    app.post("/api/faucet", async (c) => {
      if (h.limited(`f:${h.ipOf(c)}`, 3, 60 * 60_000)) return c.json({ error: "Faucet limit reached for now." }, 429);
      const b = (await c.req.json().catch(() => ({}))) as { wallet?: string };
      try {
        const sig = await this.faucet(String(b.wallet));
        return c.json({ sig });
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400);
      }
    });
  }
}

const pendingJoins = new Map<string, { team: string[]; name: string; animal: Animal; wallet: string }>();

export const escrow = new Escrow();
