// How many clips and ElevenLabs characters the whole line bank needs.
// Every clip group (a speaker's back-to-back lines) is one clip, voiced once per team name it can carry;
// coin names are their own short clips. The generator (pnpm commentary:generate) prints the exact cost of a run.
// Run: pnpm commentary:budget
import { BANK } from "../apps/web/src/commentary/bank.ts";
import { COIN_NAMES, TEAM_NAMES, clipGroups, groupVoiced, lineClip, nameClip } from "../apps/web/src/commentary/names.ts";
import type { Tone, Who } from "../apps/web/src/commentary/types.ts";

const SLOTS = ["team", "A", "B", "winner", "loser", "leader"];
const teams = Object.keys(TEAM_NAMES);
const lines = new Map<string, { who: Who; text: string }>();
const names = new Map<string, { who: Who; tone: Tone; text: string }>();
const tones = new Set<string>();

for (const u of BANK)
  for (const g of clipGroups(u.turns)) {
    const t0 = u.turns[g[0]];
    const energy = u.energy ?? (t0.who === "rick" ? 2 : 1);
    const raw = g.map((k) => u.turns[k].text).join(" ");
    const slots = SLOTS.filter((k) => raw.includes(`{${k}}`));
    const fills = slots.length ? teams.map((n) => Object.fromEntries(slots.map((k) => [k, n]))) : [{}];
    for (const f of fills) {
      const voiced = groupVoiced(u.turns, g, f);
      lines.set(lineClip(t0.who, energy, voiced), { who: t0.who, text: voiced });
    }
    if (t0.coin) tones.add(`${t0.who}:${t0.coin}`);
  }
for (const [id, c] of Object.entries(COIN_NAMES))
  for (const key of tones) {
    const [who, tone] = key.split(":") as [Who, Tone];
    const spoken = c.tts ?? c.say;
    names.set(nameClip(who, tone, id), { who, tone, text: spoken + (tone === "hype" ? "!" : tone === "down" ? "…" : ".") });
  }

const chars = (xs: { text: string }[]) => xs.reduce((s, x) => s + x.text.length, 0);
const L = [...lines.values()];
const N = [...names.values()];
const byWho = (w: Who) => L.filter((x) => x.who === w);
console.log(`lines: ${L.length} clips, ${chars(L)} characters (Rick ${byWho("rick").length} / ${chars(byWho("rick"))}, Val ${byWho("val").length} / ${chars(byWho("val"))})`);
console.log(`coin names: ${N.length} clips (${Object.keys(COIN_NAMES).length} coins × ${tones.size} tones), ${chars(N)} characters`);
console.log(`total: ${L.length + N.length} clips, ${chars(L) + chars(N)} characters for one pass`);
const team = L.filter((x) => teams.some((n) => x.text.includes(n)));
console.log(`  of which team-name lines: ${team.length} clips, ${chars(team)} characters`);
