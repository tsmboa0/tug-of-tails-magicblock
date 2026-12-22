// Plays a finished match back from its saved price log: the same messages the live server sent, at the same moments.
import { zOf, teamPull, ropeOf, type MatchView, type ServerMsg } from "@tug/shared";
import { api, apiUrl, fixMatch } from "./api";

const VS_MS = 2600;
const COUNTDOWN_MS = 3000;

interface Log {
  teams: { A: string[]; B: string[] };
  sigma1m: Record<string, number>;
  baseline: Record<string, number>;
  final: Record<string, number>;
  ticks: { t: number; id: string; p: number }[];
  startAt: number;
  endAt: number;
}

export class ReplaySocket {
  private timers: number[] = [];
  private closed = false;

  private on: (msg: ServerMsg) => void;

  constructor(private matchId: string, on: (msg: ServerMsg) => void) {
    this.on = (msg) => {
      window.dispatchEvent(new CustomEvent("tot:replay", { detail: msg })); // lets recordings sync to the ticks
      on(msg);
    };
    void this.start().catch(() => this.on({ type: "error", message: "This replay isn't available." }));
  }

  serverNow() {
    return Date.now();
  }

  close() {
    this.closed = true;
    this.timers.forEach((t) => clearTimeout(t));
  }

  private at(ms: number, f: () => void) {
    this.timers.push(window.setTimeout(() => !this.closed && f(), ms));
  }

  private async start() {
    const [{ match }, saved] = await Promise.all([api.match(this.matchId), fetch(apiUrl(`/api/match/${this.matchId}/log`)).then((r) => r.json() as Promise<{ log: Log }>)]);
    const log = saved.log;
    if (!match.result || !log) throw new Error("no log");
    const view = fixMatch(match);
    const id = this.matchId;
    const t0 = Date.now();
    const kickoff = VS_MS + COUNTDOWN_MS;
    const startAt = t0 + kickoff;
    const blank = { baseline: {}, prices: { ...log.baseline }, z: {}, pulls: [0, 0] as [number, number], D: 0, rope: 0, result: null };
    const frame = (phase: MatchView["phase"], extra: Partial<MatchView> = {}): MatchView => ({ ...view, ...blank, phase, startAt, endAt: startAt + 60_000, serverNow: Date.now(), ...extra });

    this.on({ type: "state", match: frame("countdown") });
    this.at(kickoff, () => this.on({ type: "state", match: frame("live", { baseline: log.baseline }) }));

    const z: Record<string, number> = {};
    const prices = { ...log.baseline };
    for (const tk of log.ticks) {
      const after = tk.t - log.startAt;
      if (after <= 0) continue; // kickoff baselines
      this.at(kickoff + after, () => {
        prices[tk.id] = tk.p;
        z[tk.id] = zOf(tk.p, log.baseline[tk.id], log.sigma1m[tk.id]);
        const pulls: [number, number] = [teamPull(log.teams.A, z), teamPull(log.teams.B, z)];
        const D = pulls[0] - pulls[1];
        this.on({ type: "tick", matchId: id, t: Date.now(), id: tk.id, price: tk.p, z: { ...z }, pulls, D, rope: ropeOf(D) });
      });
    }

    const r = view.result!;
    this.at(kickoff + (log.endAt - log.startAt), () => {
      const done = frame("done", { baseline: log.baseline, prices: log.final, z: { ...z }, pulls: r.pulls, D: r.D, rope: ropeOf(r.D), result: r, endAt: Date.now() });
      this.on({ type: "state", match: done });
      this.on({ type: "result", matchId: id, result: r, escrow: view.escrow });
    });
  }
}
