// Plays Rick and Val: fetches the voiced clips, schedules each line on the audio clock, dips the music and the
// crowd while anyone talks, and fades a line out when the booth cuts it. The booth works in commentary time
// (ms after kickoff); a line is mapped onto the audio clock when it starts.
import { sfx } from "../game/audio";
import { music } from "../game/music";
import type { Item } from "./booth";
import type { Spoken, Who } from "./types";

type Manifest = { v: number; made: string; clips: Record<string, [number] | [number, number]> };
/** When each word of each clip is said: [word, start ms, end ms]. */
type Captions = { v: number; clips: Record<string, [string, number, number][]> };

/** One spoken turn on the audio clock, for the captions. */
interface Line {
  n: number;
  item: Item;
  who: Who;
  words: { w: string; s: number; e: number }[];
  /** Pages of word indexes: a few words at a time, one line. */
  pages: number[][];
  /** Cut off here (audio time). */
  until: number;
}
/** What the caption shows right now. */
export interface CaptionNow {
  /** Changes whenever what's shown changes. */
  key: string;
  who: Who;
  words: { text: string; said: boolean; on: boolean }[];
}

/** A few words at a time, broken where the speaker pauses, never more than one short line. */
function pagesOf(words: string[]) {
  const MAX_WORDS = 4;
  const MAX_CHARS = 24;
  const pages: number[][] = [];
  let cur: number[] = [];
  const width = (ix: number[]) => ix.reduce((n, i) => n + words[i].length, 0) + Math.max(0, ix.length - 1);
  words.forEach((w, i) => {
    const full = cur.length >= MAX_WORDS || width([...cur, i]) > MAX_CHARS;
    // a phrase's last word may stretch the page a little rather than sit alone on the next one
    const closes = /[.,!?…:;]$/.test(w) && cur.length < MAX_WORDS + 1 && width([...cur, i]) <= MAX_CHARS + 6;
    if (cur.length && full && !closes) {
      pages.push(cur);
      cur = [];
    }
    cur.push(i);
    if (/[.!?…]$/.test(w) || (/[,:;]$/.test(w) && cur.length >= 2)) {
      pages.push(cur);
      cur = [];
    }
  });
  if (cur.length) pages.push(cur);
  return pages;
}

const BASE = "/commentary/";
/** Clip downloads at once. */
const FETCHES = 4;
/** Decoded clips kept in memory: a match's worth of decoded audio is too much for a phone. */
const DECODED_KEEP = 40;
/** The booth's fade when it cuts a line off (s). */
const CUT_FADE = 0.08;
/** The voices' level on the game's master bus. */
const VOICE_LEVEL = 1;

/** A clip the server voiced while the game runs (a typed team name): where it is, the speech inside it, its words. */
export interface LiveClip {
  url: string;
  /** Where the speech starts in the file (s) and how long it lasts (ms). */
  lead: number;
  ms: number;
  words: [string, number, number][];
}
/** Live clips aren't mastered like the rest: they're levelled to the same loudness when they're decoded. */
const LIVE_RMS = 0.11;
const LIVE_PEAK = 0.8;

interface Node {
  src: AudioBufferSourceNode;
  gain: GainNode;
  at: number;
  end: number;
}
interface Playing {
  item: Item;
  /** Audio-clock time of commentary time 0. */
  zero: number;
  nodes: Node[];
}

export class VoicePlayer {
  private manifest: Manifest | null = null;
  private loading: Promise<boolean> | null = null;
  private bytes = new Map<string, ArrayBuffer>();
  private wanted: string[] = [];
  private inflight = 0;
  private decoded = new Map<string, AudioBuffer>();
  private decoding = new Map<string, Promise<AudioBuffer | null>>();
  private out: GainNode | null = null;
  private playing: Playing[] = [];
  private dropped = new WeakSet<Item>();
  private quietTimer = 0;
  private captions: Captions["clips"] | null = null;
  private live = new Map<string, LiveClip>();
  private lines: Line[] = [];
  private lineN = 0;

  constructor() {
    if (typeof document === "undefined") return;
    // nothing should play late after the tab comes back
    document.addEventListener("visibilitychange", () => document.hidden && this.stopAll());
  }

  /** Loads the list of clips once. False when the voices aren't available. */
  ready(): Promise<boolean> {
    this.loading ??= fetch(`${BASE}manifest.json`)
      .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
      .then((m) => {
        this.manifest = m && m.clips ? m : null;
        // the word timings for the captions follow; the voices don't wait for them
        if (this.manifest)
          void fetch(`${BASE}captions.json?v=${encodeURIComponent(this.manifest.made)}`)
            .then((r) => (r.ok ? (r.json() as Promise<Captions>) : null))
            .then((c) => {
              this.captions = c?.clips ?? null;
            })
            .catch(() => undefined);
        return !!this.manifest;
      })
      .catch(() => false);
    return this.loading;
  }

  /** The caption for this moment: who's talking, a few words, and which one is being said. */
  caption(): CaptionNow | null {
    const ctx = sfx.bus()?.ctx;
    if (!ctx || !this.lines.length) return null;
    const now = ctx.currentTime;
    let line: Line | null = null;
    for (const L of this.lines) {
      const a = L.words[0].s - 0.15;
      const z = Math.min(L.until, L.words[L.words.length - 1].e + 0.45);
      if (now >= a && now <= z && (!line || L.words[0].s > line.words[0].s)) line = L;
    }
    if (!line) return null;
    const L = line;
    let pi = 0;
    L.pages.forEach((p, i) => {
      if (L.words[p[0]].s - 0.08 <= now) pi = i;
    });
    const page = L.pages[pi];
    let on = -1;
    page.forEach((wi, k) => {
      const next = L.words[wi + 1];
      if (L.words[wi].s <= now && (!next || next.s > now) && now <= L.words[wi].e + 0.3) on = k;
    });
    const words = page.map((wi, k) => ({ text: L.words[wi].w, said: L.words[wi].s <= now, on: k === on }));
    return { key: `${L.n}:${pi}:${on}:${words.filter((w) => w.said).length}`, who: L.who, words };
  }

  get loaded() {
    return !!this.manifest;
  }
  clipMs = (id: string) => this.manifest?.clips[id]?.[0] ?? this.live.get(id)?.ms;
  /** Is this clip voiced, ahead of time or live? */
  has = (id: string) => !!(this.manifest?.clips[id] || this.live.has(id));

  /** Clips the server voiced for this match (a typed team name). They play, prefetch and caption like the rest. */
  addLive(clips: Record<string, LiveClip>) {
    for (const [id, c] of Object.entries(clips)) this.live.set(id, c);
  }

  /** Plays one clip straight away, outside any match (the settings' "Hear it"). */
  async preview(id: string): Promise<boolean> {
    const b = sfx.bus();
    if (!b) return false;
    const buf = await this.buffer(b.ctx, id);
    if (!buf) return false;
    const src = b.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.channel(b.ctx, b.out));
    src.start();
    return true;
  }
  clipGap = (id: string) => this.manifest?.clips[id]?.[1];

  /** Downloads these clips in the background, in this order, ahead of need. `urgent` puts them at the
   *  front of the queue (the match's opening lines, while the generic ones are still downloading). */
  prefetch(ids: string[], urgent = false) {
    const fresh = ids.filter((id) => !this.bytes.has(id) && this.has(id));
    if (urgent) {
      const front = new Set(fresh);
      this.wanted = [...fresh, ...this.wanted.filter((id) => !front.has(id))];
    } else {
      const known = new Set(this.wanted);
      for (const id of fresh) if (!known.has(id)) this.wanted.push(id);
    }
    this.pump();
  }

  private url(id: string) {
    return this.live.get(id)?.url ?? `${BASE}${id}.m4a?v=${encodeURIComponent(this.manifest?.made ?? "")}`;
  }

  private pump() {
    while (this.inflight < FETCHES && this.wanted.length) {
      const id = this.wanted.shift()!;
      if (this.bytes.has(id)) continue;
      this.inflight++;
      fetch(this.url(id))
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => b && this.bytes.set(id, b))
        .catch(() => undefined)
        .finally(() => {
          this.inflight--;
          this.pump();
        });
    }
  }

  private buffer(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
    const hit = this.decoded.get(id);
    if (hit) {
      this.decoded.delete(id);
      this.decoded.set(id, hit);
      return Promise.resolve(hit);
    }
    let p = this.decoding.get(id);
    if (!p) {
      p = (async () => {
        let b = this.bytes.get(id);
        if (!b) {
          const r = await fetch(this.url(id)).catch(() => null);
          if (!r?.ok) return null;
          b = await r.arrayBuffer();
          this.bytes.set(id, b);
        }
        // decodeAudioData takes over the buffer it's given, so it gets a copy
        const raw = await ctx.decodeAudioData(b.slice(0)).catch(() => null);
        const live = this.live.get(id);
        const buf = raw && live ? level(ctx, raw, live) : raw;
        if (buf) {
          this.decoded.set(id, buf);
          while (this.decoded.size > DECODED_KEEP) this.decoded.delete(this.decoded.keys().next().value!);
        }
        return buf;
      })().finally(() => this.decoding.delete(id));
      this.decoding.set(id, p);
    }
    return p;
  }

  private channel(ctx: AudioContext, bus: AudioNode) {
    if (!this.out || this.out.context !== ctx) {
      this.out = ctx.createGain();
      this.out.gain.value = VOICE_LEVEL;
      this.out.connect(bus);
    }
    return this.out;
  }

  /** Plays a booth item whose turns start at `starts` (commentary ms); `now` is the commentary time now. */
  async play(item: Item, turns: Spoken[], starts: number[], now: number) {
    const b = sfx.bus();
    if (!b) return;
    const { ctx } = b;
    const asked = ctx.currentTime;
    const bufs = await Promise.all(turns.map((t) => Promise.all(t.clips.map((id) => this.buffer(ctx, id)))));
    if (this.dropped.has(item) || document.hidden) return;
    const out = this.channel(ctx, b.out);
    // if fetching or decoding took a moment, the whole item starts that much later, in step
    const wanted = asked + (starts[0] - now) / 1000;
    const zero = Math.max(wanted, ctx.currentTime + 0.02) - starts[0] / 1000;
    const p: Playing = { item, zero, nodes: [] };
    turns.forEach((t, i) =>
      t.clips.forEach((_, j) => {
        const buf = bufs[i][j];
        if (!buf) return;
        const at = zero + (starts[i] + t.offsets[j]) / 1000;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        src.connect(gain).connect(out);
        src.start(at);
        src.onended = () => this.settle();
        p.nodes.push({ src, gain, at, end: at + buf.duration });
      }),
    );
    if (!p.nodes.length) return;
    // the captions, on the same clock as the voices: each turn's clips' words, where they land
    turns.forEach((t, i) => {
      if (!bufs[i].every(Boolean)) return;
      const words: Line["words"] = [];
      t.clips.forEach((id, j) => {
        const at = zero + (starts[i] + t.offsets[j]) / 1000;
        for (const [w, s, e] of this.captions?.[id] ?? this.live.get(id)?.words ?? []) words.push({ w, s: at + s / 1000, e: at + e / 1000 });
      });
      if (!words.length) {
        // no timings yet: spread the turn's words evenly over it
        const ws = t.text.split(/\s+/).filter(Boolean);
        const t0 = zero + starts[i] / 1000;
        ws.forEach((w, k) => words.push({ w, s: t0 + (k / ws.length) * (t.dur / 1000), e: t0 + ((k + 1) / ws.length) * (t.dur / 1000) }));
      }
      if (words.length) this.lines.push({ n: ++this.lineN, item, who: t.who, words, pages: pagesOf(words.map((w) => w.w)), until: Infinity });
    });
    this.playing.push(p);
    music.duck(true);
    sfx.duckCrowd(true);
    this.settle();
  }

  /** The booth cut an item; `at` (commentary ms) is when it must be silent. */
  cut(item: Item, at: number, soft: boolean) {
    const p = this.playing.find((x) => x.item === item);
    if (!p) {
      this.dropped.add(item);
      return;
    }
    const b = sfx.bus();
    if (!b) return;
    const now = b.ctx.currentTime;
    const end = Math.max(now, p.zero + at / 1000);
    // the caption goes when the voice does: later turns never show, a line cut mid-sentence stops there
    this.lines = this.lines.filter((L) => L.item !== item || L.words[0].s < end);
    if (!soft) for (const L of this.lines) if (L.item === item) L.until = Math.min(L.until, end);
    for (const n of p.nodes) {
      if (n.at >= end) {
        n.src.stop();
        n.end = n.at;
      } else if (!soft && n.end > end - CUT_FADE) {
        const from = Math.max(now, end - CUT_FADE);
        n.gain.gain.setValueAtTime(1, from);
        n.gain.gain.linearRampToValueAtTime(0, from + CUT_FADE);
        n.src.stop(from + CUT_FADE + 0.01);
        n.end = from + CUT_FADE;
      }
    }
    this.settle();
  }

  /** Silence, quickly: the results card, leaving the match, a hidden tab, commentary switched off. */
  stopAll(fade = 0.25) {
    const b = sfx.bus();
    const now = b?.ctx.currentTime ?? 0;
    for (const p of this.playing) {
      this.dropped.add(p.item);
      for (const n of p.nodes) {
        try {
          n.gain.gain.setTargetAtTime(0, now, fade / 3);
          n.src.stop(now + fade);
        } catch {
          /* already stopped */
        }
      }
    }
    this.playing = [];
    this.lines = [];
    music.duck(false);
    sfx.duckCrowd(false);
  }

  /** Drops finished lines, and lets the music and crowd back up once nobody has talked for a moment. */
  private settle() {
    const b = sfx.bus();
    if (!b) return;
    const now = b.ctx.currentTime;
    this.playing = this.playing.filter((p) => p.nodes.some((n) => n.end > now));
    this.lines = this.lines.filter((L) => Math.min(L.until, L.words[L.words.length - 1].e) > now - 3);
    const until = Math.max(0, ...this.playing.flatMap((p) => p.nodes.map((n) => n.end)));
    clearTimeout(this.quietTimer);
    if (until <= now) {
      music.duck(false);
      sfx.duckCrowd(false);
    } else this.quietTimer = window.setTimeout(() => this.settle(), (until - now) * 1000 + 150);
  }
}

/** The first and last moments above a whisper in a stretch of audio (samples), give or take a little air. */
function speechSpan(raw: AudioBuffer, from: number, to: number): [number, number] {
  const sr = raw.sampleRate;
  const win = Math.round(0.01 * sr);
  const loud = (i: number) => {
    let s = 0;
    for (let ch = 0; ch < raw.numberOfChannels; ch++) {
      const y = raw.getChannelData(ch);
      for (let k = i; k < Math.min(to, i + win); k++) s += y[k] * y[k];
    }
    return Math.sqrt(s / (win * raw.numberOfChannels)) > 0.006;
  };
  let a = from;
  while (a < to - win && !loud(a)) a += win;
  let b = to - win;
  while (b > a && !loud(b)) b -= win;
  return [Math.max(from, a - Math.round(0.02 * sr)), Math.min(to, b + win + Math.round(0.07 * sr))];
}

/** A live clip cut to its speech and brought to the loudness of the mastered clips, with short fades at the ends. */
function level(ctx: AudioContext, raw: AudioBuffer, c: LiveClip): AudioBuffer {
  const sr = raw.sampleRate;
  const [from, to] = speechSpan(raw, Math.max(0, Math.floor(c.lead * sr)), Math.min(raw.length, Math.ceil((c.lead + c.ms / 1000 + 0.1) * sr)));
  const n = Math.max(1, to - from);
  const out = ctx.createBuffer(1, n, sr);
  const x = out.getChannelData(0);
  for (let ch = 0; ch < raw.numberOfChannels; ch++) {
    const y = raw.getChannelData(ch);
    for (let i = 0; i < n; i++) x[i] += y[from + i] / raw.numberOfChannels;
  }
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    sum += x[i] * x[i];
    peak = Math.max(peak, Math.abs(x[i]));
  }
  const rms = Math.sqrt(sum / n);
  const k = rms > 0 ? Math.min(LIVE_RMS / rms, LIVE_PEAK / Math.max(peak, 1e-6)) : 1;
  const fade = Math.min(n >> 2, Math.round(0.012 * sr));
  for (let i = 0; i < n; i++) {
    const edge = Math.min(1, i / Math.max(1, fade), (n - 1 - i) / Math.max(1, fade));
    x[i] *= k * edge;
  }
  return out;
}
