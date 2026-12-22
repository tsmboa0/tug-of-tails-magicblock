// Server-authoritative match engine: timeline, live pulls from CoinGecko ticks, KO, results.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  MATCH_SECONDS,
  D_KO,
  DRAW_EPS,
  KO_GRACE_SECONDS,
  FORMULA_VERSION,
  PERSONAS,
  TEAM_SIZE,
  zOf,
  teamPull,
  ropeOf,
  canonicalJson,
  ANIMALS,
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
import { getRoster, type PriceFeed, type Tick } from "./coingecko";
import { pickCpuTeam, randomPersona } from "./cpu";

export const VS_MS = 2600;
export const COUNTDOWN_MS = 3000;
const LOBBY_TTL_MS = 20 * 60_000;
const KEEP_DONE_MS = 60 * 60_000;

const DATA_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const LOG_FILE = path.join(DATA_DIR, "matches.jsonl");
const ARCHIVE_DIR = path.join(DATA_DIR, "archive");
fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

/** A finished match on disk: shared links and price logs outlive server restarts. */
export interface Archived {
  view: MatchView;
  log: ReturnType<MatchEngine["logOf"]>;
  /** Where each coin's logo came from, in case it later leaves the roster. */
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
  /** Salts the on-chain pick commitments. Secret until the match log is published. */
  salt: string;
  /** Called once the match is decided (for on-chain settlement). */
  onDone?: (m: Match) => void;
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

export class MatchEngine {
  matches = new Map<string, Match>();
  recent: RecentResult[] = [];

  constructor(private feed: PriceFeed, private send: (matchId: string, msg: ServerMsg) => void) {
    feed.onTick((t) => this.onTick(t));
    setInterval(() => this.loop(), 100);
    // reload recent results
    try {
      const lines = fs.readFileSync(LOG_FILE, "utf8").trim().split("\n").slice(-40);
      for (const l of lines) {
        const r = JSON.parse(l) as { recent: RecentResult };
        if (r.recent) this.recent.unshift(r.recent);
      }
    } catch {
      /* first run */
    }
  }

  validateTeam(team: unknown): string[] | null {
    if (!Array.isArray(team) || team.length !== TEAM_SIZE) return null;
    const roster = getRoster().byId;
    const ids = team.map(String);
    if (new Set(ids).size !== TEAM_SIZE) return null;
    if (!ids.every((id) => roster.has(id))) return null;
    return ids;
  }

  create(o: { mode: Mode; team: string[]; name: string; animal?: Animal; persona?: string | null; wallet?: string | null; escrow?: EscrowInfo | null; autoStart?: boolean }): Match {
    const roster = getRoster();
    const now = Date.now();
    const m: Match = {
      id: newId(),
      mode: o.mode,
      phase: "lobby",
      teams: { A: { side: "A", name: o.name.slice(0, 24) || "You", tokens: o.team, animal: o.animal ?? "gecko", wallet: o.wallet ?? null }, B: null },
      tokens: {},
      createdAt: now,
      startAt: null,
      endAt: null,
      baseline: {},
      prices: {},
      z: {},
      pulls: [0, 0],
      D: 0,
      rope: 0,
      result: null,
      escrow: o.escrow ?? null,
      log: [],
      salt: randomBytes(16).toString("hex"),
    };
    for (const id of o.team) m.tokens[id] = roster.byId.get(id)!;
    if (o.mode === "cpu") {
      const persona = PERSONAS.find((p) => p.id === o.persona) ?? randomPersona();
      const teamB = pickCpuTeam(persona.id, roster.tokens, new Set(o.team), this.feed);
      // the CPU rival brings either animal, so both turn up in solo matches
      const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)].id;
      m.teams.B = { side: "B", name: persona.name, tokens: teamB, animal, persona: persona.id };
      for (const id of teamB) m.tokens[id] = roster.byId.get(id)!;
      if (o.autoStart !== false) this.schedule(m);
    }
    this.matches.set(m.id, m);
    return m;
  }

  join(id: string, o: { team: string[]; name: string; animal?: Animal; wallet?: string | null }): Match {
    const m = this.matches.get(id);
    if (!m) throw new Error("Match not found");
    if (m.mode !== "pvp" || m.teams.B) throw new Error("This challenge has already been taken");
    if (m.phase !== "lobby") throw new Error("This challenge is closed");
    const roster = getRoster();
    m.teams.B = { side: "B", name: o.name.slice(0, 24) || "Rival", tokens: o.team, animal: o.animal ?? "gecko", wallet: o.wallet ?? null };
    for (const tid of o.team) m.tokens[tid] = roster.byId.get(tid)!;
    this.send(m.id, { type: "event", matchId: m.id, kind: "joined", at: Date.now() });
    return m;
  }

  /** Start the VS screen + countdown. */
  schedule(m: Match) {
    const now = Date.now();
    m.phase = "countdown";
    m.startAt = now + VS_MS + COUNTDOWN_MS;
    m.endAt = m.startAt + MATCH_SECONDS * 1000;
    const stale = Object.keys(m.tokens).filter((id) => Date.now() - (this.feed.latest.get(id)?.t ?? 0) > 30_000);
    if (stale.length) void this.feed.poll(stale);
    this.push(m);
    this.send(m.id, { type: "event", matchId: m.id, kind: "countdown", at: now, data: { startAt: m.startAt } });
  }

  private loop() {
    const now = Date.now();
    for (const m of this.matches.values()) {
      if (m.phase === "countdown" && m.startAt && now >= m.startAt) this.goLive(m);
      else if (m.phase === "live" && m.endAt && now >= m.endAt) this.finish(m, "time");
      else if (this.isKo(m, now)) this.finish(m, "ko");
      else if (m.phase === "lobby" && now - m.createdAt > LOBBY_TTL_MS) {
        m.phase = "void";
        this.push(m);
      } else if ((m.phase === "done" || m.phase === "void") && now - (m.endAt ?? m.createdAt) > KEEP_DONE_MS) this.matches.delete(m.id);
    }
  }

  private goLive(m: Match) {
    const ids = Object.keys(m.tokens);
    const missing = ids.filter((id) => !this.feed.latest.get(id));
    if (missing.length) {
      // give the REST poll one more chance, then void
      void this.feed.poll(missing).then(() => {
        if (ids.every((id) => this.feed.latest.get(id))) this.startNow(m);
        else this.voidMatch(m, "Live prices unavailable");
      });
      m.startAt = Date.now() + 2000;
      m.endAt = m.startAt + MATCH_SECONDS * 1000;
      return;
    }
    this.startNow(m);
  }

  private startNow(m: Match) {
    if (m.phase !== "countdown") return;
    const now = Date.now();
    m.phase = "live";
    m.startAt = now;
    m.endAt = now + MATCH_SECONDS * 1000;
    for (const id of Object.keys(m.tokens)) {
      const p = this.feed.latest.get(id)!.price;
      m.baseline[id] = p;
      m.prices[id] = p;
      m.z[id] = 0;
      m.log.push({ t: now, id, p });
    }
    this.push(m);
    this.send(m.id, { type: "event", matchId: m.id, kind: "start", at: now });
  }

  private voidMatch(m: Match, reason: string) {
    m.phase = "void";
    m.endAt = Date.now();
    this.push(m);
    this.send(m.id, { type: "event", matchId: m.id, kind: "void", at: Date.now(), data: { reason } });
    m.onDone?.(m);
  }

  private onTick(t: Tick) {
    for (const m of this.matches.values()) {
      if (m.phase !== "live" || !(t.id in m.tokens)) continue;
      if (m.prices[t.id] === t.price) continue;
      m.prices[t.id] = t.price;
      m.z[t.id] = zOf(t.price, m.baseline[t.id], m.tokens[t.id].sigma1m);
      m.log.push({ t: t.t, id: t.id, p: t.price });
      this.recompute(m);
      this.send(m.id, { type: "tick", matchId: m.id, t: t.t, id: t.id, price: t.price, z: m.z, pulls: m.pulls, D: m.D, rope: m.rope });
      if (this.isKo(m, Date.now())) this.finish(m, "ko");
    }
  }

  private isKo(m: Match, now: number) {
    return m.phase === "live" && Math.abs(m.D) >= D_KO && now - (m.startAt ?? now) >= KO_GRACE_SECONDS * 1000;
  }

  private recompute(m: Match) {
    const a = teamPull(m.teams.A.tokens, m.z);
    const b = teamPull(m.teams.B!.tokens, m.z);
    m.pulls = [a, b];
    m.D = a - b;
    m.rope = ropeOf(m.D);
  }

  private finish(m: Match, reason: "time" | "ko") {
    if (m.phase !== "live") return;
    const now = Date.now();
    m.phase = "done";
    const durationMs = now - (m.startAt ?? now);
    m.endAt = now;
    this.recompute(m);
    const winner: Side | "draw" = Math.abs(m.D) < DRAW_EPS ? "draw" : m.D > 0 ? "A" : "B";
    const perToken: PerTokenResult[] = [];
    for (const side of ["A", "B"] as const) {
      for (const id of m.teams[side]!.tokens) {
        perToken.push({ id, side, start: m.baseline[id], end: m.prices[id], move: m.prices[id] / m.baseline[id] - 1, sigma1m: m.tokens[id].sigma1m, z: m.z[id] ?? 0 });
      }
    }
    const winners = winner === "draw" ? perToken : perToken.filter((p) => p.side === winner);
    const mvp = winners.slice().sort((x, y) => (winner === "draw" ? Math.abs(y.z) - Math.abs(x.z) : y.z - x.z))[0]?.id ?? null;
    const record = this.record(m, winner, reason);
    const resultHash = createHash("sha256").update(canonicalJson(record)).digest("hex");
    m.result = { winner, reason, D: m.D, pulls: m.pulls, at: now, durationMs, perToken, resultHash, mvp };
    this.push(m);
    this.send(m.id, { type: "event", matchId: m.id, kind: reason === "ko" ? "ko" : "end", at: now });
    this.send(m.id, { type: "result", matchId: m.id, result: m.result, escrow: m.escrow });
    const recent: RecentResult = {
      id: m.id,
      at: now,
      winner,
      reason,
      margin: Math.abs(m.D),
      durationMs,
      a: { name: m.teams.A.name, tokens: m.teams.A.tokens, animal: m.teams.A.animal },
      b: { name: m.teams.B!.name, tokens: m.teams.B!.tokens, animal: m.teams.B!.animal },
      mvp,
    };
    this.recent.unshift(recent);
    this.recent.length = Math.min(this.recent.length, 40);
    fs.appendFile(LOG_FILE, JSON.stringify({ recent, resultHash }) + "\n", () => {});
    this.archive(m);
    m.onDone?.(m);
  }

  /** The canonical match record. Its sha256 is the result hash stored on-chain. */
  private record(m: Match, winner: Side | "draw", reason: MatchResult["reason"]) {
    return {
      v: FORMULA_VERSION,
      id: m.id,
      mode: m.mode,
      teams: { A: m.teams.A.tokens, B: m.teams.B!.tokens },
      commitSalt: m.salt,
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

  /** Save (or update, once a stake settles) a finished match. */
  archive(m: Match) {
    if (!m.result) return;
    const images = getRoster().images;
    const entry: Archived = { view: this.view(m), log: this.logOf(m), logos: Object.fromEntries(Object.keys(m.tokens).flatMap((id) => (images.has(id) ? [[id, images.get(id)!]] : []))) };
    this.archived.set(m.id, entry);
    if (this.archived.size > 200) this.archived.delete(this.archived.keys().next().value!);
    fs.writeFile(path.join(ARCHIVE_DIR, `${m.id}.json`), JSON.stringify(entry), (e) => e && console.warn("[archive]", e.message));
  }
  private archived = new Map<string, Archived>();

  /** A finished match from memory or disk. */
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

  /** What a visitor sees for this id: the live match, or the saved result. */
  viewOf(id: string): MatchView | null {
    const m = this.matches.get(id);
    if (m) return this.view(m);
    const old = this.finished(id);
    return old ? { ...old.view, serverNow: Date.now() } : null;
  }

  push(m: Match) {
    this.send(m.id, { type: "state", match: this.view(m) });
  }

  /** What clients may see. Until both teams are locked in, nobody is sent any picks. */
  view(m: Match): MatchView {
    const hidden = m.phase === "lobby";
    const mask = (t: TeamState): TeamState => (hidden ? { ...t, tokens: [] } : t);
    return {
      id: m.id,
      mode: m.mode,
      phase: m.phase,
      teams: { A: mask(m.teams.A), B: m.teams.B ? mask(m.teams.B) : null },
      tokens: hidden ? {} : m.tokens,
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
      serverNow: Date.now(),
    };
  }
}
