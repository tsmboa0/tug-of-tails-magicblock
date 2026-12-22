// The on-chain match account (program `tug-arena`), decoded without any Solana library so the
// server and the browser read it the same way. Layout: chain/programs/tug-arena/src/lib.rs `Match`.

export const ARENA_PROGRAM_ID = "B1rzno1EYpnfXQr3Hv1s7x5rjodVYmkB4RFZhKm9E8rg";
export const ORACLE_PROGRAM_ID = "PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd";

/** Fixed-point unit for pulls and D (1.0 = 1_000_000). */
export const UNIT = 1_000_000;
export const MATCH_ACCOUNT_SIZE = 1480;

export const CHAIN_PHASE = {
  created: 0,
  joined: 1,
  drafting: 2,
  ready: 3,
  countdown: 4,
  live: 5,
  done: 6,
  void: 7,
} as const;
export type ChainPhase = keyof typeof CHAIN_PHASE;
const PHASE_NAMES = Object.keys(CHAIN_PHASE) as ChainPhase[];

export const CHAIN_REASON = ["none", "time", "ko", "no-prices", "called-off"] as const;
export type ChainReason = (typeof CHAIN_REASON)[number];

export interface ChainMatch {
  id: bigint;
  stake: bigint;
  createdAt: number;
  kickoffAt: number;
  startAt: number;
  endAt: number;
  startSlot: number;
  endSlot: number;
  lastTickSlot: number;
  base: bigint[];
  price: bigint[];
  feedIds: number[];
  /** Usual one-minute move, millionths. */
  sigma: number[];
  /** Pulls, millionths. */
  z: number[];
  pullA: number;
  pullB: number;
  d: number;
  ticks: number;
  pool: number[];
  operator: Uint8Array;
  crank: Uint8Array;
  playerA: Uint8Array;
  playerB: Uint8Array;
  feeds: Uint8Array[];
  commitA: Uint8Array;
  randomness: Uint8Array;
  nameA: string;
  nameB: string;
  mode: "cpu" | "pvp";
  phase: ChainPhase;
  persona: number;
  reason: ChainReason;
  winner: "A" | "B" | "draw" | null;
  /** Slot index 0–9 of the MVP, or null. */
  mvp: number | null;
  poolLen: number;
  animalA: number;
  animalB: number;
  version: number;
  aIn: boolean;
  bIn: boolean;
}

const text = new TextDecoder();
const cstr = (b: Uint8Array) => {
  const end = b.indexOf(0);
  return text.decode(end < 0 ? b : b.subarray(0, end));
};

/** Decode a match account's data (including its 8-byte discriminator). */
export function decodeMatch(data: Uint8Array): ChainMatch {
  if (data.length < MATCH_ACCOUNT_SIZE) throw new Error(`match account too small (${data.length})`);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u64 = (o: number) => v.getBigUint64(o, true);
  const i64 = (o: number) => v.getBigInt64(o, true);
  const n64 = (o: number) => Number(v.getBigInt64(o, true));
  const bytes = (o: number, n: number) => data.slice(o, o + n);
  const arr = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
  const poolLen = data[1471];
  const winner = data[1468];
  const mvp = data[1469];
  return {
    id: u64(8),
    stake: u64(16),
    createdAt: n64(24),
    kickoffAt: n64(32),
    startAt: n64(40),
    endAt: n64(48),
    startSlot: Number(u64(56)),
    endSlot: Number(u64(64)),
    lastTickSlot: Number(u64(72)),
    base: arr(10, (i) => i64(80 + i * 8)),
    price: arr(10, (i) => i64(160 + i * 8)),
    feedIds: arr(10, (i) => v.getUint32(240 + i * 4, true)),
    sigma: arr(10, (i) => v.getUint32(280 + i * 4, true)),
    z: arr(10, (i) => v.getInt32(320 + i * 4, true)),
    pullA: v.getInt32(360, true),
    pullB: v.getInt32(364, true),
    d: v.getInt32(368, true),
    ticks: v.getUint32(372, true),
    pool: arr(poolLen, (i) => v.getUint32(376 + i * 4, true)),
    operator: bytes(888, 32),
    crank: bytes(920, 32),
    playerA: bytes(952, 32),
    playerB: bytes(984, 32),
    feeds: arr(10, (i) => bytes(1016 + i * 32, 32)),
    commitA: bytes(1336, 32),
    randomness: bytes(1368, 32),
    nameA: cstr(bytes(1400, 32)),
    nameB: cstr(bytes(1432, 32)),
    mode: data[1464] === 1 ? "pvp" : "cpu",
    phase: PHASE_NAMES[data[1465]] ?? "void",
    persona: data[1466],
    reason: CHAIN_REASON[data[1467]] ?? "none",
    winner: winner === 0 ? "A" : winner === 1 ? "B" : winner === 2 ? "draw" : null,
    mvp: mvp < 10 ? mvp : null,
    poolLen,
    animalA: data[1472],
    animalB: data[1473],
    version: data[1474],
    aIn: data[1475] === 1,
    bIn: data[1476] === 1,
  };
}

/** UTF-8 name into the account's 32 bytes, cut at a character boundary. */
export function encodeName(name: string): Uint8Array {
  const out = new Uint8Array(32);
  let n = 0;
  const enc = new TextEncoder();
  for (const ch of name) {
    const b = enc.encode(ch);
    if (n + b.length > 32) break;
    out.set(b, n);
    n += b.length;
  }
  return out;
}

/** Same as the program: (price/base − 1) / sigma, in millionths, clamped to ±2.5. */
export function zMicro(price: bigint, base: bigint, sigmaMicro: number): number {
  if (price <= 0n || base <= 0n || sigmaMicro <= 0) return 0;
  const num = (price - base) * 1_000_000_000_000n;
  const den = base * BigInt(sigmaMicro);
  const z = num / den; // BigInt division truncates toward zero, like Rust's i128
  const c = 2_500_000n;
  return Number(z > c ? c : z < -c ? -c : z);
}

/** The program's VRF draft, so anyone can check the CPU's picks from the stored randomness. */
export function draftFromRandomness(pool: number[], randomness: Uint8Array): number[] {
  const p = pool.slice();
  const v = new DataView(randomness.buffer, randomness.byteOffset, randomness.byteLength);
  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    const r = v.getUint32(i * 4, true);
    const j = i + (r % (p.length - i));
    [p[i], p[j]] = [p[j], p[i]];
    out.push(p[i]);
  }
  return out;
}

export const packPoolEntry = (feedId: number, sigmaMicro: number) => ((feedId << 16) | sigmaMicro) >>> 0;
