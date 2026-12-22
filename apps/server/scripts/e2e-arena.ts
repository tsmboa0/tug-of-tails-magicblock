// End-to-end on devnet + a MagicBlock Ephemeral Rollup. One match per run, every step checked.
//   CPU:  create + delegate (Solana) → VRF draft (rollup) → kickoff + Hydra crank → ticks from the
//         pricing oracle until KO / full time → settle: commit + undelegate → finalize (Solana)
//   PvP:  create with sealed picks → a wrong reveal is refused → join + reveal + delegate → …same
// Flags: --rollup us|eu|as   --ko (hair-trigger sigmas, to see a knockout)   --stake 0.02 (a throwaway
//        player stakes against the house)   --pvp   --optick (operator fallback ticks alongside the crank)
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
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
  depositIx,
  joinMatchIx,
  revealAIx,
  delegateMatchIx,
  requestCpuTeamIx,
  kickoffIx,
  operatorTickIx,
  settleIx,
  finalizeIx,
  send,
  cu,
  cuPrice,
  chainError,
  type RollupId,
} from "../src/arena.ts";

const has = (k: string) => process.argv.includes(`--${k}`);
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const rollupId = arg("rollup", "us") as RollupId;
const rollup = ROLLUPS[rollupId];
const KO = has("ko");
const PVP = has("pvp");
const OPTICK = has("optick");
const stakeSol = Number(arg("stake", "0"));
const stake = BigInt(Math.round(stakeSol * LAMPORTS_PER_SOL));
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
const fail = (msg: string): never => {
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
const sol = (l: number) => (l / LAMPORTS_PER_SOL).toFixed(5);

// ── 0. coins: live feeds only, no stablecoins
const list: { pyth_lazer_id: number; name: string }[] = JSON.parse(fs.readFileSync(feedsFile, "utf8"));
const STABLE = /^(USDC|USDT|DAI|USDE|FDUSD|PYUSD|USDS|TUSD|USD1|RLUSD|USDG|EURC|PAXG|XAUT)USD$/;
const candidates = list.filter((f) => !STABLE.test(f.name)).map((f) => f.pyth_lazer_id);
const infos = [];
for (let i = 0; i < candidates.length; i += 100) infos.push(...(await er.getMultipleAccountsInfo(candidates.slice(i, i + 100).map(feedPda))));
const nowS = Math.floor(Date.now() / 1000);
const live = candidates.filter((id, i) => {
  const d = infos[i]?.data;
  return d && d.readBigInt64LE(73) > 0n && nowS - Number(d.readBigInt64LE(93)) < 30;
});
const name = (id: number) => list.find((f) => f.pyth_lazer_id === id)?.name.replace(/USD$/, "") ?? String(id);
const wantA = KO ? [10, 9, 4, 130, 182] : [6, 1, 2, 9, 10]; // memecoins for KO runs
const teamA = wantA.filter((id) => live.includes(id));
if (teamA.length !== 5) fail(`team A feeds not all live: ${wantA.filter((id) => !live.includes(id))}`);
const sigmaA = KO ? [700, 700, 700, 700, 700] : [1200, 700, 900, 2500, 3000];
const others = live.filter((id) => !teamA.includes(id));
const pool = others.slice(0, 24).map((id) => packPoolEntry(id, KO ? 8000 : 1500 + (id % 7) * 300));
log(`rollup ${rollupId} · ${live.length} live feeds · ${PVP ? "PvP" : "CPU"}${KO ? " · KO sigmas" : ""}${stake ? ` · stake ${stakeSol} SOL` : ""} · team A ${teamA.map(name).join(" ")}`);

// ── 1. config (first run only)
if (!(await base.getAccountInfo(configPda()))) {
  log("config initialized", await send(base, [initConfigIx(admin.publicKey, operator.publicKey, operator.publicKey, 0)], [admin]));
}

// ── 2. players
const player = Keypair.generate(); // throwaway wallet for staked runs
const rival = Keypair.generate(); // PvP rival's wallet (staked PvP)
// keep the throwaway keys until the run hands their SOL back, so a crash never strands it
const keyDir = process.env.E2E_KEYS ?? "/private/tmp/claude-501/s/758315978311/scratchpad/e2e-keys";
fs.mkdirSync(keyDir, { recursive: true });
for (const k of [player, rival]) fs.writeFileSync(`${keyDir}/${k.publicKey.toBase58()}.json`, JSON.stringify(Array.from(k.secretKey)));
if (stake) {
  const fund = Number(stake) + 0.01 * LAMPORTS_PER_SOL;
  await send(base, [SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: player.publicKey, lamports: fund }), ...(PVP ? [SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: rival.publicKey, lamports: fund })] : [])], [operator]);
  log(`funded throwaway player ${player.publicKey.toBase58().slice(0, 8)}${PVP ? ` and rival ${rival.publicKey.toBase58().slice(0, 8)}` : ""}`);
}

// ── 3. create (+ stakes) + delegate
const id = randomBytes(8).readBigUInt64LE();
const m = matchPda(id);
const sigs: Record<string, string> = {};
if (!PVP) {
  sigs.create = await send(
    base,
    [
      cuPrice(20_000),
      createMatchIx(operator.publicKey, { id, mode: "cpu", persona: 4, animalA: 0, teamA, sigmaA, nameA: "Team E2E", nameB: "Rando Rex", stake, playerA: stake ? player.publicKey : undefined }),
      ...(stake ? [depositIx(operator.publicKey, player.publicKey, m, "A"), depositIx(operator.publicKey, operator.publicKey, m, "B")] : []),
      delegateMatchIx(operator.publicKey, id, rollup.validator),
    ],
    stake ? [operator, player] : [operator],
  );
  log(`created${stake ? " + both stakes in" : ""} + delegated ${m.toBase58()} · ${sigs.create}`);
} else {
  const salt = randomBytes(32);
  const team = Buffer.alloc(20);
  teamA.forEach((f, i) => team.writeUInt32LE(f, i * 4));
  const idLe = Buffer.alloc(8);
  idLe.writeBigUInt64LE(id);
  const commit = createHash("sha256").update(Buffer.concat([Buffer.from("tug-commit"), idLe, team, salt])).digest();
  sigs.create = await send(
    base,
    [
      cuPrice(20_000),
      createMatchIx(operator.publicKey, { id, mode: "pvp", persona: 255, animalA: 2, commitA: commit, nameA: "Team Sealed", nameB: "", stake, playerA: stake ? player.publicKey : undefined }),
      ...(stake ? [depositIx(operator.publicKey, player.publicKey, m, "A")] : []),
    ],
    stake ? [operator, player] : [operator],
  );
  const open = await readMatch(base, m);
  if (!open || open.phase !== "created" || open.feedIds.slice(0, 5).some((f) => f !== 0)) fail("challenge should be open with A's picks hidden");
  log(`challenge ${m.toBase58()} open, A's picks sealed (feed ids all zero on-chain) · ${sigs.create}`);
  const teamB = others.slice(30, 35);
  const sigmaB = [1500, 1600, 1700, 1800, 1900];
  sigs.join = await send(base, [cuPrice(20_000), joinMatchIx(operator.publicKey, m, teamB, sigmaB, "Team Rival", 3, stake ? rival.publicKey : PublicKey.default), ...(stake ? [depositIx(operator.publicKey, rival.publicKey, m, "B")] : [])], stake ? [operator, rival] : [operator]);
  log(`rival joined with ${teamB.map(name).join(" ")} · ${sigs.join}`);
  // a reveal that doesn't match the commitment must be refused
  const lie = [...teamA.slice(0, 4), others[40]];
  const refused = await send(base, [revealAIx(operator.publicKey, m, lie, sigmaA, salt)], [operator]).then(() => null, (e) => chainError(e));
  if (!refused) fail("a fake reveal went through");
  log(`fake reveal refused: "${refused}" ✓`);
  sigs.reveal = await send(base, [cuPrice(20_000), revealAIx(operator.publicKey, m, teamA, sigmaA, salt), delegateMatchIx(operator.publicKey, id, rollup.validator)], [operator]);
  log(`A revealed (hash matches) + delegated · ${sigs.reveal}`);
}

// ── 4. on the rollup
const onEr = await until("match on the rollup", () => readMatch(er, m), 30_000);
log(`on the rollup · phase ${onEr.phase}`);

// ── 5. CPU: VRF draft
let ready = onEr;
if (!PVP) {
  sigs.vrf = await send(er, [requestCpuTeamIx(operator.publicKey, m, pool, randomBytes(32))], [operator]);
  const tv = Date.now();
  ready = await until("VRF callback", async () => {
    const x = await readMatch(er, m);
    return x && x.phase === "ready" ? x : null;
  }, 30_000, 80);
  const teamB = ready.feedIds.slice(5);
  const expect = draftFromRandomness(pool, ready.randomness).map((e) => e >>> 16);
  if (expect.join() !== teamB.join()) fail(`VRF draft mismatch: chain ${teamB} vs ts ${expect}`);
  log(`VRF drafted ${teamB.map(name).join(" ")} in ${Date.now() - tv} ms · animal ${ready.animalB} · TS re-derivation matches ✓`);
} else if (onEr.phase !== "ready") fail(`PvP match should be ready, is ${onEr.phase}`);

// ── 6. kickoff: the crank referees every N rollup slots
const feeds = ready.feedIds;
const interval = Number(arg("interval", "20"));
sigs.kickoff = await send(er, [cu(600_000), kickoffIx(operator.publicKey, m, feeds, interval, 4000, 3)], [operator]);
log(`kickoff · crank ${crankPda(m).toBase58()} · every ${interval} slots · ${sigs.kickoff}`);

// ── 7. watch the referee (websocket); verify every pull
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
      for (let i = 0; i < 10; i++) if (x.price[i] > 0n && zMicro(x.price[i], x.base[i], x.sigma[i]) !== x.z[i]) mismatches++;
    }
    if (Date.now() - lastPrint > 5000 || x.phase !== last?.phase) {
      lastPrint = Date.now();
      const el = x.phase === "live" || x.phase === "done" ? Math.max(0, (x.phase === "done" ? x.endAt : Math.floor(Date.now() / 1000)) - x.startAt) : 0;
      log(`${x.phase.padEnd(9)} tick ${String(x.ticks).padStart(4)} · D ${fmt(x.d).padStart(7)} · pulls ${fmt(x.pullA)} / ${fmt(x.pullB)} · ${el}s`);
    }
    last = x;
  },
  { commitment: "confirmed" },
);
if (OPTICK) {
  await until("live", async () => (last?.phase === "live" ? last : null), 15_000, 100);
  for (let i = 0; i < 5; i++) {
    const before = last!.ticks;
    await send(er, [operatorTickIx(operator.publicKey, m, feeds)], [operator]);
    await sleep(400);
    if (last!.ticks <= before) fail("operator tick didn't advance the match");
  }
  log("5 operator fallback ticks accepted alongside the crank ✓");
  const stranger = Keypair.generate();
  const refused = await send(er, [operatorTickIx(stranger.publicKey, m, feeds)], [stranger]).then(() => null, (e) => chainError(e));
  if (!refused) fail("a stranger could tick the match");
  log(`stranger's tick refused: "${refused}" ✓`);
}
const done = await until("full time / KO", async () => {
  const x = last ?? (await readMatch(er, m));
  return x && (x.phase === "done" || x.phase === "void") ? x : null;
}, 120_000, 200);
await er.removeAccountChangeListener(sub);
const secs = done.endAt - done.startAt;
log(
  `RESULT ${done.phase} · ${done.reason} · winner ${done.winner} · D ${fmt(done.d)} · MVP slot ${done.mvp} (${done.mvp !== null ? name(done.feedIds[done.mvp]) : "-"}) · ${secs}s · ${done.ticks} ticks · ${updates} websocket updates · ${done.endSlot - done.startSlot} slots`,
);
if (mismatches) fail(`${mismatches} pulls disagree with the TS formula`);
log("every pull matches the TS formula ✓");
if (done.phase !== "done") fail(`match ended as ${done.phase}/${done.reason}`);
if (done.reason === "ko" && (secs < 15 || Math.abs(done.d) < 5_500_000)) fail("knockout before the grace period or below D_KO");
if (done.reason === "time" && secs < 60) fail("full time before 60 s");
if (KO && done.reason !== "ko") log("(no knockout this time: the market didn't move far enough)");

// ── 8. settle on the rollup: stop the crank, commit + undelegate
sigs.settle = await send(er, [settleIx(operator.publicKey, m)], [operator]);
const tSettle = Date.now();
const back = await until("result committed to Solana", () => readMatch(base, m), 90_000, 400);
const same = (a: ChainMatch, b: ChainMatch) =>
  a.phase === b.phase && a.reason === b.reason && a.winner === b.winner && a.mvp === b.mvp && a.d === b.d && a.ticks === b.ticks &&
  a.endAt === b.endAt && a.z.join() === b.z.join() && a.price.join() === b.price.join() && a.base.join() === b.base.join();
if (!same(back, done)) fail("Solana copy differs from the rollup's final state");
log(`back on Solana ${((Date.now() - tSettle) / 1000).toFixed(1)}s after settle · identical to the rollup's final state ✓`);

// ── 9. finalize: payouts, event, close
const pB = PVP ? rival.publicKey : operator.publicKey;
const bal = async () => ({ a: await base.getBalance(player.publicKey), b: await base.getBalance(pB), op: await base.getBalance(operator.publicKey) });
const before = await bal();
sigs.finalize = await send(base, [finalizeIx(operator.publicKey, m, operator.publicKey, stake ? { playerA: player.publicKey, playerB: pB, treasury: null } : undefined)], [operator]);
const after = await bal();
if (await base.getAccountInfo(m)) fail("match account still open");
log(`finalized · match closed ✓ · ${sigs.finalize}`);
if (stake) {
  const gotA = after.a - before.a;
  const gotB = PVP ? after.b - before.b : null;
  const pot = Number(stake) * 2;
  const wantA = done.winner === "A" ? pot : done.winner === "draw" ? Number(stake) : 0;
  if (gotA !== wantA) fail(`player A got ${gotA} lamports, expected ${wantA}`);
  if (gotB !== null) {
    const wantB = done.winner === "B" ? pot : done.winner === "draw" ? Number(stake) : 0;
    if (gotB !== wantB) fail(`player B got ${gotB} lamports, expected ${wantB}`);
  }
  log(`payout correct: A +${sol(gotA)} SOL${gotB !== null ? ` · B +${sol(gotB)} SOL` : " · house keeps the rest"} ✓ (vault closed: ${!(await base.getAccountInfo((await import("../src/arena.ts")).vaultPda(m)))})`);
  // hand the throwaway wallets' SOL back
  for (const k of PVP ? [player, rival] : [player]) {
    const b = await base.getBalance(k.publicKey);
    if (b > 5000) await send(base, [SystemProgram.transfer({ fromPubkey: k.publicKey, toPubkey: operator.publicKey, lamports: b - 5000 })], [k]).catch(() => {});
  }
}
for (const k of [player, rival]) fs.rmSync(`${keyDir}/${k.publicKey.toBase58()}.json`, { force: true });
log(`ALL GOOD · operator ${sol(after.op)} SOL`);
console.log(JSON.stringify({ match: m.toBase58(), rollup: rollupId, ...sigs }, null, 1));
process.exit(0);
