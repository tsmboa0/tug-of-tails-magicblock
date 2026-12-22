// The paper test: runs the live commentary over every saved real match, exactly as the match screen
// would feed it (same ticks, same timing), and writes transcripts plus the quality numbers.
// Run: pnpm commentary:sim   → commentary/out/transcripts.md (for review) and a summary in the terminal.
import fs from "node:fs";
import path from "node:path";
import { teamPull, zOf, type MatchResult, type MatchView } from "../packages/shared/src/index.ts";
import { Commentator } from "../apps/web/src/commentary/commentator.ts";
import { emptyHistory, type HistoryData, type Moment } from "../apps/web/src/commentary/types.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIR = path.join(ROOT, "commentary/data/matches");
const OUT = path.join(ROOT, "commentary/out");
/** Once the voices exist, the real clip lengths and pauses replace the estimates. */
const MANIFEST = path.join(ROOT, "apps/web/public/commentary/manifest.json");
const clips: Record<string, [number, number?]> | null = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")).clips : null;
const VS_AND_COUNTDOWN = 5600;
const STEP = 20;

interface Saved {
  view: MatchView;
  log: { teams: { A: string[]; B: string[] }; sigma1m: Record<string, number>; baseline: Record<string, number>; ticks: { t: number; id: string; p: number }[]; startAt: number; endAt: number } | null;
}

const matches = fs
  .readdirSync(DIR)
  .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Saved)
  .filter((a) => a.view.result && a.log?.ticks)
  .sort((a, b) => a.view.createdAt - b.view.createdAt);

/** One device's memory across all matches, as if one player had played them all in order. */
let device: HistoryData = emptyHistory();
const store = { load: () => structuredClone(device), save: (d: HistoryData) => (device = structuredClone(d)) };

const fmt = (t: number) => (t < 0 ? "VS" : `${Math.floor(t / 60000)}:${String(Math.floor((t % 60000) / 1000)).padStart(2, "0")}.${Math.floor((t % 1000) / 100)}`);
const pct = (x: number) => `${Math.round(x * 100)}%`;

interface Row {
  at: number;
  who: string;
  text: string;
  note: string;
  cut?: boolean;
}
const md: string[] = [];
const sums: { talk: number; silence: number; lines: number; expired: number; replies: number; cuts: number; repeats: number }[] = [];
let prevUsed = new Set<string>();

for (const [n, a] of matches.entries()) {
  const v = a.view;
  // SIM_ANIMALS=dogs|cats|frogs replays the same matches with that animal on both sides; mixed cycles every pair
  const herd = process.env.SIM_ANIMALS;
  const KINDS = ["gecko", "dog", "cat", "frog"] as const;
  const one = KINDS.find((k) => `${k}s` === herd);
  if (one) {
    v.teams.A.animal = one;
    if (v.teams.B) v.teams.B.animal = one;
  } else if (herd === "mixed") {
    const a = n % 4;
    v.teams.A.animal = KINDS[a];
    if (v.teams.B) v.teams.B.animal = KINDS[(a + 1 + (Math.floor(n / 4) % 3)) % 4];
  }
  // SIM_TEAMS=numbers: both teams play as "Team N", which Rick calls out by name
  if (process.env.SIM_TEAMS === "numbers") {
    v.teams.A.name = `Team ${12 + n}`;
    if (v.teams.B) v.teams.B.name = `Team ${57 + n}`;
  }
  const log = a.log!;
  const r = v.result as MatchResult;
  const end = log.endAt - log.startAt;
  let wall = v.createdAt;
  const rows: Row[] = [];
  const traces: string[] = [];
  let expired = 0;
  const describe = (m: Moment, unit: string) => {
    const sym = m.coin ? (v.tokens[m.coin]?.symbol ?? m.coin) : "";
    const team = m.side ? (v.teams[m.side]?.name ?? m.side) : "";
    switch (m.kind) {
      case "heave":
      case "slip":
        return `${sym} ${m.kind === "heave" ? "pulls" : "slips"} (${m.size}${m.hot ? ", 3rd" : ""}${m.rescue ? ", rescue" : ""}${m.tipped ? ", Val's tip" : ""})`;
      case "react.heave":
      case "react.slip":
      case "react.tip":
        return "Val replies";
      case "lead":
        return m.count ? `lead change #${m.count} → ${team}` : `${team} take the first lead`;
      case "comeback":
        return `comeback: ${team} lead again`;
      case "edge":
        return `${team} at the mud's edge`;
      case "escape":
        return `${team} escape the edge`;
      case "koThreat":
        return `${team} close to a KO`;
      case "lull":
        return `quiet spell → ${unit.split(".").slice(0, -1).join(".")}`;
      default:
        return m.kind;
    }
  };
  const com = new Commentator({
    history: store,
    clipMs: clips ? (id) => clips[id]?.[0] : undefined,
    clipGap: clips ? (id) => clips[id]?.[1] : undefined,
    wallNow: () => wall,
    onPlay: (turns, starts, item) =>
      turns.forEach((sp, i) => rows.push({ at: starts[i], who: sp.who.toUpperCase(), text: sp.text, note: i === 0 ? describe(item.moment, item.unit.id) : "" })),
    onCut: (at, _item, soft) => {
      for (const row of rows) if (row.at >= at) row.text = "";
      const live = rows.filter((row) => row.at < at && row.text);
      if (live.length && !soft) live[live.length - 1].cut = true;
    },
    onTrace: (t, m, why) => {
      if (why.startsWith("expired")) expired++;
      traces.push(`${fmt(t)} ${m.kind}${m.coin ? ` ${m.coin}` : ""}: ${why}`);
    },
  });
  com.bind(v, "A", -VS_AND_COUNTDOWN, (name) => process.env.SIM_TEAMS === "numbers" && /^Team \d+$/.test(name));

  // the same messages the match screen would get (see apps/web/src/net/replay.ts)
  const z: Record<string, number> = {};
  const ticks = log.ticks.filter((tk) => tk.t - log.startAt > 0).map((tk) => ({ ...tk, after: tk.t - log.startAt }));
  let k = 0;
  let finished = false;
  for (let t = -VS_AND_COUNTDOWN; t <= end + 15_000; t += STEP) {
    wall = v.createdAt + VS_AND_COUNTDOWN + t;
    while (k < ticks.length && ticks[k].after <= t && ticks[k].after <= end) {
      const tk = ticks[k++];
      z[tk.id] = zOf(tk.p, log.baseline[tk.id], log.sigma1m[tk.id]);
      const D = teamPull(log.teams.A, z) - teamPull(log.teams.B, z);
      com.tick(tk.after, tk.id, { ...z }, D);
    }
    if (!finished && t >= end) {
      finished = true;
      com.finish(r, end);
    }
    com.update(t);
  }

  // quality numbers over the live minute
  const spoken = com.said.map((s) => [Math.max(0, s.at), Math.min(end, s.cut ?? s.at + s.dur)] as const).filter(([a1, b1]) => b1 > a1).sort((x, y) => x[0] - y[0]);
  let talk = 0;
  let cursor = 0;
  let longest = 0;
  let covered = 0;
  for (const [s0, e0] of spoken) {
    if (s0 > cursor) longest = Math.max(longest, s0 - cursor);
    talk += Math.max(0, e0 - Math.max(s0, covered));
    covered = Math.max(covered, e0);
    cursor = Math.max(cursor, e0);
  }
  longest = Math.max(longest, end - cursor);
  const used = new Set(com.said.filter((s) => s.kind === "lull" || s.kind === "intro.val" || s.kind === "verdict").map((s) => s.unit));
  const repeats = [...used].filter((u) => prevUsed.has(u)).length;
  prevUsed = used;
  const replies = com.said.filter((s) => s.kind.startsWith("react.")).length;
  const cuts = rows.filter((row) => row.cut).length;
  sums.push({ talk: talk / end, silence: longest, lines: rows.filter((row) => row.text).length, expired, replies, cuts, repeats });

  const A = v.teams.A.name;
  const B = v.teams.B?.name ?? "?";
  const opp = v.teams.B?.persona ? "computer" : "player";
  const winner = r.winner === "draw" ? "Draw" : `${v.teams[r.winner]?.name} win${r.reason === "ko" ? " by KO" : " on time"}`;
  const day = new Date(v.createdAt).toISOString().slice(5, 16).replace("T", " ");
  md.push(`### ${n + 1} · ${A} vs ${B} (${opp}) · ${winner} · ${(end / 1000).toFixed(0)} s`);
  md.push(`<sub>${v.id} · played ${day} UTC · talk ${pct(talk / end)} · longest silence ${(longest / 1000).toFixed(1)} s</sub>\n`);
  md.push("| Time | Who | Line | What's happening |", "|---|---|---|---|");
  for (const row of rows.filter((x) => x.text).sort((x, y) => x.at - y.at)) md.push(`| ${fmt(row.at)} | ${row.who} | ${row.text}${row.cut ? " *(cut off)*" : ""} | ${row.note} |`);
  md.push("");
  if (process.env.TRACE) fs.writeFileSync(path.join(OUT, `trace-${n + 1}.txt`), traces.join("\n"));
}

const avg = (f: (s: (typeof sums)[number]) => number) => sums.reduce((s, x) => s + f(x), 0) / sums.length;
const worst = Math.max(...sums.map((s) => s.silence));
const head = [
  "# Live commentary: paper test",
  "",
  `The commentary engine run over the ${matches.length} real matches saved on the game server, in the order they were played, as if one player had played them all on one device. Voices aren't generated yet, so line lengths are estimates. Coin moves, lead changes and the clock are real.`,
  "",
  "| Measure | Target | Result |",
  "|---|---|---|",
  `| Talk time in the live minute | 45–55% | average ${pct(avg((s) => s.talk))}, range ${pct(Math.min(...sums.map((s) => s.talk)))}–${pct(Math.max(...sums.map((s) => s.talk)))} |`,
  `| Longest silence | 5 s | worst ${(worst / 1000).toFixed(1)} s; average worst per match ${(avg((s) => s.silence) / 1000).toFixed(1)} s |`,
  `| Lines per match | — | ${avg((s) => s.lines).toFixed(1)} |`,
  `| Val's replies per match | — | ${avg((s) => s.replies).toFixed(1)} |`,
  `| Lines dropped for being late | — | ${avg((s) => s.expired).toFixed(1)} per match |`,
  `| Exchanges and analysis repeated from the previous match | 0 | ${sums.reduce((s, x) => s + x.repeats, 0)} in total |`,
  "",
];
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "transcripts.md"), [...head, ...md].join("\n") + "\n");
console.log(head.slice(4, 11).join("\n"));
console.log(`\nper match (talk / longest silence / lines / expired):`);
console.log(sums.map((s, i) => `${i + 1}:${pct(s.talk)}/${(s.silence / 1000).toFixed(1)}s/${s.lines}/${s.expired}`).join("  "));
console.log(`\nwrote ${path.relative(ROOT, path.join(OUT, "transcripts.md"))}`);
