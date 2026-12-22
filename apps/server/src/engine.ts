// Match engine, MagicBlock edition. The server no longer referees: every match is an account of the
// tug-arena program, delegated to a MagicBlock Ephemeral Rollup, where a Hydra crank reads the
// pricing oracle and moves the rope on-chain. This engine creates matches, watches the account on the
// rollup (websocket), turns it into the MatchView the web app already understands, and once the
// referee calls it, commits the result back to Solana and pays out any stakes.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  MATCH_SECONDS,
  D_KO,
  KO_GRACE_SECONDS,
  FORMULA_VERSION,
  PERSONAS,
  TEAM_SIZE,
  ropeOf,
  canonicalJson,
  ANIMALS,
  COIN_BY_ID,
  COIN_BY_FEED,
  ARENA_PROGRAM_ID,
  decodeMatch,
  packPoolEntry,
  type ChainMatch,
  type ChainInfo,
  type Animal,
  type MatchView,
  type MatchResult,
  type Side,
  type ServerMsg,
  type TokenMeta,
  type TeamState,
  type EscrowInfo,
  type Mode,
  type Phase,
  type PerTokenResult,
} from "@tug/shared";
import * as A from "./arena";
import { sigmaMicro, exponentOf, type Oracle } from "./oracle";
import { cpuShortlist, randomPersona } from "./cpu";
import { logoPath } from "./logos";

/** VS screen (2.6 s) + 3-2-1, counted on the rollup's clock. */
const COUNTDOWN_S = 6;
/** Crank interval in rollup slots (~10 ms each): a referee tick about every 200 ms. */
const TICK_SLOTS = Number(process.env.TICK_SLOTS ?? 20);
const LOBBY_TTL_MS = 20 * 60_000;
const KEEP_DONE_MS = 60 * 60_000;
const MIN_STAKE = 10_000_000;
const MAX_STAKE = 1_000_000_000;

const DATA_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const LOG_FILE = path.join(DATA_DIR, "matches.jsonl");
const ARCHIVE_DIR = path.join(DATA_DIR, "archive");
const CHALLENGE_DIR = path.join(DATA_DIR, "challenges");
const INFLIGHT_FILE = path.join(DATA_DIR, "inflight.json");
fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
fs.mkdirSync(CHALLENGE_DIR, { recursive: true });

/** A finished match on disk: shared links and price logs outlive server restarts. */
export interface Archived {
  view: MatchView;
  log: ReturnType<MatchEngine["logOf"]>;
  logos: Record<string, string>;
}

export interface Match {
  id: string;
  mode: Mode;
  phase: Phase;
  teams: { A: TeamState; B: TeamState | null };
  tokens: Record<string, TokenMeta>;
  createdAt: number;
  startAt: number | null;
  endAt: number | null;
  baseline: Record<string, number>;
  prices: Record<string, number>;
  z: Record<string, number>;
  pulls: [number, number];
  D: number;
  rope: number;
  result: MatchResult | null;
  escrow: EscrowInfo | null;
  log: { t: number; id: string; p: number }[];
  /** PvP: salts A's sealed picks (sha256 commitment on-chain). Secret until the reveal. */
  salt: string;
  // ── on-chain
  chainId: bigint;
  pda: PublicKey;
  chain: ChainInfo;
  /** sigma (millionths) per team-A coin, as committed on-chain. */
  sigmaA: number[];
  pool: number[];
  last: ChainMatch | null;
  lastChainAt: number;
  lastTicks: number;
  lastTicksAt: number;
  vrfAt: number;
  vrfTries: number;
  kickoffSent: boolean;
  settling: boolean;
  liveAt: number;
  doneAt: number;
  sub: number | null;
  watchdog: NodeJS.Timeout | null;
  createP: Promise<void> | null;
}

export interface RecentResult {
  id: string;
  at: number;
  winner: Side | "draw";
  reason: string;
  margin: number;
  durationMs: number;
  a: { name: string; tokens: string[]; animal?: Animal };
  b: { name: string; tokens: string[]; animal?: Animal };
  mvp: string | null;
}

function newId() {
  const abc = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = randomBytes(10);
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const isZero = (b: Uint8Array) => b.every((x) => x === 0);

export interface ChainConfig {
  base: Connection;
  er: Connection;
  rollup: A.RollupId;
  operator: Keypair;
}

export class MatchEngine {
  matches = new Map<string, Match>();
  recent: RecentResult[] = [];
  private archived = new Map<string, Archived>();
  private inflight = new Set<string>();
  houseLamports = 0;

  constructor(private oracle: Oracle, private emit: (matchId: string, msg: ServerMsg) => void, private c: ChainConfig) {
    setInterval(() => this.housekeeping(), 1000);
    setInterval(() => void this.refreshHouse(), 30_000);
    void this.refreshHouse();
    try {
      const lines = fs.readFileSync(LOG_FILE, "utf8").trim().split("\n").slice(-40);
      for (const l of lines) {
        const r = JSON.parse(l) as { recent: RecentResult };
        if (r.recent) this.recent.unshift(r.recent);
      }
    } catch {
      /* first run */
    }
    this.restoreChallenges();
    void this.recoverInflight();
  }

  get rollup() {
    return A.ROLLUPS[this.c.rollup];
  }

  status() {
    return {
      program: ARENA_PROGRAM_ID,
      rollup: this.c.rollup,
      operator: this.c.operator.publicKey.toBase58(),
      operatorSol: Number((this.houseLamports / LAMPORTS_PER_SOL).toFixed(3)),
      matches: this.matches.size,
      inflight: this.inflight.size,
    };
  }

  private async refreshHouse() {
    this.houseLamports = await this.c.base.getBalance(this.c.operator.publicKey).catch(() => this.houseLamports);
  }

  validateTeam(team: unknown): string[] | null {
    if (!Array.isArray(team) || team.length !== TEAM_SIZE) return null;
    const ids = team.map(String);
    if (new Set(ids).size !== TEAM_SIZE) return null;
    if (!ids.every((id) => COIN_BY_ID.has(id) && this.oracle.isLive(id))) return null;
    return ids;
  }

  // ─────────────────────────────────────────────── creating matches

  private newMatch(o: { mode: Mode; team: string[]; name: string; animal?: Animal; wallet?: string | null }): Match {
    const chainId = randomBytes(8).readBigUInt64LE();
    const pda = A.matchPda(chainId);
    const m: Match = {
      id: newId(),
      mode: o.mode,
      phase: o.mode === "cpu" ? "drafting" : "lobby",
      teams: { A: { side: "A", name: o.name.slice(0, 24) || "You", tokens: o.team, animal: o.animal ?? "gecko", wallet: o.wallet ?? null }, B: null },
      tokens: {},
      createdAt: Date.now(),
      startAt: null,
      endAt: null,
      baseline: {},
      prices: {},
      z: {},
      pulls: [0, 0],
      D: 0,
      rope: 0,
      result: null,
      escrow: null,
      log: [],
      salt: randomBytes(32).toString("hex"),
      chainId,
      pda,
      chain: {
        match: pda.toBase58(),
        program: ARENA_PROGRAM_ID,
        rollup: this.c.rollup,
        rpc: this.rollup.rpc,
        ws: this.rollup.ws,
        validator: this.rollup.validator.toBase58(),
        txs: {},
        crank: A.crankPda(pda).toBase58(),
      },
      sigmaA: [],
      pool: [],
      last: null,
      lastChainAt: 0,
      lastTicks: 0,
      lastTicksAt: 0,
      vrfAt: 0,
      vrfTries: 0,
      kickoffSent: false,
      settling: false,
      liveAt: 0,
      doneAt: 0,
      sub: null,
      watchdog: null,
      createP: null,
    };
    for (const id of o.team) m.tokens[id] = this.oracle.token(COIN_BY_ID.get(id)!);
    m.sigmaA = o.team.map((id) => sigmaMicro(m.tokens[id].sigma1m));
    return m;
  }

  /** Free match. CPU: on-chain right away. PvP: an open challenge with A's picks sealed on-chain. */
  create(o: { mode: Mode; team: string[]; name: string; animal?: Animal; persona?: string | null; wallet?: string | null }): Match {
    const m = this.newMatch(o);
    if (o.mode === "cpu") this.setupCpu(m, o.persona ?? null);
    this.matches.set(m.id, m);
    this.track(m);
    if (o.mode === "cpu") m.createP = this.runCpu(m);
    else m.createP = this.openChallenge(m);
    return m;
  }

  private setupCpu(m: Match, personaId: string | null) {
    const persona = PERSONAS.find((p) => p.id === personaId) ?? randomPersona();
    m.teams.B = { side: "B", name: persona.name, tokens: [], animal: "gecko", persona: persona.id };
    const shortlist = cpuShortlist(persona.id, this.oracle.roster(), new Set(m.teams.A.tokens), this.oracle);
    m.pool = shortlist.map((t) => packPoolEntry(COIN_BY_ID.get(t.id)!.feed, sigmaMicro(t.sigma1m)));
    m.chain.pool = shortlist.map((t) => t.id);
  }

  private createIxs(m: Match, stake = 0n, playerA?: PublicKey) {
    const op = this.c.operator.publicKey;
    const persona = PERSONAS.findIndex((p) => p.id === m.teams.B?.persona);
    return A.createMatchIx(op, {
      id: m.chainId,
      mode: "cpu",
      persona: persona < 0 ? 255 : persona,
      animalA: Math.max(0, ANIMALS.findIndex((a) => a.id === m.teams.A.animal)),
      teamA: m.teams.A.tokens.map((id) => COIN_BY_ID.get(id)!.feed),
      sigmaA: m.sigmaA,
      nameA: m.teams.A.name,
      nameB: m.teams.B?.name ?? "",
      stake,
      playerA,
    });
  }

  /** CPU: create + delegate (unless a staked create already did), then ask VRF for the rival. */
  private async runCpu(m: Match, alreadyCreated = false) {
    try {
      if (!alreadyCreated) {
        m.chain.txs.create = await A.send(this.c.base, [A.cuPrice(20_000), this.createIxs(m), A.delegateMatchIx(this.c.operator.publicKey, m.chainId, this.rollup.validator)], [this.c.operator]);
        this.push(m);
      }
      await this.attach(m);
      await this.requestVrf(m);
    } catch (e) {
      this.abort(m, e);
    }
  }

  private async requestVrf(m: Match) {
    m.vrfTries++;
    m.vrfAt = Date.now();
    m.chain.txs.vrf = await A.send(this.c.er, [A.requestCpuTeamIx(this.c.operator.publicKey, m.pda, m.pool, randomBytes(32))], [this.c.operator]);
    this.push(m);
  }

  /** Staked CPU match: a transaction for the player's wallet to co-sign (the server pays the fees,
   *  creates the match, puts in the house's stake and delegates; the player puts in theirs). */
  async prepareStake(o: { team: string[]; name: string; animal: Animal; wallet: string; stakeLamports: number; persona: string | null }) {
    const stake = Math.round(o.stakeLamports);
    if (!(stake >= MIN_STAKE && stake <= MAX_STAKE)) throw new Error("Stake must be between 0.01 and 1 SOL (devnet).");
    await this.refreshHouse();
    if (this.houseLamports < stake + 0.05 * LAMPORTS_PER_SOL) throw new Error("The house is out of devnet SOL. Try a smaller stake.");
    const player = new PublicKey(o.wallet);
    const m = this.newMatch({ mode: "cpu", team: o.team, name: o.name, animal: o.animal, wallet: o.wallet });
    this.setupCpu(m, o.persona);
    m.escrow = { matchPda: m.pda.toBase58(), stakeLamports: stake, state: "none" };
    const op = this.c.operator;
    const { blockhash, lastValidBlockHeight } = await this.c.base.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: op.publicKey, blockhash, lastValidBlockHeight }).add(
      A.cuPrice(20_000),
      this.createIxs(m, BigInt(stake), player),
      A.depositIx(op.publicKey, player, m.pda, "A"),
      A.depositIx(op.publicKey, op.publicKey, m.pda, "B"),
      A.delegateMatchIx(op.publicKey, m.chainId, this.rollup.validator),
    );
    tx.partialSign(op);
    this.matches.set(m.id, m);
    const b64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    return { escrow: { matchId: m.id, tx: b64, matchPda: m.escrow.matchPda, stakeLamports: stake } };
  }

  /** The player's stake transaction landed: check it on-chain, then carry on like a free match. */
  async confirmStake(matchId: string, sig: string) {
    const m = this.matches.get(matchId);
    if (!m || !m.escrow) throw new Error("Match not found.");
    if (m.escrow.state !== "none") return m;
    await A.waitForSignature(this.c.base, sig, 60_000).catch(() => {});
    const info = await this.c.base.getAccountInfo(m.pda, "confirmed");
    if (!info || !info.owner.equals(A.DELEGATION_PROGRAM)) throw new Error("Stake not found on-chain yet. Try again in a moment.");
    m.escrow.state = "joined";
    m.escrow.createTx = sig;
    m.chain.txs.create = sig;
    this.track(m);
    m.createP = this.runCpu(m, true);
    this.push(m);
    return m;
  }

  // ─────────────────────────────────────────────── PvP

  private commitment(m: Match) {
    const team = Buffer.alloc(20);
    m.teams.A.tokens.forEach((id, i) => team.writeUInt32LE(COIN_BY_ID.get(id)!.feed, i * 4));
    const idLe = Buffer.alloc(8);
    idLe.writeBigUInt64LE(m.chainId);
    return createHash("sha256").update(Buffer.concat([Buffer.from("tug-commit"), idLe, team, Buffer.from(m.salt, "hex")])).digest();
  }

  private async openChallenge(m: Match) {
    try {
      m.chain.txs.create = await A.send(
        this.c.base,
        [
          A.cuPrice(20_000),
          A.createMatchIx(this.c.operator.publicKey, {
            id: m.chainId,
            mode: "pvp",
            persona: 255,
            animalA: Math.max(0, ANIMALS.findIndex((a) => a.id === m.teams.A.animal)),
            commitA: this.commitment(m),
            nameA: m.teams.A.name,
            nameB: "",
          }),
        ],
        [this.c.operator],
      );
      this.saveChallenge(m);
      this.push(m);
    } catch (e) {
      this.abort(m, e);
    }
  }

  join(id: string, o: { team: string[]; name: string; animal?: Animal; wallet?: string | null }): Match {
    const m = this.matches.get(id);
    if (!m) throw new Error("Match not found");
    if (m.mode !== "pvp" || m.teams.B) throw new Error("This challenge has already been taken");
    if (m.phase !== "lobby") throw new Error("This challenge is closed");
    m.teams.B = { side: "B", name: o.name.slice(0, 24) || "Rival", tokens: o.team, animal: o.animal ?? "gecko", wallet: o.wallet ?? null };
    for (const tid of o.team) m.tokens[tid] = this.oracle.token(COIN_BY_ID.get(tid)!);
    m.phase = "drafting";
    this.emit(m.id, { type: "event", matchId: m.id, kind: "joined", at: Date.now() });
    this.push(m);
    void (async () => {
      try {
        await m.createP;
        if (!m.chain.txs.create) throw new Error("challenge was never created on-chain");
        const op = this.c.operator.publicKey;
        const teamB = o.team.map((t) => COIN_BY_ID.get(t)!.feed);
        const sigmaB = o.team.map((t) => sigmaMicro(m.tokens[t].sigma1m));
        // sigma for A's coins is fixed at the reveal (publishing it earlier would hint at the picks)
        m.sigmaA = m.teams.A.tokens.map((t) => sigmaMicro(this.oracle.token(COIN_BY_ID.get(t)!).sigma1m));
        const animalB = Math.max(0, ANIMALS.findIndex((a) => a.id === m.teams.B!.animal));
        m.chain.txs.join = await A.send(
          this.c.base,
          [
            A.cuPrice(20_000),
            A.joinMatchIx(op, m.pda, teamB, sigmaB, m.teams.B!.name, animalB),
            A.revealAIx(op, m.pda, m.teams.A.tokens.map((t) => COIN_BY_ID.get(t)!.feed), m.sigmaA, Buffer.from(m.salt, "hex")),
            A.delegateMatchIx(op, m.chainId, this.rollup.validator),
          ],
          [this.c.operator],
        );
        m.chain.txs.reveal = m.chain.txs.join;
        this.dropChallenge(m);
        this.push(m);
        await this.attach(m);
      } catch (e) {
        this.abort(m, e);
      }
    })();
    return m;
  }

  /** Kept for the HTTP layer: matches start themselves on-chain. */
  schedule(_m: Match) {}

  // ─────────────────────────────────────────────── following the match on the rollup

  /** Wait until the rollup has the delegated account, then follow it over the rollup's websocket. */
  private async attach(m: Match) {
    const end = Date.now() + 30_000;
    for (;;) {
      const a = await this.c.er.getAccountInfo(m.pda, "confirmed").catch(() => null);
      if (a && a.owner.equals(A.PROGRAM) && a.data.length >= 1480) {
        this.onChain(m, decodeMatch(a.data));
        break;
      }
      if (Date.now() > end) throw new Error("the rollup never picked up the match");
      await sleep(150);
    }
    if (m.sub === null) m.sub = this.c.er.onAccountChange(m.pda, (a) => this.onChain(m, decodeMatch(a.data)), { commitment: "confirmed" });
    if (!m.watchdog) m.watchdog = setInterval(() => void this.watch(m), 1000);
  }

  private slotIds(m: Match) {
    return [...m.teams.A.tokens, ...(m.teams.B?.tokens ?? [])];
  }

  private onChain(m: Match, cm: ChainMatch) {
    if (m.phase === "done" && m.result) return;
    m.last = cm;
    m.lastChainAt = Date.now();
    if (cm.ticks !== m.lastTicks) {
      m.lastTicks = cm.ticks;
      m.lastTicksAt = Date.now();
    }
    m.chain.ticks = cm.ticks;
    // the CPU's VRF draft has landed
    if (m.mode === "cpu" && m.teams.B && !m.teams.B.tokens.length && ["ready", "countdown", "live", "done"].includes(cm.phase) && !isZero(cm.randomness)) {
      const ids = cm.feedIds.slice(TEAM_SIZE).map((f) => COIN_BY_FEED.get(f)?.id ?? `feed-${f}`);
      m.teams.B.tokens = ids;
      m.teams.B.animal = ANIMALS[cm.animalB % ANIMALS.length].id;
      m.chain.randomness = hex(cm.randomness);
      cm.feedIds.slice(TEAM_SIZE).forEach((f, i) => {
        const coin = COIN_BY_FEED.get(f);
        if (coin) m.tokens[ids[i]] = { ...this.oracle.token(coin), sigma1m: cm.sigma[TEAM_SIZE + i] / 1e6 };
      });
      this.push(m);
    }
    // keep the sigma the program uses (millionths) for every coin on display
    const ids = this.slotIds(m);
    ids.forEach((id, i) => {
      if (m.tokens[id] && cm.sigma[i]) m.tokens[id].sigma1m = cm.sigma[i] / 1e6;
    });
    if (cm.phase === "ready" && !m.kickoffSent) void this.kickoff(m);

    const liveNow = cm.phase === "live" || cm.phase === "done";
    const changed: string[] = [];
    ids.forEach((id, i) => {
      if (cm.price[i] <= 0n) return;
      const p = Number(cm.price[i]) * 10 ** exponentOf(cm.feedIds[i]);
      if (liveNow) {
        if (m.prices[id] !== p) changed.push(id);
        m.baseline[id] = Number(cm.base[i]) * 10 ** exponentOf(cm.feedIds[i]);
        m.z[id] = cm.z[i] / 1e6;
      } else {
        m.z[id] = 0;
      }
      m.prices[id] = p;
    });
    m.pulls = [cm.pullA / 1e6, cm.pullB / 1e6];
    m.D = cm.d / 1e6;
    m.rope = ropeOf(m.D);

    switch (cm.phase) {
      case "countdown":
        if (m.phase !== "countdown") {
          m.phase = "countdown";
          m.startAt = cm.startAt * 1000;
          m.endAt = m.startAt + MATCH_SECONDS * 1000;
          this.push(m);
          this.emit(m.id, { type: "event", matchId: m.id, kind: "countdown", at: Date.now(), data: { startAt: m.startAt } });
        }
        break;
      case "live":
        if (m.phase !== "live") {
          m.phase = "live";
          m.liveAt = Date.now();
          m.startAt = cm.startAt * 1000;
          m.endAt = m.startAt + MATCH_SECONDS * 1000;
          for (const id of ids) m.log.push({ t: m.liveAt, id, p: m.baseline[id] });
          this.push(m);
          this.emit(m.id, { type: "event", matchId: m.id, kind: "start", at: m.liveAt });
        } else {
          this.ticks(m, changed);
        }
        break;
      case "done":
        this.ticks(m, changed);
        this.conclude(m, cm);
        break;
      case "void":
        if (m.phase !== "void") {
          m.phase = "void";
          m.endAt = Date.now();
          this.push(m);
          this.emit(m.id, { type: "event", matchId: m.id, kind: "void", at: Date.now(), data: { reason: cm.reason } });
          void this.wrapUp(m);
        }
        break;
    }
  }

  private ticks(m: Match, changed: string[]) {
    const now = Date.now();
    for (const id of changed) {
      m.log.push({ t: now, id, p: m.prices[id] });
      this.emit(m.id, { type: "tick", matchId: m.id, t: now, id, price: m.prices[id], z: m.z, pulls: m.pulls, D: m.D, rope: m.rope });
    }
  }

  private async kickoff(m: Match) {
    if (m.kickoffSent) return;
    m.kickoffSent = true;
    try {
      const feeds = this.slotIds(m).map((id) => COIN_BY_ID.get(id)!.feed);
      const iterations = Math.ceil(((COUNTDOWN_S + MATCH_SECONDS + 30) * 1000) / (TICK_SLOTS * 10));
      m.chain.txs.kickoff = await A.send(this.c.er, [A.cu(600_000), A.kickoffIx(this.c.operator.publicKey, m.pda, feeds, TICK_SLOTS, iterations, COUNTDOWN_S)], [this.c.operator]);
      this.push(m);
    } catch (e) {
      m.kickoffSent = false;
      this.abort(m, e);
    }
  }

  /** Once a second per match: re-read the account if the websocket went quiet, re-ask VRF if the
   *  draw is late, and tick for the crank if it ever stalls. */
  private async watch(m: Match) {
    const now = Date.now();
    const p = m.last?.phase;
    try {
      if (p && p !== "done" && p !== "void" && now - m.lastChainAt > 1500) {
        const a = await this.c.er.getAccountInfo(m.pda, "confirmed");
        if (a && a.owner.equals(A.PROGRAM)) this.onChain(m, decodeMatch(a.data));
      }
      if (m.mode === "cpu" && m.last?.phase === "drafting" && m.vrfAt && now - m.vrfAt > 6000) {
        if (m.vrfTries < 3) await this.requestVrf(m);
        else throw new Error("MagicBlock VRF didn't answer");
      }
      if ((p === "live" || p === "countdown") && m.lastTicksAt && now - m.lastTicksAt > 2500) {
        const feeds = this.slotIds(m).map((id) => COIN_BY_ID.get(id)!.feed);
        await A.send(this.c.er, [A.operatorTickIx(this.c.operator.publicKey, m.pda, feeds)], [this.c.operator]);
        console.warn(`[engine] ${m.id}: crank quiet for ${now - m.lastTicksAt} ms, ticked for it`);
      }
    } catch (e) {
      if (m.phase !== "live") this.abort(m, e);
      else console.warn(`[engine] ${m.id} watchdog:`, (e as Error).message);
    }
  }

  // ─────────────────────────────────────────────── the result

  private conclude(m: Match, cm: ChainMatch) {
    if (m.result) return;
    const now = Date.now();
    m.phase = "done";
    m.doneAt = now;
    m.endAt = now;
    const ids = this.slotIds(m);
    const winner = (cm.winner ?? "draw") as Side | "draw";
    const reason: MatchResult["reason"] = cm.reason === "ko" ? "ko" : "time";
    const perToken: PerTokenResult[] = ids.map((id, i) => {
      const exp = exponentOf(cm.feedIds[i]);
      const start = Number(cm.base[i]) * 10 ** exp;
      const end = Number(cm.price[i]) * 10 ** exp;
      return { id, side: i < TEAM_SIZE ? "A" : "B", start, end, move: start > 0 ? end / start - 1 : 0, sigma1m: cm.sigma[i] / 1e6, z: cm.z[i] / 1e6 };
    });
    const mvp = cm.mvp !== null ? ids[cm.mvp] : null;
    const durationMs = m.liveAt ? now - m.liveAt : (cm.endAt - cm.startAt) * 1000;
    const record = this.record(m, winner, reason);
    const resultHash = createHash("sha256").update(canonicalJson(record)).digest("hex");
    m.result = { winner, reason, D: cm.d / 1e6, pulls: [cm.pullA / 1e6, cm.pullB / 1e6], at: now, durationMs, perToken, resultHash, mvp };
    this.push(m);
    this.emit(m.id, { type: "event", matchId: m.id, kind: reason === "ko" ? "ko" : "end", at: now });
    this.emit(m.id, { type: "result", matchId: m.id, result: m.result, escrow: m.escrow });
    const recent: RecentResult = {
      id: m.id,
      at: now,
      winner,
      reason,
      margin: Math.abs(m.result.D),
      durationMs,
      a: { name: m.teams.A.name, tokens: m.teams.A.tokens, animal: m.teams.A.animal },
      b: { name: m.teams.B!.name, tokens: m.teams.B!.tokens, animal: m.teams.B!.animal },
      mvp,
    };
    this.recent.unshift(recent);
    this.recent.length = Math.min(this.recent.length, 40);
    fs.appendFile(LOG_FILE, JSON.stringify({ recent, resultHash }) + "\n", () => {});
    this.archive(m);
    void this.wrapUp(m);
  }

  /** Stop following the rollup, commit the final state to Solana, pay out, close. */
  private async wrapUp(m: Match) {
    if (m.settling) return;
    m.settling = true;
    if (m.watchdog) clearInterval(m.watchdog);
    m.watchdog = null;
    if (m.sub !== null) void this.c.er.removeAccountChangeListener(m.sub).catch(() => {});
    m.sub = null;
    for (let i = 0; i < 6; i++) {
      try {
        const kickedOff = !!m.last && !isZero(m.last.crank);
        m.chain.txs.settle = await A.send(this.c.er, [A.settleIx(this.c.operator.publicKey, m.pda, kickedOff)], [this.c.operator]);
        break;
      } catch (e) {
        console.warn(`[engine] ${m.id} settle:`, A.chainError(e));
        await sleep(3000);
      }
    }
    // the delegation program hands the account back to the program on Solana
    for (let i = 0; i < 80; i++) {
      const a = await this.c.base.getAccountInfo(m.pda, "confirmed").catch(() => null);
      if (a && a.owner.equals(A.PROGRAM)) {
        m.chain.committed = true;
        break;
      }
      await sleep(750);
    }
    if (!m.chain.committed) {
      console.warn(`[engine] ${m.id}: result not back on Solana yet; sweeping later`);
      return;
    }
    this.push(m);
    for (let i = 0; i < 6; i++) {
      try {
        const cm = decodeMatch((await this.c.base.getAccountInfo(m.pda, "confirmed"))!.data);
        const who = (k: Uint8Array, staked: boolean) => (staked && !isZero(k) ? new PublicKey(k) : null);
        const stakes = cm.stake > 0n ? { playerA: who(cm.playerA, cm.aIn), playerB: who(cm.playerB, cm.bIn), treasury: null } : undefined;
        m.chain.txs.finalize = await A.send(this.c.base, [A.cuPrice(20_000), A.finalizeIx(this.c.operator.publicKey, m.pda, this.c.operator.publicKey, stakes)], [this.c.operator]);
        m.chain.finalized = true;
        if (m.escrow) {
          m.escrow.settleTx = m.chain.txs.finalize;
          m.escrow.state = !m.result || m.result.winner === "draw" ? "refunded" : "settled";
        }
        break;
      } catch (e) {
        console.warn(`[engine] ${m.id} finalize:`, A.chainError(e));
        await sleep(3000);
      }
    }
    this.untrack(m);
    this.push(m);
    if (m.result) {
      this.archive(m);
      this.emit(m.id, { type: "result", matchId: m.id, result: m.result, escrow: m.escrow });
    }
    void this.refreshHouse();
  }

  /** Something went wrong before kick-off: call the match off (refunding any stakes) and tell everyone. */
  private abort(m: Match, e: unknown) {
    console.warn(`[engine] ${m.id} aborted:`, A.chainError(e));
    if (m.phase === "done" || m.phase === "void") return;
    m.phase = "void";
    m.endAt = Date.now();
    this.push(m);
    this.emit(m.id, { type: "event", matchId: m.id, kind: "void", at: Date.now(), data: { reason: "chain" } });
    if (m.watchdog) clearInterval(m.watchdog);
    m.watchdog = null;
    if (m.sub !== null) void this.c.er.removeAccountChangeListener(m.sub).catch(() => {});
    m.sub = null;
    void this.sweep(m.pda).then(() => this.untrack(m));
  }

  private sweep(pda: PublicKey) {
    return A.sweep(this.c.base, { [this.c.rollup]: this.c.er }, this.c.operator, pda, (s) => console.log(`[sweep] ${pda.toBase58().slice(0, 8)} ${s}`)).catch((e) =>
      console.warn("[sweep]", A.chainError(e)),
    );
  }

  // ─────────────────────────────────────────────── bookkeeping

  /** Matches we've put on-chain and not yet closed, so a restart can tidy them up. */
  private track(m: Match) {
    this.inflight.add(m.pda.toBase58());
    fs.writeFile(INFLIGHT_FILE, JSON.stringify([...this.inflight]), () => {});
  }
  private untrack(m: Match) {
    this.inflight.delete(m.pda.toBase58());
    fs.writeFile(INFLIGHT_FILE, JSON.stringify([...this.inflight]), () => {});
  }
  private async recoverInflight() {
    let left: string[] = [];
    try {
      left = JSON.parse(fs.readFileSync(INFLIGHT_FILE, "utf8"));
    } catch {
      return;
    }
    const open = new Set([...this.matches.values()].map((m) => m.pda.toBase58()));
    for (const k of left) {
      if (open.has(k)) continue;
      console.log(`[engine] tidying up ${k} from before the restart`);
      await this.sweep(new PublicKey(k));
      this.inflight.delete(k);
    }
    fs.writeFile(INFLIGHT_FILE, JSON.stringify([...this.inflight]), () => {});
  }

  private saveChallenge(m: Match) {
    const keep = { id: m.id, chainId: m.chainId.toString(), salt: m.salt, teams: m.teams, createdAt: m.createdAt, txs: m.chain.txs };
    fs.writeFile(path.join(CHALLENGE_DIR, `${m.id}.json`), JSON.stringify(keep), () => {});
  }
  private dropChallenge(m: Match) {
    fs.rm(path.join(CHALLENGE_DIR, `${m.id}.json`), { force: true }, () => {});
  }
  /** Open PvP challenges survive restarts (their salts are needed for the reveal). */
  private restoreChallenges() {
    for (const f of fs.readdirSync(CHALLENGE_DIR)) {
      try {
        const s = JSON.parse(fs.readFileSync(path.join(CHALLENGE_DIR, f), "utf8"));
        if (Date.now() - s.createdAt > LOBBY_TTL_MS) continue;
        const m = this.newMatch({ mode: "pvp", team: s.teams.A.tokens, name: s.teams.A.name, animal: s.teams.A.animal, wallet: s.teams.A.wallet });
        m.id = s.id;
        m.chainId = BigInt(s.chainId);
        m.pda = A.matchPda(m.chainId);
        m.chain.match = m.pda.toBase58();
        m.chain.crank = A.crankPda(m.pda).toBase58();
        m.chain.txs = s.txs;
        m.salt = s.salt;
        m.createdAt = s.createdAt;
        m.createP = Promise.resolve();
        this.matches.set(m.id, m);
        this.inflight.add(m.pda.toBase58());
      } catch {
        /* unreadable */
      }
    }
  }

  private housekeeping() {
    const now = Date.now();
    for (const m of this.matches.values()) {
      if (m.phase === "lobby" && now - m.createdAt > LOBBY_TTL_MS) {
        m.phase = "void";
        this.push(m);
        this.dropChallenge(m);
        void (async () => {
          await m.createP;
          await this.sweep(m.pda);
          this.untrack(m);
        })();
      } else if ((m.phase === "done" || m.phase === "void") && now - (m.endAt ?? m.createdAt) > KEEP_DONE_MS) {
        this.matches.delete(m.id);
      }
    }
  }

  /** The canonical match record. Its sha256 is the published result hash. */
  private record(m: Match, winner: Side | "draw", reason: MatchResult["reason"]) {
    return {
      v: FORMULA_VERSION,
      id: m.id,
      mode: m.mode,
      chain: { program: ARENA_PROGRAM_ID, match: m.chain.match, rollup: m.chain.rollup, randomness: m.chain.randomness ?? null },
      teams: { A: m.teams.A.tokens, B: m.teams.B!.tokens },
      sigma1m: Object.fromEntries(Object.entries(m.tokens).map(([id, t]) => [id, t.sigma1m])),
      baseline: m.baseline,
      final: m.prices,
      ticks: m.log,
      startAt: m.startAt,
      endAt: m.endAt,
      dKo: D_KO,
      koAfterSeconds: KO_GRACE_SECONDS,
      winner,
      reason,
    };
  }

  logOf(m: Match) {
    return m.result ? this.record(m, m.result.winner, m.result.reason) : null;
  }

  archive(m: Match) {
    if (!m.result) return;
    const entry: Archived = { view: this.view(m), log: this.logOf(m), logos: Object.fromEntries(Object.keys(m.tokens).map((id) => [id, logoPath(id)])) };
    this.archived.set(m.id, entry);
    if (this.archived.size > 200) this.archived.delete(this.archived.keys().next().value!);
    fs.writeFile(path.join(ARCHIVE_DIR, `${m.id}.json`), JSON.stringify(entry), (e) => e && console.warn("[archive]", e.message));
  }

  finished(id: string): Archived | null {
    if (!/^[A-Za-z0-9]{10}$/.test(id)) return null;
    const hit = this.archived.get(id);
    if (hit) return hit;
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(ARCHIVE_DIR, `${id}.json`), "utf8")) as Archived;
      this.archived.set(id, entry);
      return entry;
    } catch {
      return null;
    }
  }

  viewOf(id: string): MatchView | null {
    const m = this.matches.get(id);
    if (m) return this.view(m);
    const old = this.finished(id);
    return old ? { ...old.view, serverNow: Date.now() } : null;
  }

  push(m: Match) {
    this.emit(m.id, { type: "state", match: this.view(m) });
  }

  private chainView(m: Match): ChainInfo {
    const ids = this.slotIds(m);
    if (ids.length !== 10 || m.phase === "lobby") return m.chain;
    return { ...m.chain, slots: ids, expo: ids.map((id) => exponentOf(COIN_BY_ID.get(id)?.feed ?? 0)) };
  }

  /** What clients may see. Until both teams are locked in, nobody is sent the other side's picks. */
  view(m: Match): MatchView {
    const hidden = m.phase === "lobby";
    const mask = (t: TeamState): TeamState => (hidden ? { ...t, tokens: [] } : t);
    const tokens = hidden ? {} : Object.fromEntries(Object.entries(m.tokens).filter(([id]) => m.teams.A.tokens.includes(id) || m.teams.B?.tokens.includes(id)));
    return {
      id: m.id,
      mode: m.mode,
      phase: m.phase,
      teams: { A: mask(m.teams.A), B: m.teams.B ? mask(m.teams.B) : null },
      tokens,
      picksHidden: hidden,
      createdAt: m.createdAt,
      startAt: m.startAt,
      endAt: m.endAt,
      baseline: m.baseline,
      prices: m.prices,
      z: m.z,
      pulls: m.pulls,
      D: m.D,
      rope: m.rope,
      result: m.result,
      escrow: m.escrow,
      chain: this.chainView(m),
      serverNow: Date.now(),
    };
  }
}
