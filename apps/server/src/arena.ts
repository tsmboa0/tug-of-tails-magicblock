// Client for the tug-arena program: PDAs, instruction builders and transaction helpers for both
// Solana (devnet) and the MagicBlock Ephemeral Rollup. Used by the game server and the e2e scripts.
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SYSVAR_SLOT_HASHES_PUBKEY,
  Transaction,
  TransactionInstruction,
  type Commitment,
} from "@solana/web3.js";
import { ARENA_PROGRAM_ID, ORACLE_PROGRAM_ID, encodeName } from "@tug/shared";

export const PROGRAM = new PublicKey(ARENA_PROGRAM_ID);
export const ORACLE = new PublicKey(ORACLE_PROGRAM_ID);
export const DELEGATION_PROGRAM = new PublicKey("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh");
export const MAGIC_PROGRAM = new PublicKey("Magic11111111111111111111111111111111111111");
export const MAGIC_CONTEXT = new PublicKey("MagicContext1111111111111111111111111111111");
export const EPHEMERAL_VAULT = new PublicKey("MagicVau1t999999999999999999999999999999999");
export const HYDRA_EPHEMERAL = new PublicKey("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf");
export const VRF_PROGRAM = new PublicKey("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz");
export const VRF_ROLLUP_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");

/** MagicBlock devnet rollups: RPC endpoint and the validator identity to delegate to. */
export const ROLLUPS = {
  us: { rpc: "https://devnet-us.magicblock.app", ws: "wss://devnet-us.magicblock.app", validator: new PublicKey("MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd") },
  eu: { rpc: "https://devnet-eu.magicblock.app", ws: "wss://devnet-eu.magicblock.app", validator: new PublicKey("MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e") },
  as: { rpc: "https://devnet-as.magicblock.app", ws: "wss://devnet-as.magicblock.app", validator: new PublicKey("MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57") },
} as const;
export type RollupId = keyof typeof ROLLUPS;

const DISC = {
  init_config: [23, 235, 115, 232, 168, 96, 1, 231],
  set_config: [108, 158, 154, 175, 212, 98, 52, 66],
  create_match: [107, 2, 184, 145, 70, 142, 17, 165],
  join_match: [244, 8, 47, 130, 192, 59, 179, 44],
  reveal_a: [187, 199, 121, 96, 159, 59, 111, 185],
  deposit: [242, 35, 198, 137, 82, 225, 242, 182],
  delegate_match: [30, 116, 9, 69, 147, 61, 133, 238],
  request_cpu_team: [16, 61, 151, 75, 237, 15, 124, 27],
  kickoff: [49, 150, 1, 184, 153, 135, 151, 100],
  operator_tick: [231, 34, 124, 39, 77, 15, 228, 36],
  call_off: [92, 176, 48, 107, 235, 52, 246, 81],
  call_off_open: [169, 237, 2, 83, 150, 53, 105, 197],
  settle: [175, 42, 185, 87, 144, 131, 102, 212],
  finalize: [171, 61, 218, 56, 127, 115, 12, 217],
  refund_expired: [118, 153, 164, 244, 40, 128, 242, 250],
} as const;
export const MATCH_FINAL_EVENT = Buffer.from([19, 190, 201, 13, 188, 95, 13, 63]);

// ───────────── PDAs
const u64le = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM)[0];
export const matchPda = (id: bigint) => PublicKey.findProgramAddressSync([Buffer.from("match"), u64le(id)], PROGRAM)[0];
export const vaultPda = (m: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("vault"), m.toBuffer()], PROGRAM)[0];
export const identityPda = () => PublicKey.findProgramAddressSync([Buffer.from("identity")], PROGRAM)[0];
export const crankPda = (m: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("crank"), m.toBuffer(), Buffer.alloc(32)], HYDRA_EPHEMERAL)[0];
const feedCache = new Map<number, PublicKey>();
export const feedPda = (feedId: number) => {
  let k = feedCache.get(feedId);
  if (!k) {
    k = PublicKey.findProgramAddressSync([Buffer.from("price_feed"), Buffer.from("pyth-lazer"), Buffer.from(String(feedId))], ORACLE)[0];
    feedCache.set(feedId, k);
  }
  return k;
};
const delegationPdas = (m: PublicKey) => ({
  buffer: PublicKey.findProgramAddressSync([Buffer.from("buffer"), m.toBuffer()], PROGRAM)[0],
  record: PublicKey.findProgramAddressSync([Buffer.from("delegation"), m.toBuffer()], DELEGATION_PROGRAM)[0],
  metadata: PublicKey.findProgramAddressSync([Buffer.from("delegation-metadata"), m.toBuffer()], DELEGATION_PROGRAM)[0],
});

// ───────────── encoding
class W {
  parts: Buffer[] = [];
  u8(n: number) { this.parts.push(Buffer.from([n & 0xff])); return this; }
  u16(n: number) { const b = Buffer.alloc(2); b.writeUInt16LE(n); this.parts.push(b); return this; }
  u32(n: number) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); this.parts.push(b); return this; }
  u64(n: bigint | number) { this.parts.push(u64le(BigInt(n))); return this; }
  bool(v: boolean) { return this.u8(v ? 1 : 0); }
  bytes(b: Uint8Array) { this.parts.push(Buffer.from(b)); return this; }
  key(k: PublicKey) { return this.bytes(k.toBytes()); }
  u32s(a: number[]) { a.forEach((x) => this.u32(x)); return this; }
  vecU32(a: number[]) { this.u32(a.length); return this.u32s(a); }
  done() { return Buffer.concat(this.parts); }
}
const data = (name: keyof typeof DISC, w?: W) => Buffer.concat([Buffer.from(DISC[name]), w ? w.done() : Buffer.alloc(0)]);
const acc = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const ix = (keys: ReturnType<typeof acc>[], d: Buffer) => new TransactionInstruction({ programId: PROGRAM, keys, data: d });

// ───────────── instructions
export function initConfigIx(admin: PublicKey, operator: PublicKey, treasury: PublicKey, feeBps = 0) {
  return ix([acc(configPda(), true), acc(admin, true, true), acc(SystemProgram.programId)], data("init_config", new W().key(operator).key(treasury).u16(feeBps)));
}

export function setConfigIx(admin: PublicKey, operator: PublicKey, treasury: PublicKey, feeBps: number, paused: boolean) {
  return ix([acc(configPda(), true), acc(admin, false, true)], data("set_config", new W().key(operator).key(treasury).u16(feeBps).bool(paused)));
}

export interface NewMatchArgs {
  id: bigint;
  mode: "cpu" | "pvp";
  persona: number;
  animalA: number;
  teamA?: number[];
  sigmaA?: number[];
  commitA?: Uint8Array;
  nameA: string;
  nameB: string;
  stake?: bigint;
  playerA?: PublicKey;
}

export function createMatchIx(operator: PublicKey, a: NewMatchArgs) {
  const w = new W()
    .u64(a.id)
    .u8(a.mode === "pvp" ? 1 : 0)
    .u8(a.persona)
    .u8(a.animalA)
    .u32s(a.teamA ?? [0, 0, 0, 0, 0])
    .u32s(a.sigmaA ?? [0, 0, 0, 0, 0])
    .bytes(a.commitA ?? new Uint8Array(32))
    .bytes(encodeName(a.nameA))
    .bytes(encodeName(a.nameB))
    .u64(a.stake ?? 0n)
    .key(a.playerA ?? PublicKey.default);
  return ix([acc(operator, true, true), acc(configPda(), true), acc(matchPda(a.id), true), acc(SystemProgram.programId)], data("create_match", w));
}

export function joinMatchIx(operator: PublicKey, m: PublicKey, teamB: number[], sigmaB: number[], nameB: string, animalB: number, playerB = PublicKey.default) {
  return ix([acc(operator, false, true), acc(m, true)], data("join_match", new W().u32s(teamB).u32s(sigmaB).bytes(encodeName(nameB)).u8(animalB).key(playerB)));
}

export function revealAIx(operator: PublicKey, m: PublicKey, teamA: number[], sigmaA: number[], salt: Uint8Array) {
  return ix([acc(operator, false, true), acc(m, true)], data("reveal_a", new W().u32s(teamA).u32s(sigmaA).bytes(salt)));
}

export function depositIx(operator: PublicKey, depositor: PublicKey, m: PublicKey, side: "A" | "B") {
  return ix(
    [acc(operator, true, true), acc(depositor, true, true), acc(m, true), acc(vaultPda(m), true), acc(SystemProgram.programId)],
    data("deposit", new W().u8(side === "A" ? 0 : 1)),
  );
}

export function delegateMatchIx(operator: PublicKey, id: bigint, validator: PublicKey) {
  const m = matchPda(id);
  const d = delegationPdas(m);
  return ix(
    [
      acc(operator, true, true),
      acc(d.buffer, true),
      acc(d.record, true),
      acc(d.metadata, true),
      acc(m, true),
      acc(PROGRAM),
      acc(DELEGATION_PROGRAM),
      acc(SystemProgram.programId),
      acc(validator),
    ],
    data("delegate_match", new W().u64(id)),
  );
}

export function requestCpuTeamIx(operator: PublicKey, m: PublicKey, pool: number[], seed: Uint8Array) {
  return ix(
    [
      acc(operator, true, true),
      acc(m, true),
      acc(VRF_ROLLUP_QUEUE, true),
      acc(identityPda()),
      acc(VRF_PROGRAM),
      acc(SYSVAR_SLOT_HASHES_PUBKEY),
      acc(SystemProgram.programId),
    ],
    data("request_cpu_team", new W().vecU32(pool).bytes(seed)),
  );
}

export function kickoffIx(operator: PublicKey, m: PublicKey, feedIds: number[], intervalSlots: number, iterations: number, countdown: number) {
  return ix(
    [
      acc(operator, false, true),
      acc(m, true),
      acc(crankPda(m), true),
      acc(EPHEMERAL_VAULT, true),
      acc(MAGIC_PROGRAM),
      acc(HYDRA_EPHEMERAL),
      ...feedIds.map((f) => acc(feedPda(f))),
    ],
    data("kickoff", new W().u64(intervalSlots).u64(iterations).u8(countdown)),
  );
}

export function operatorTickIx(operator: PublicKey, m: PublicKey, feedIds: number[]) {
  return ix([acc(operator, false, true), acc(m, true), ...feedIds.map((f) => acc(feedPda(f)))], data("operator_tick"));
}

export function callOffIx(operator: PublicKey, m: PublicKey) {
  return ix([acc(operator, false, true), acc(m, true)], data("call_off"));
}

export function callOffOpenIx(operator: PublicKey, m: PublicKey) {
  return ix([acc(operator, false, true), acc(m, true)], data("call_off_open"));
}

/** `kickedOff`: whether the match ever started its crank. If not, there's no crank account on the
 *  rollup to list (it would be an unwritable account), so the match fills the slot; the program
 *  only looks at it when a crank exists. */
export function settleIx(payer: PublicKey, m: PublicKey, kickedOff = true) {
  return ix(
    [acc(payer, true, true), acc(m, true), acc(kickedOff ? crankPda(m) : m, true), acc(EPHEMERAL_VAULT, true), acc(HYDRA_EPHEMERAL), acc(MAGIC_PROGRAM), acc(MAGIC_CONTEXT, true)],
    data("settle"),
  );
}

/** `stakes`: pass each player who staked (null for one who never did, e.g. a rival who never joined). */
export function finalizeIx(payer: PublicKey, m: PublicKey, operator: PublicKey, stakes?: { playerA: PublicKey | null; playerB: PublicKey | null; treasury: PublicKey | null }) {
  const none = acc(PROGRAM); // Anchor's placeholder for a missing optional account
  return ix(
    [
      acc(payer, true, true),
      acc(m, true),
      acc(operator, true),
      acc(configPda()),
      stakes ? acc(vaultPda(m), true) : none,
      stakes?.playerA ? acc(stakes.playerA, true) : none,
      stakes?.playerB ? acc(stakes.playerB, true) : none,
      stakes?.treasury ? acc(stakes.treasury, true) : none,
    ],
    data("finalize"),
  );
}

export function refundExpiredIx(m: PublicKey, playerA: PublicKey | null, playerB: PublicKey | null) {
  const none = acc(PROGRAM);
  return ix([acc(vaultPda(m), true), playerA ? acc(playerA, true) : none, playerB ? acc(playerB, true) : none], data("refund_expired"));
}

// ───────────── sending
export const cu = (units: number) => ComputeBudgetProgram.setComputeUnitLimit({ units });
export const cuPrice = (microLamports: number) => ComputeBudgetProgram.setComputeUnitPrice({ microLamports });

/** Sign, send and wait for a transaction. Works the same on Solana and on a rollup (rollups are
 *  free). The signed transaction is re-broadcast every couple of seconds until it lands or its
 *  blockhash expires; devnet drops transactions now and then. */
export async function send(conn: Connection, ixs: TransactionInstruction[], signers: Keypair[], o: { commitment?: Commitment; skipPreflight?: boolean; timeoutMs?: number } = {}) {
  const commitment = o.commitment ?? "confirmed";
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash(commitment);
  const tx = new Transaction({ feePayer: signers[0].publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(...signers);
  const raw = tx.serialize();
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: o.skipPreflight ?? false, preflightCommitment: commitment });
  let stop = false;
  const rebroadcast = (async () => {
    while (!stop) {
      await new Promise((r) => setTimeout(r, 2000));
      if (stop) break;
      await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    }
  })();
  try {
    await waitForSignature(conn, sig, o.timeoutMs ?? 75_000, commitment, lastValidBlockHeight);
  } finally {
    stop = true;
    void rebroadcast;
  }
  return sig;
}

export async function waitForSignature(conn: Connection, sig: string, timeoutMs = 60_000, commitment: Commitment = "confirmed", lastValidBlockHeight?: number) {
  const end = Date.now() + timeoutMs;
  let delay = 120;
  let checks = 0;
  while (Date.now() < end) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) {
      const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
      const logs = tx?.meta?.logMessages?.slice(-12).join("\n") ?? "";
      throw new Error(`transaction ${sig} failed: ${JSON.stringify(st.err)}\n${logs}`);
    }
    if (st && (st.confirmationStatus === "finalized" || st.confirmationStatus === commitment || (commitment === "processed" && st.confirmationStatus))) return;
    if (lastValidBlockHeight !== undefined && ++checks % 8 === 0) {
      const h = await conn.getBlockHeight(commitment).catch(() => 0);
      if (h > lastValidBlockHeight) throw new Error(`transaction ${sig} expired before landing`);
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 1000);
  }
  throw new Error(`transaction ${sig} not confirmed within ${timeoutMs} ms`);
}

/** Pull the program's error message out of a failed send, if any. */
export function chainError(e: unknown): string {
  const s = String((e as { message?: string })?.message ?? e);
  const m = /Error Message: ([^.\n]+)/.exec(s) ?? /custom program error: (0x[0-9a-f]+)/.exec(s);
  return m ? m[1] : s.split("\n")[0].slice(0, 200);
}

// ───────────── recovery
import { decodeMatch, type ChainMatch } from "@tug/shared";

export interface Located {
  where: "closed" | "solana" | "rollup";
  rollup?: RollupId;
  m?: ChainMatch;
}

/** Find a match: closed, on Solana, or delegated (and on which rollup). */
export async function locate(base: Connection, rollups: Partial<Record<RollupId, Connection>>, m: PublicKey): Promise<Located> {
  const info = await base.getAccountInfo(m, "confirmed");
  if (!info) return { where: "closed" };
  if (info.owner.equals(PROGRAM)) return { where: "solana", m: decodeMatch(info.data) };
  for (const [id, conn] of Object.entries(rollups) as [RollupId, Connection][]) {
    const a = await conn.getAccountInfo(m, "confirmed").catch(() => null);
    if (a && a.owner.equals(PROGRAM) && a.data.length >= 1480) return { where: "rollup", rollup: id, m: decodeMatch(a.data) };
  }
  return { where: "rollup" };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Drive a match to closed: call off whatever hasn't started, settle what's over, finalize on Solana
 * (refunding or paying stakes). Live matches are left to finish. Returns what it did.
 */
export async function sweep(base: Connection, rollups: Partial<Record<RollupId, Connection>>, operator: Keypair, m: PublicKey, log: (s: string) => void = () => {}): Promise<string> {
  let at = await locate(base, rollups, m);
  if (at.where === "rollup") {
    if (!at.m || !at.rollup) return "delegated, but no rollup has it";
    const er = rollups[at.rollup]!;
    const order = ["created", "joined", "drafting", "ready", "countdown", "live", "done", "void"];
    if (order.indexOf(at.m.phase) < order.indexOf("live")) {
      log(`calling off (${at.m.phase}) on ${at.rollup}`);
      await send(er, [callOffIx(operator.publicKey, m)], [operator]);
    } else if (at.m.phase === "live") {
      return "live: leaving it to finish";
    }
    log(`settling on ${at.rollup}`);
    await send(er, [settleIx(operator.publicKey, m, at.m.crank.some((b) => b !== 0))], [operator]);
    const end = Date.now() + 90_000;
    while (Date.now() < end) {
      await sleep(600);
      at = await locate(base, {}, m);
      if (at.where === "solana") break;
    }
    if (at.where !== "solana") return "settled, still waiting for Solana";
  }
  if (at.where === "solana" && at.m) {
    if (at.m.phase !== "done" && at.m.phase !== "void") {
      log(`calling off on Solana (${at.m.phase})`);
      await send(base, [callOffOpenIx(operator.publicKey, m)], [operator]);
    }
    const who = (k: Uint8Array, staked: boolean) => (staked && k.some((b) => b !== 0) ? new PublicKey(k) : null);
    const stakes = at.m.stake > 0n ? { playerA: who(at.m.playerA, at.m.aIn), playerB: who(at.m.playerB, at.m.bIn), treasury: null } : undefined;
    log("finalizing");
    const sig = await send(base, [finalizeIx(operator.publicKey, m, new PublicKey(at.m.operator), stakes)], [operator]);
    return `finalized ${sig}`;
  }
  return at.where;
}
