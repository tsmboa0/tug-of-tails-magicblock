// Tug of Tails server: HTTP API + WebSocket hub + static web app.
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { cors } from "hono/cors";
import { WebSocketServer, type WebSocket } from "ws";
import fs from "node:fs";
import path from "node:path";
import { animalOf, cleanTeamName, teamNameProblem, type ClientMsg, type Mode, type ServerMsg } from "@tug/shared";
import { loadRoster, getRoster, coinImage, PriceFeed } from "./coingecko";
import { MatchEngine } from "./engine";
import { escrow } from "./escrow";
import { shareRoutes } from "./share";
import { ensureVoice, voiceRoutes } from "./voice";

const PORT = Number(process.env.PORT ?? 8797);
const WEB_DIST = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../web/dist");

// ---------------------------------------------------------------- core
const feed = new PriceFeed();
const subs = new Map<string, Set<WebSocket>>();
const send = (matchId: string, msg: ServerMsg) => {
  const set = subs.get(matchId);
  if (!set) return;
  const data = JSON.stringify(msg);
  for (const ws of set) if (ws.readyState === ws.OPEN) ws.send(data);
};
const engine = new MatchEngine(feed, send);
escrow.attach(engine);

await loadRoster(true);
feed.setIds(getRoster().tokens.map((t) => t.id));
feed.start();
setInterval(async () => {
  try {
    await loadRoster(true);
    feed.setIds(getRoster().tokens.map((t) => t.id));
  } catch (e) {
    console.warn("[roster] refresh failed", (e as Error).message);
  }
}, 10 * 60_000);

// ---------------------------------------------------------------- rate limits
const buckets = new Map<string, { n: number; reset: number }>();
function limited(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  b.n++;
  return b.n > max;
}
const ipOf = (c: { req: { header: (k: string) => string | undefined } }) =>
  c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

// ---------------------------------------------------------------- http
const app = new Hono();
// the web app may be hosted elsewhere (e.g. Vercel); the API is public and cookie-free
app.use("/api/*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["content-type"] }));

app.get("/api/health", (c) =>
  c.json({ ok: true, now: Date.now(), feed: feed.status(), roster: getRoster().tokens.length, matches: engine.matches.size, escrow: escrow.status() }),
);

app.get("/api/roster", async (c) => {
  const r = await loadRoster();
  const tokens = r.tokens.map((t) => {
    const live = feed.latest.get(t.id);
    return { ...t, price: live?.price ?? t.price, momentum15m: feed.momentum(t.id, 15) };
  });
  return c.json({ tokens, updatedAt: r.updatedAt }, 200, { "cache-control": "no-store" });
});

app.get("/api/img/:id", async (c) => {
  const img = await coinImage(c.req.param("id")).catch(() => null);
  if (!img) return c.body(null, 404);
  return c.body(img.body, 200, { "content-type": img.type, "cache-control": "public, max-age=86400" });
});

app.post("/api/match", async (c) => {
  if (limited(`m:${ipOf(c)}`, 30, 60_000)) return c.json({ error: "Slow down a little." }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = (body.mode === "pvp" ? "pvp" : "cpu") as Mode;
  const team = engine.validateTeam(body.team);
  if (!team) return c.json({ error: "Pick exactly five different tokens from the roster." }, 400);
  const name = cleanTeamName(body.name) || "You";
  const problem = teamNameProblem(name);
  if (problem) return c.json({ error: `Team name: ${problem}` }, 400);
  // a typed name starts being voiced now, so Rick can call it by kickoff
  if (name !== "You") ensureVoice(name, ipOf(c));
  const wallet = typeof body.wallet === "string" ? body.wallet : null;
  const stakeLamports = Number(body.stakeLamports ?? 0);
  const animal = animalOf(body);
  if (stakeLamports > 0) {
    // staked match: escrow flow decides when it starts
    try {
      const out = await escrow.prepare({ mode, team, name, animal, wallet, stakeLamports, persona: (body.persona as string) ?? null });
      return c.json(out);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  }
  const m = engine.create({ mode, team, name, animal, persona: (body.persona as string) ?? null, wallet });
  return c.json({ match: engine.view(m) });
});

app.post("/api/match/:id/join", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const team = engine.validateTeam(body.team);
  if (!team) return c.json({ error: "Pick exactly five different tokens from the roster." }, 400);
  const m = engine.matches.get(c.req.param("id"));
  if (!m) return c.json({ error: "Challenge not found." }, 404);
  const rival = cleanTeamName(body.name) || "Rival";
  const problem = teamNameProblem(rival);
  if (problem) return c.json({ error: `Team name: ${problem}` }, 400);
  if (rival !== "Rival") ensureVoice(rival, ipOf(c));
  try {
    if (m.escrow && m.escrow.stakeLamports > 0) {
      const out = await escrow.prepareJoin(m, { team, name: rival, animal: animalOf(body), wallet: typeof body.wallet === "string" ? body.wallet : null });
      return c.json(out);
    }
    engine.join(m.id, { team, name: rival, animal: animalOf(body), wallet: typeof body.wallet === "string" ? body.wallet : null });
    engine.schedule(m);
    return c.json({ match: engine.view(m) });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

app.get("/api/match/:id", (c) => {
  const match = engine.viewOf(c.req.param("id"));
  return match ? c.json({ match }) : c.json({ error: "Match not found." }, 404);
});

app.get("/api/match/:id/log", (c) => {
  const done = engine.finished(c.req.param("id"));
  if (!done) return c.json({ error: "No result yet." }, 404);
  return c.json({ log: done.log, resultHash: done.view.result!.resultHash });
});

app.get("/api/recent", (c) => c.json({ recent: engine.recent.slice(0, 20) }));

if (process.env.NODE_ENV !== "production") {
  app.get("/api/debug/history", (c) =>
    c.json({ sigma: Object.fromEntries(getRoster().tokens.map((t) => [t.id, t.sigma1m])), history: Object.fromEntries(feed.history) }),
  );
}

shareRoutes(app, engine);
voiceRoutes(app, limited, ipOf);

// escrow routes
escrow.routes(app, { limited, ipOf });

// static web app (production)
if (fs.existsSync(WEB_DIST)) {
  app.use("/assets/*", serveStatic({ root: path.relative(process.cwd(), WEB_DIST) }));
  app.use("/*", serveStatic({ root: path.relative(process.cwd(), WEB_DIST) }));
  app.get("*", (c) => c.html(fs.readFileSync(path.join(WEB_DIST, "index.html"), "utf8")));
}

const server = serve({ fetch: app.fetch, port: PORT, hostname: process.env.HOST ?? "127.0.0.1" }, (i) =>
  console.log(`[server] http://${i.address}:${i.port}`),
);

// ---------------------------------------------------------------- websocket
const wss = new WebSocketServer({ noServer: true });
(server as unknown as import("node:http").Server).on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/ws")) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});
wss.on("connection", (ws: WebSocket) => {
  const mine = new Set<string>();
  ws.send(JSON.stringify({ type: "hello", now: Date.now() } satisfies ServerMsg));
  ws.on("message", (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.type === "sub" && typeof msg.matchId === "string") {
      const match = engine.viewOf(msg.matchId);
      if (!match) return ws.send(JSON.stringify({ type: "error", message: "Match not found" } satisfies ServerMsg));
      let set = subs.get(match.id);
      if (!set) subs.set(match.id, (set = new Set()));
      set.add(ws);
      mine.add(match.id);
      ws.send(JSON.stringify({ type: "state", match } satisfies ServerMsg));
      if (match.result) ws.send(JSON.stringify({ type: "result", matchId: match.id, result: match.result, escrow: match.escrow } satisfies ServerMsg));
    } else if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "hello", now: Date.now() } satisfies ServerMsg));
    }
  });
  ws.on("close", () => {
    for (const id of mine) subs.get(id)?.delete(ws);
  });
});
