// Plays one match through the server's HTTP API + websocket, like the web app does.
// Usage: tsx scripts/api-e2e.ts [http://localhost:8798] [--pvp]
import WebSocket from "ws";
const API = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:8798";
const PVP = process.argv.includes("--pvp");
const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(2)}s]`, ...a);
const post = (p: string, b: unknown) => fetch(API + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json() as Promise<any>);
const roster = ((await (await fetch(API + "/api/roster")).json()) as any).tokens as { id: string }[];
const pick = (n: number, skip: string[] = []) => roster.map((t) => t.id).filter((id) => !skip.includes(id)).sort(() => Math.random() - 0.5).slice(0, n);
const team = pick(5);
const res = await post("/api/match", { mode: PVP ? "pvp" : "cpu", team, name: "Team API", animal: "dog", persona: PVP ? null : "rando-rex" });
if (!res.match) throw new Error(JSON.stringify(res));
const id = res.match.id;
log(`created ${id} (${res.match.phase}) · team ${team.join(" ")}`);
const ws = new WebSocket(API.replace(/^http/, "ws") + "/ws");
let ticks = 0;
let results = 0;
const phases: string[] = [];
let joined = false;
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("timed out")), 180_000);
  ws.on("open", () => ws.send(JSON.stringify({ type: "sub", matchId: id })));
  ws.on("message", async (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.type === "state") {
      const m = msg.match;
      if (phases[phases.length - 1] !== m.phase) {
        phases.push(m.phase);
        log(`state ${m.phase} · B ${m.teams.B ? `${m.teams.B.name} [${m.teams.B.tokens.join(" ")}] ${m.teams.B.animal}` : "-"} · chain ${JSON.stringify(Object.keys(m.chain?.txs ?? {}))}${m.startAt ? ` · starts in ${((m.startAt - m.serverNow) / 1000).toFixed(1)}s` : ""}`);
      }
      if (PVP && !joined && m.phase === "lobby" && m.chain?.txs?.create) {
        joined = true;
        if (m.teams.A.tokens.length) throw new Error("A's picks leaked to a spectator");
        log("challenge on-chain; A's picks hidden from spectators ✓");
        const j = await post(`/api/match/${id}/join`, { team: pick(5, team), name: "Team Rival", animal: "frog" });
        log("rival joined:", j.match?.phase ?? JSON.stringify(j));
      }
      if (m.chain?.finalized) {
        log(`finalized on Solana · txs ${JSON.stringify(m.chain.txs)}`);
        clearTimeout(timer);
        resolve();
      }
    } else if (msg.type === "tick") {
      ticks++;
    } else if (msg.type === "event") {
      log(`event ${msg.kind}`);
    } else if (msg.type === "result") {
      results++;
      log(`result #${results}: ${msg.result.winner} by ${msg.result.reason} · D ${msg.result.D.toFixed(3)} · MVP ${msg.result.mvp} · ${(msg.result.durationMs / 1000).toFixed(1)}s · ${ticks} price ticks relayed`);
    } else if (msg.type === "error") {
      reject(new Error(msg.message));
    }
  });
});
ws.close();
const recent = ((await (await fetch(API + "/api/recent")).json()) as any).recent;
log(`recent[0] = ${recent[0]?.id === id ? "this match ✓" : recent[0]?.id}`);
const logRes = (await (await fetch(`${API}/api/match/${id}/log`)).json()) as any;
log(`log: ${logRes.log?.ticks?.length} ticks, hash ${logRes.resultHash?.slice(0, 12)}…`);
process.exit(0);
