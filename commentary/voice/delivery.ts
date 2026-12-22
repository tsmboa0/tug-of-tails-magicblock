// What is actually sent to ElevenLabs for a bank line or a coin name: the default delivery tag for each speaker,
// and the spellings that make names come out right. Shared by the voice test and the full generation.
import { TEAM_NAMES } from "../../apps/web/src/commentary/names.ts";
import type { Tone, Unit, Who } from "../../apps/web/src/commentary/types.ts";

/** Voice settings, the same for every take so the voices don't drift (0.5 is ElevenLabs' "Natural"). */
export const STABILITY = 0.5;

/**
 * The delivery for a line without its own leading [tag]: Rick's calls are excited and his chat in quiet spells is
 * conversational. Val gets no cue: his lines carry the delivery (the voice test's version F). A blanket [deadpan],
 * as in the trailer, made v4's Val flat and slow; a different emotion on every line made him sound like Rick.
 */
function defaultTag(who: Who, unit: Pick<Unit, "pri">): string | null {
  if (who === "val") return null;
  return unit.pri <= 2 ? "[excited]" : null;
}

/** Spellings for the voice: team names with a `tts` form, and tickers that would be read letter by letter. */
export function speakable(text: string): string {
  let out = text.replace(/\bSOL\b/g, "Sol");
  for (const [name, t] of Object.entries(TEAM_NAMES)) if (t.tts) out = out.split(name).join(t.tts);
  return out;
}

/** The exact text sent for one turn of a bank line (team names already filled in). */
export function lineText(who: Who, unit: Pick<Unit, "pri">, voiced: string): string {
  const text = speakable(voiced);
  if (/^\s*\[/.test(text)) return text;
  const tag = defaultTag(who, unit);
  return tag ? `${tag} ${text}` : text;
}

const NAME_TAG: Record<Tone, string | null> = { hype: "[excited]", down: "[dismayed]", calm: null };
const NAME_END: Record<Tone, string> = { hype: "!", down: "…", calm: "." };

/** The exact text sent for a coin's name clip in one tone. */
export function nameText(spoken: string, tone: Tone): string {
  const tag = NAME_TAG[tone];
  return `${tag ? `${tag} ` : ""}${spoken}${NAME_END[tone]}`;
}

/** Who says a coin's name in each tone. */
export const NAME_VOICE: Record<Tone, Who> = { hype: "rick", down: "rick", calm: "val" };
