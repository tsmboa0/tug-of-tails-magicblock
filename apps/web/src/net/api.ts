import type { Animal, MatchResult, MatchView, ServerMsg, TokenMeta, EscrowInfo } from "@tug/shared";

export interface RosterToken extends TokenMeta {
  momentum15m: number | null;
}

export interface RecentResult {
  id: string;
  at: number;
  winner: "A" | "B" | "draw";
  reason: string;
  margin: number;
  durationMs: number;
  a: { name: string; tokens: string[] };
  b: { name: string; tokens: string[] };
  mvp: string | null;
}

/** Separate API host (e.g. frontend on Vercel, game server elsewhere). Empty = same origin. */
export const API_ORIGIN = ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, "");
export const apiUrl = (p: string) => (p.startsWith("/api/") ? API_ORIGIN + p : p);

function fixTokens<T extends { image: string }>(t: T): T {
  return t.image.startsWith("/api/") ? { ...t, image: apiUrl(t.image) } : t;
}
export function fixMatch(m: MatchView): MatchView {
  const tokens: MatchView["tokens"] = {};
  for (const [id, t] of Object.entries(m.tokens)) tokens[id] = fixTokens(t);
  return { ...m, tokens };
}

async function j<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${r.status})`);
  return body as T;
}

export const api = {
  roster: () => fetch(apiUrl("/api/roster")).then((r) => j<{ tokens: RosterToken[]; updatedAt: number }>(r)).then((r) => ({ ...r, tokens: r.tokens.map(fixTokens) })),
  recent: () => fetch(apiUrl("/api/recent")).then((r) => j<{ recent: RecentResult[] }>(r)),
  health: () => fetch(apiUrl("/api/health")).then((r) => j<{ ok: boolean; feed: { connected: boolean; lastWsTickAgoMs: number | null }; escrow: { enabled: boolean; programId?: string; house?: string } }>(r)),
  match: (id: string) => fetch(apiUrl(`/api/match/${id}`)).then((r) => j<{ match: MatchView }>(r)).then((r) => ({ match: fixMatch(r.match) })),
  create: (body: { mode: "cpu" | "pvp"; team: string[]; name: string; animal: Animal; persona?: string | null; wallet?: string | null; stakeLamports?: number }) =>
    fetch(apiUrl("/api/match"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => j<{ match?: MatchView; escrow?: EscrowPrep }>(r))
      .then((r) => (r.match ? { ...r, match: fixMatch(r.match) } : r)),
  join: (id: string, body: { team: string[]; name: string; animal: Animal; wallet?: string | null }) =>
    fetch(apiUrl(`/api/match/${id}/join`), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => j<{ match?: MatchView; escrow?: EscrowPrep }>(r))
      .then((r) => (r.match ? { ...r, match: fixMatch(r.match) } : r)),
  post: <T,>(path: string, body: unknown) =>
    fetch(apiUrl(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => j<T>(r)),
};

export interface EscrowPrep {
  matchId: string;
  /** base64 transaction for the player's wallet to sign */
  tx: string;
  matchPda: string;
  stakeLamports: number;
}

type Handler = (msg: ServerMsg) => void;

/** One socket per open match. Reconnects and re-subscribes; tracks server clock offset. */
export class MatchSocket {
  private ws: WebSocket | null = null;
  private closed = false;
  private retry = 500;
  offset = 0; // serverNow - clientNow
  private ping: number | null = null;

  constructor(private matchId: string, private on: Handler) {
    this.open();
  }

  private open() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(API_ORIGIN ? `${API_ORIGIN.replace(/^http/, "ws")}/ws` : `${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 500;
      ws.send(JSON.stringify({ type: "sub", matchId: this.matchId }));
      this.ping = window.setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: "ping", t: Date.now() })), 15000);
    };
    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "hello") this.offset = msg.now - Date.now();
      if (msg.type === "state") {
        this.offset = msg.match.serverNow - Date.now();
        msg = { ...msg, match: fixMatch(msg.match) };
      }
      this.on(msg);
    };
    ws.onclose = () => {
      if (this.ping) clearInterval(this.ping);
      if (this.closed) return;
      setTimeout(() => this.open(), this.retry);
      this.retry = Math.min(this.retry * 2, 8000);
    };
  }

  serverNow() {
    return Date.now() + this.offset;
  }

  close() {
    this.closed = true;
    if (this.ping) clearInterval(this.ping);
    this.ws?.close();
  }
}

export type { MatchView, MatchResult, EscrowInfo };
