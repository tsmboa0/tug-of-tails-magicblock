// End-to-end: one free CPU match, fully on devnet + a MagicBlock Ephemeral Rollup.
//   create + delegate (Solana) → VRF draft (rollup) → kickoff + Hydra crank (rollup)
//   → ticks from the pricing oracle until KO / full time → settle: commit + undelegate
//   → finalize (Solana).
// Every step is checked: the VRF draft and every pull are recomputed in TypeScript.
// Usage: pnpm exec tsx scripts/e2e-arena.ts [--rollup us|eu|as] [--feeds path/to/pyth_lazer_list.json]
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { decodeMatch, draftFromRandomness, packPoolEntry, zMicro, UNIT, type ChainMatch } from "@tug/shared";
import {
  PROGRAM,
  ROLLUPS,
  configPda,
  matchPda,
  crankPda,
  feedPda,
  initConfigIx,
  createMatchIx,
  delegateMatchIx,
  requestCpuTeamIx,
  kickoffIx,
  settleIx,
  finalizeIx,
  send,
  cu,
  cuPrice,
  type RollupId,
} from "../src/arena.ts";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const rollupId = arg("rollup", "us") as RollupId;
const rollup = ROLLUPS[rollupId];
const feedsFile = arg("feeds", "/private/tmp/claude-501/s/758315978311/scratchpad/mb/pyth_lazer_list.json");
const BASE_RPC = process.env.BASE_RPC ?? "https://rpc.magicblock.app/devnet";
const key = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p.replace(/^~/, process.env.HOME!), "utf8"))));
const admin = key(process.env.ADMIN_KEY ?? "~/.tug-mb-keys/deployer.json");
const operator = key(process.env.OPERATOR_KEY ?? "~/.tug-mb-keys/operator.json");

const base = new Connection(BASE_RPC, "confirmed");
const er = new Connection(rollup.rpc, { commitment: "confirmed", wsEndpoint: rollup.ws });
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(2)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string) => {
  console.error("FAIL:", msg);
  process.exit(1);
};
async function until<T>(what: string, f: () => Promise<T | null | undefined>, timeoutMs: number, every = 150): Promise<T> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await f().catch(() => null);
    if (v) return v;
    await sleep(every);
  }
  return fail(`timed out waiting for ${what}`);
}
const readMatch = async (conn: Connection, m: PublicKey) => {
  const a = await conn.getAccountInfo(m, "confirmed");
  return a && a.owner.equals(PROGRAM) && a.data.length >= 1480 ? decodeMatch(a.data) : null;
};
const fmt = (n: number) => (n / UNIT).toFixed(3);

// ── 0. pick coins: team A and a CPU shortlist of live feeds
const list: { pyth_lazer_id: number; name: string; exponent: number }[] = JSON.parse(fs.readFileSync(feedsFile, "utf8"));
const STABLE = /^(USDC|USDT|DAI|USDE|FDUSD|PYUSD|USDS|TUSD|USD1|RLUSD|USDG|EURC|PAXG|XAUT)USD$/;
const ids = list.filter((f) => !STABLE.test(f.name)).map((f) => f.pyth_lazer_id);
const infos = await er.getMultipleAccountsInfo(ids.slice(0, 100).map(feedPda));
const nowS = Math.floor(Date.now() / 1000);
const live = ids.slice(0, 100).filter((id, i) => {
  const d = infos[i]?.data;
  return d && d.readBigInt64LE(73) > 0n && nowS - Number(d.readBigInt64LE(93)) < 30;
});
const name = (id: number) => list.find((f) => f.pyth_lazer_id === id)?.name.replace(/USD$/, "") ?? String(id);
const teamA = [6, 1, 2, 9, 10].filter((id) => live.includes(id));
if (teamA.length !== 5) fail(`team A feeds not all live: ${teamA}`);
const sigmaA = [1200, 700, 900, 2500, 3000];
const pool = live.filter((id) => !teamA.includes(id)).slice(0, 24).map((id) => packPoolEntry(id, 1500 + (id % 7) * 300));
log(`rollup ${rollupId} · ${live.length} live feeds · team A ${teamA.map(name).join(" ")} · shortlist ${pool.length}`);

// ── 1. config (first run only)
if (!(await base.getAccountInfo(configPda()))) {
  const sig = await send(base, [initConfigIx(admin.publicKey, operator.publicKey, operator.publicKey, 0)], [admin]);
  log("config initialized", sig);
}

// ── 2. create + delegate in one Solana transaction
const id = randomBytes(8).readBigUInt64LE();
const m = matchPda(id);
const createSig = await send(
  base,
  [
    cuPrice(20_000),
    createMatchIx(operator.publicKey, { id, mode: "cpu", persona: 4, animalA: 0, teamA, sigmaA, nameA: "Team E2E", nameB: "Rando Rex" }),
    delegateMatchIx(operator.publicKey, id, rollup.validator),
  ],
  [operator],
);
log(`created + delegated match ${m.toBase58()} · ${createSig}`);

// ── 3. the match shows up on the rollup
const onEr = await until("match on the rollup", () => readMatch(er, m), 30_000);
log(`on the rollup · phase ${onEr.phase}`);

// ── 4. VRF draft for the CPU
const seed = randomBytes(32);
const vrfSig = await send(er, [requestCpuTeamIx(operator.publicKey, m, pool, seed)], [operator]);
log("VRF requested", vrfSig);
const drafted = await until("VRF callback", async () => {
  const x = await readMatch(er, m);
  return x && x.phase === "ready" ? x : null;
}, 30_000, 100);
const teamB = drafted.feedIds.slice(5);
const expect = draftFromRandomness(pool, drafted.randomness).map((e) => e >>> 16);
if (expect.join() !== teamB.join()) fail(`VRF draft mismatch: chain ${teamB} vs ts ${expect}`);
log(`VRF drafted ${teamB.map(name).join(" ")} · animal ${drafted.animalB} · TS re-derivation matches ✓`);

// ── 5. kickoff: crank every N rollup slots
const feeds = drafted.feedIds;
const interval = Number(arg("interval", "20"));
const kickSig = await send(er, [cu(600_000), kickoffIx(operator.publicKey, m, feeds, interval, 4000, 3)], [operator]);
log(`kickoff · crank ${crankPda(m).toBase58()} · every ${interval} slots · ${kickSig}`);

// ── 6. watch the referee work (websocket), verify every pull
let updates = 0;
let last: ChainMatch | null = null;
let lastPrint = 0;
let mismatches = 0;
const sub = er.onAccountChange(
  m,
  (a) => {
    const x = decodeMatch(a.data);
    updates++;
    if (x.phase === "live" || x.phase === "done") {
      for (let i = 0; i < 10; i++) {
        if (x.price[i] > 0n && zMicro(x.price[i], x.base[i], x.sigma[i]) !== x.z[i]) mismatches++;
      }
    }
    if (Date.now() - lastPrint > 2000 || x.phase !== last?.phase) {
      lastPrint = Date.now();
      const el = x.phase === "live" || x.phase === "done" ? Math.max(0, (x.phase === "done" ? x.endAt : Math.floor(Date.now() / 1000)) - x.startAt) : 0;
      log(`${x.phase.padEnd(9)} tick ${String(x.ticks).padStart(4)} · D ${fmt(x.d).padStart(7)} · pulls ${fmt(x.pullA)} / ${fmt(x.pullB)} · ${el}s`);
    }
    last = x;
  },
  { commitment: "confirmed" },
);
const done = await until("full time / KO", async () => {
  const x = last ?? (await readMatch(er, m));
  return x && (x.phase === "done" || x.phase === "void") ? x : null;
}, 120_000, 250);
await er.removeAccountChangeListener(sub);
const secs = done.endAt - done.startAt;
const slots = done.endSlot - done.startSlot;
log(
  `RESULT ${done.phase} · ${done.reason} · winner ${done.winner} · D ${fmt(done.d)} · MVP slot ${done.mvp} (${done.mvp !== null ? name(done.feedIds[done.mvp]) : "-"}) · ${secs}s · ${done.ticks} ticks · ${updates} websocket updates · ${(done.ticks / Math.max(1, secs + 3)).toFixed(1)} ticks/s · ${slots} slots`,
);
if (mismatches) fail(`${mismatches} pulls disagree with the TS formula`);
log("every pull matches the TS formula ✓");
if (done.phase !== "done") fail(`match ended as ${done.phase}/${done.reason}`);

// ── 7. settle on the rollup: stop the crank, commit + undelegate
const settleSig = await send(er, [settleIx(operator.publicKey, m)], [operator]);
log("settle (commit + undelegate) sent", settleSig);

// ── 8. back on Solana
const tSettle = Date.now();
const back = await until("result committed to Solana", () => readMatch(base, m), 90_000, 400);
const finalEr = (await readMatch(er, m).catch(() => null)) ?? done;
const same = (a: ChainMatch, b: ChainMatch) =>
  a.phase === b.phase && a.reason === b.reason && a.winner === b.winner && a.mvp === b.mvp && a.d === b.d && a.ticks === b.ticks &&
  a.endAt === b.endAt && a.z.join() === b.z.join() && a.price.join() === b.price.join() && a.base.join() === b.base.join();
if (!same(back, done)) {
  console.error({ solana: { phase: back.phase, d: back.d, ticks: back.ticks, endAt: back.endAt }, rollupAtDone: { phase: done.phase, d: done.d, ticks: done.ticks, endAt: done.endAt }, rollupNow: { ticks: finalEr.ticks } });
  fail("Solana copy differs from the rollup's final state");
}
log(`back on Solana after ${((Date.now() - tSettle) / 1000).toFixed(1)}s · phase ${back.phase} · D ${fmt(back.d)} · identical to the rollup's final state ✓`);

// ── 9. finalize: event + close (rent back to the operator)
const before = await base.getBalance(operator.publicKey);
const finSig = await send(base, [finalizeIx(operator.publicKey, m, operator.publicKey)], [operator]);
const after = await base.getBalance(operator.publicKey);
const closed = !(await base.getAccountInfo(m));
log(`finalized ${finSig} · account closed ${closed ? "✓" : "✗"} · operator balance ${(before / 1e9).toFixed(5)} → ${(after / 1e9).toFixed(5)} SOL`);
if (!closed) fail("match account still open");
log("ALL GOOD");
console.log(
  JSON.stringify({ match: m.toBase58(), create: createSig, vrf: vrfSig, kickoff: kickSig, settle: settleSig, finalize: finSig, rollup: rollupId }, null, 1),
);
process.exit(0);
