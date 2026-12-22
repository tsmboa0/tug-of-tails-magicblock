// Cutting ElevenLabs takes into clips. Shared by the voice test and the full generation.
import type { DialogueReq, Take } from "./eleven.ts";
import * as pcm from "./pcm.ts";

export interface Cut {
  pcm: Float32Array;
  /** Where the trimmed sound starts and ends in the take (samples). */
  start: number;
  end: number;
}

/** The sound between two split points, trimmed, and where it sits in the take. */
export function region(x: Float32Array, from: number, to: number): Cut {
  const r = x.subarray(from, to);
  const [sa, sb] = pcm.soundBounds(r);
  return { pcm: pcm.fade(r.subarray(sa, sb)), start: from + sa, end: from + sb };
}

/**
 * Where to split a dialogue take between its inputs (samples, from 0 to the end). The character timings say
 * roughly where one turn ends and the next begins (they drift, and the segment boundaries simply touch), so each
 * split goes in the middle of the real pause near there. Only split where people pause: between speakers, or at
 * a sentence end; a speaker running two inputs together has no pause to find.
 */
export function alignedCuts(t: Take, x: Float32Array): number[] {
  const inputs = (t.req as DialogueReq).inputs;
  const a = t.alignment;
  const segs = t.segments ?? [];
  let off = 0;
  const range = inputs.map((inp) => {
    const lead = inp.text.match(/^(\s*\[[^\]]*\]\s*)*/)![0].length;
    const r = { first: off + lead, last: off + inp.text.length - 1 };
    off += inp.text.length;
    return r;
  });
  // The alignment covers the inputs' text exactly; if the API ever normalises it, fall back to the segments.
  const aligned = !!a && a.characters.length === off;
  const cuts = [0];
  for (let k = 1; k < inputs.length; k++) {
    let from: number;
    let to: number;
    if (aligned && a) {
      from = a.character_end_times_seconds[range[k - 1].last] - 0.2;
      to = a.character_start_times_seconds[range[k].first] + 0.15;
    } else {
      const s = segs.find((g) => g.dialogue_input_index === k);
      if (!s) throw new Error(`take ${t.id}: no timing for input ${k}`);
      [from, to] = [s.start_time_seconds - 0.5, s.start_time_seconds + 0.8];
    }
    from = Math.max(from, cuts[k - 1] / pcm.SR + 0.05);
    cuts.push(pcm.quietCut(x, from, Math.max(from + 0.05, to)));
  }
  cuts.push(x.length);
  return cuts;
}

/** Splits a take of `n` separate short utterances (a run of coin names) at its n − 1 longest pauses. */
export function pauseCuts(x: Float32Array, n: number): number[] {
  return [0, ...pcm.splitAtPauses(x, n), x.length];
}
