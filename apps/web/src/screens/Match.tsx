import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { animalInfo, animalOf, CELEBRATE_MS, fmtPct, fmtPrice, PERSONAS, type MatchView, type MatchResult, type Persona, type ServerMsg, type Side } from "@tug/shared";
import { MatchSocket, apiUrl } from "../net/api";
import { ReplaySocket } from "../net/replay";
import type { Director, CommentaryLine } from "../game/director";
import { OnChainBadge, Logo, TokenImg } from "../components/bits";
import { RollupFeed, explorerAccount, explorerTx, type RollupTick } from "../net/rollup";
import { sfx } from "../game/audio";
import { music } from "../game/music";
import { RotateGate } from "../components/RotateGate";
import { layout, needsRotate, useLayout } from "../lib/layout";
import { knowsMatch, loadRoster, picksFor } from "../lib/store";
import { LiveBooth, speaking } from "../commentary/live";
import { Captions } from "../components/Captions";

/** How long the winners get to celebrate before the results card covers the arena. */
/** Safety net if the finish never plays (e.g. the tab was in the background). */
const RESULT_FALLBACK_MS = 14000;

export interface MatchProps {
  id: string;
  director: Director;
  mySide: Side;
  /** Arrived from a shared link: not one of the two players. */
  spectator: boolean;
  /** Play a finished match back from its saved price log. */
  replay?: boolean;
  onHome: () => void;
  onPlay: () => void;
  /** Play this finished match back: a shared link's demo. */
  onWatch: () => void;
  /** Arrived by a shared link (a finished match): the card shows straight away, before the arena connects. */
  fromLink?: boolean;
  onRematch: (m: MatchView, sameOpponent: boolean) => void;
  /** Opened someone else's open challenge: send them to the draft instead. */
  onJoinInstead: () => void;
  onToast: (s: string) => void;
}

export function MatchScreen({ id, director, mySide, spectator, replay, fromLink, onHome, onPlay, onWatch, onRematch, onJoinInstead, onToast }: MatchProps) {
  const lay = useLayout();
  const [partying, setPartying] = useState(false);
  const [m, setM] = useState<MatchView | null>(null);
  const [now, setNow] = useState(Date.now());
  const [line, setLine] = useState<CommentaryLine | null>(null);
  const [showResult, setShowResult] = useState(false);
  // a visitor from a shared card, on the card itself (before they tap Replay)
  const [landing, setLanding] = useState(false);
  const [flash, setFlash] = useState<Record<string, "up" | "down">>({});
  // the match read straight off the MagicBlock rollup (null until it's live there)
  const [rollup, setRollup] = useState<{ ticks: number; direct: boolean } | null>(null);
  const sock = useRef<{ close(): void } | null>(null);
  const cur = useRef<MatchView | null>(null);
  const bound = useRef(false);
  const booth = useRef<LiveBooth | null>(null);

  useEffect(() => {
    bound.current = false;
    setShowResult(false);
    setPartying(false);
    setLine(null);
    director.onLine = (l) => setLine(l);
    let resultTimer = 0;
    let fallback = 0;
    let ended = false;
    // Rick and Val, on the commentary clock: ms after kickoff (negative during the VS screen and countdown)
    const live = new LiveBooth();
    booth.current = live;
    let liveBound = false;
    const since = (c: MatchView) => (c.startAt ? s.serverNow() - c.startAt : null);
    // During the match the browser follows the match account on the MagicBlock rollup itself; the
    // server's relayed ticks are only a fallback for when that feed goes quiet.
    let feed: RollupFeed | null = null;
    const applyTick = (tick: Extract<ServerMsg, { type: "tick" }>) => {
      const c = cur.current;
      if (!c) return;
      c.prices = { ...c.prices, [tick.id]: tick.price };
      c.z = tick.z;
      c.pulls = tick.pulls;
      c.D = tick.D;
      c.rope = tick.rope;
      director.applyTick(c, tick);
      const t = since(c);
      if (t !== null) live.tick(t, tick.id, tick.z, tick.D);
      setFlash((f) => ({ ...f, [tick.id]: tick.price >= (c.baseline[tick.id] ?? 0) ? "up" : "down" }));
      window.setTimeout(() => setFlash((f) => {
        const n = { ...f };
        delete n[tick.id];
        return n;
      }), 700);
      setM({ ...c });
    };
    const onRollup = (r: RollupTick) => {
      const c = cur.current;
      if (!c || c.phase !== "live") return;
      c.baseline = { ...c.baseline, ...r.baseline };
      for (const cid of r.changed) applyTick({ type: "tick", matchId: id, t: Date.now(), id: cid, price: r.prices[cid], z: r.z, pulls: r.pulls, D: r.D, rope: r.rope });
    };
    // a visitor from a shared card who lands on the finished match: the arena stays still and the card shows at
    // once; the match only plays when they tap Replay (which is also the tap that lets the voices play)
    let still = false;
    // the results card waits until the winners have had their moment
    const offParty = director.engine.on((e) => {
      if (e.kind !== "celebrate") return;
      setPartying(true);
      clearTimeout(resultTimer);
      resultTimer = window.setTimeout(() => setShowResult(true), CELEBRATE_MS);
    });
    const Socket = replay ? ReplaySocket : MatchSocket;
    const s = new Socket(id, (msg) => {
      if (msg.type === "state") {
        const prevPhase = cur.current?.phase;
        cur.current = msg.match;
        if (msg.match.phase === "lobby" || msg.match.phase === "drafting") {
          // the rival's picks aren't known yet (sealed in a challenge, or VRF still drawing them): show your own
          const mineNow = msg.match.teams[mySide]?.tokens ?? [];
          const own = mineNow.length ? mineNow : picksFor(id);
          const phaseNow = msg.match.phase;
          // the teams are named already: get Rick's opening lines downloading while the rival is drafted
          if (phaseNow === "drafting" && !replay) void live.prepare(msg.match);
          void loadRoster().then((r) => {
            if (cur.current?.phase === phaseNow) director.setLineup(own.flatMap((t) => msg.match.tokens[t] ?? r.find((x) => x.id === t) ?? []), [], "idle", { left: animalOf(msg.match.teams[mySide]), right: "gecko" });
          });
        } else if (!bound.current) {
          director.bindMatch(msg.match, mySide);
          bound.current = true;
        }
        if (spectator && !replay && msg.match.phase === "done") {
          still = true;
          setLanding(true);
          setM({ ...msg.match });
          setShowResult(true);
          return;
        }
        const t = since(msg.match);
        if (!liveBound && t !== null && (msg.match.phase === "countdown" || msg.match.phase === "live")) {
          liveBound = true;
          void live.bind(msg.match, mySide, t);
        }
        director.applyState(msg.match, s.serverNow());
        if (!replay && !feed && msg.match.chain?.slots && (msg.match.phase === "countdown" || msg.match.phase === "live")) feed = new RollupFeed(msg.match.chain, onRollup);
        if (msg.match.phase === "countdown" || msg.match.phase === "live") music.play("match");
        if (prevPhase !== "live" && msg.match.phase === "live") sfx.whistle();
        setM({ ...msg.match });
      } else if (msg.type === "tick" && cur.current) {
        if (feed?.healthy()) return; // reading the rollup directly
        applyTick(msg);
      } else if (msg.type === "result" && cur.current && !still) {
        cur.current.result = msg.result;
        cur.current.escrow = msg.escrow;
        cur.current.phase = "done";
        director.finish(msg.result);
        setM({ ...cur.current });
        // the result is sent again once a stake settles on-chain; only the first one ends the match
        if (!ended) {
          ended = true;
          music.stop(0.4);
          const t = since(cur.current);
          if (t !== null) live.finish(msg.result, t);
          fallback = window.setTimeout(() => setShowResult(true), RESULT_FALLBACK_MS);
        }
      } else if (msg.type === "event") {
        if (msg.kind === "joined") onToast("Your rival has joined! Get ready…");
        if (msg.kind === "void") onToast("Match called off on-chain before kick-off. Nothing was lost.");
      } else if (msg.type === "error") {
        onToast(msg.message);
      }
    });
    sock.current = s;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      // the booth reacts within a frame
      const c0 = cur.current;
      const ct = c0 && since(c0);
      if (ct !== null && ct !== undefined) live.update(ct);
      if (t - last > 90) {
        last = t;
        const sn = s.serverNow();
        setNow(sn);
        if (feed) {
          const f = feed;
          setRollup((p) => (p && p.ticks === f.ticks && p.direct === f.healthy() ? p : { ticks: f.ticks, direct: f.healthy() }));
        }
        const c = cur.current;
        if (c) {
          director.clock(c, sn);
          if (c.phase === "live" && c.endAt) {
            const last10 = Math.min(1, Math.max(0, (12000 - (c.endAt - sn)) / 4000));
            music.set(Math.max(0.3 + Math.abs(c.rope) * 0.4, last10), last10);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(resultTimer);
      clearTimeout(fallback);
      offParty();
      s.close();
      feed?.close();
      live.stop();
      booth.current = null;
      director.onLine = null;
    };
  }, [id, director, mySide, onToast, replay, spectator]);

  // victory or defeat sting as the party starts, then back to the relaxed loop with the results
  const winner = m?.result?.winner;
  useEffect(() => {
    if (partying && winner) music.sting(winner === "draw" ? "draw" : winner === mySide ? "win" : "lose");
  }, [partying, winner, mySide]);
  useEffect(() => {
    if (!showResult) return;
    music.play("menu");
    // the results card is the end of the broadcast
    booth.current?.stop();
  }, [showResult]);
  // draw the share card now, so it's ready the moment X asks for it
  useEffect(() => {
    if (winner) new Image().src = apiUrl(`/api/card/${id}.jpg`);
  }, [winner, id]);

  // matches are played sideways on phones; the waiting room and a shared card's landing stay upright
  const inScene = !!m && m.phase !== "lobby" && m.phase !== "void" && !landing;
  useEffect(() => {
    layout.setWantLand(inScene);
    return () => layout.setWantLand(false);
  }, [inScene]);

  const strangersLobby = m?.phase === "lobby" && !knowsMatch(id);
  useEffect(() => {
    if (strangersLobby) onJoinInstead();
  }, [strangersLobby, onJoinInstead]);

  // countdown beeps
  const toStart = m?.phase === "countdown" && m.startAt ? m.startAt - now : null;
  const countNum = toStart !== null && toStart <= 3000 && toStart > 0 ? Math.ceil(toStart / 1000) : null;
  const lastBeep = useRef<number | null>(null);
  useEffect(() => {
    if (countNum && countNum !== lastBeep.current) {
      lastBeep.current = countNum;
      sfx.beep(false);
    }
  }, [countNum]);

  // A shared link's card needs nothing but the match id, so it shows at once; the names follow when the arena
  // connects. It sits first in both renders below, so it stays put (no second entrance) once the match arrives.
  const linkCard = !!fromLink && !replay && spectator && (!m || (m.phase === "done" && !!m.result));
  const cardFirst = (
    <AnimatePresence>
      {linkCard && <WatchCard key="link" id={id} m={m} r={m?.result ?? null} mySide={mySide} replay={false} onWatch={onWatch} onTry={onHome} />}
    </AnimatePresence>
  );
  if (!m)
    return (
      <>
        {cardFirst}
        {!linkCard && <div className="overlay-center"><div className="say">Connecting to the arena…</div></div>}
      </>
    );

  const other: Side = mySide === "A" ? "B" : "A";
  const mine = m.teams[mySide];
  const theirs = m.teams[other];
  const persona = theirs?.persona ? PERSONAS.find((p) => p.id === theirs.persona) : null;
  const u = mySide === "A" ? m.rope : -m.rope;
  const myPull = m.pulls[mySide === "A" ? 0 : 1];
  const theirPull = m.pulls[mySide === "A" ? 1 : 0];
  const remaining = m.phase === "live" && m.endAt ? Math.max(0, (m.endAt - now) / 1000) : m.phase === "done" ? 0 : 60;
  const showVs = m.phase === "countdown" && toStart !== null && toStart > 3000;
  const sinceStart = m.startAt && m.phase === "live" ? now - m.startAt : 99999;

  // PvP lobby: waiting for a rival
  if (m.phase === "lobby") {
    const link = `${location.origin}/c/${m.id}`;
    const pack = animalInfo(animalOf(m.teams[mySide]));
    const xText = encodeURIComponent(`I challenge you to Tug of Tails ${pack.emoji}🪢 My five ${pack.many} vs yours, live prices pull the rope.`);
    return (
      <div className="waiting-wrap">
      <motion.div className="waiting panel" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
        <h2>Challenge ready!</h2>
        <p style={{ margin: "8px 0 0", color: "#6b5443" }}>Send this link to a friend. The match starts the moment they lock in their five. Your picks stay hidden until then.</p>
        <div className="linkbox">
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <button className="btn small jade" onClick={() => navigator.clipboard?.writeText(link).then(() => onToast("Link copied!"))}>
            Copy
          </button>
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
          <a className="btn small sky" href={`https://x.com/intent/post?text=${xText}&url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">
            Post on X
          </a>
          <button className="btn small cream" onClick={onHome}>
            Home
          </button>
        </div>
        {needsRotate(lay) && <p className="turn-hint">Turn your phone sideways once you've shared the link. The match starts the moment they lock in.</p>}
        <p style={{ marginTop: 14, fontSize: 13, color: "#6b5443" }}>Waiting for your rival…</p>
      </motion.div>
      </div>
    );
  }

  if (inScene && needsRotate(lay)) return <RotateGate scene={m.phase === "live" ? "live" : m.phase === "done" ? "done" : "start"} onForce={() => layout.force(true)} onBack={onHome} />;

  return (
    <>
      {cardFirst}
      {/* HUD */}
      {(m.phase === "live" || m.phase === "countdown" || (m.phase === "done" && !partying && !showResult)) && !showVs && (
        <div className="hud-top">
          <TeamCard side="left" name={mine?.name ?? "You"} pull={myPull} ids={mine?.tokens ?? []} m={m} flash={flash} />
          <div className="clock">
            <div className={`time ${remaining <= 10 && m.phase === "live" ? "hot" : ""}`}>
              {Math.floor(Math.ceil(remaining) / 60)}:{String(Math.ceil(remaining) % 60).padStart(2, "0")}
            </div>
            <TugMeter u={u} />
          </div>
          <TeamCard side="right" name={theirs?.name ?? "Rival"} pull={theirPull} ids={theirs?.tokens ?? []} m={m} flash={flash} />
        </div>
      )}

      {/* VS screen */}
      <AnimatePresence>
        {showVs && (
          <motion.div className="overlay-center" key="vs" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.08 }} transition={{ duration: 0.25 }}>
            <div className="vs-wrap">
              <motion.div className="vs-team jade" initial={{ x: -260, rotate: -4 }} animate={{ x: 0, rotate: -2 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
                <div className="vname">{mine?.name ?? "You"}</div>
                <div className="taunt">Team Jade</div>
                <div className="vs-logos">
                  {(mine?.tokens ?? []).map((id, i) => (
                    <motion.img key={id} src={m.tokens[id]?.image} alt={m.tokens[id]?.symbol} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.15 + i * 0.07, type: "spring", stiffness: 400, damping: 14 }} />
                  ))}
                </div>
              </motion.div>
              <motion.div className="vs-mark" initial={{ scale: 3, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: -8 }} transition={{ delay: 0.25, type: "spring", stiffness: 300, damping: 12 }}>
                VS
              </motion.div>
              <motion.div className="vs-team ember" initial={{ x: 260, rotate: 4 }} animate={{ x: 0, rotate: 2 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
                <div className="vname">{theirs?.name ?? "Rival"}</div>
                <div className="taunt">{persona ? `“${persona.taunt}”` : "Team Ember"}</div>
                <div className="vs-logos">
                  {(theirs?.tokens ?? []).map((id, i) => (
                    <motion.img key={id} src={m.tokens[id]?.image} alt={m.tokens[id]?.symbol} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.15 + i * 0.07, type: "spring", stiffness: 400, damping: 14 }} />
                  ))}
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* countdown */}
      <AnimatePresence mode="popLayout">
        {countNum && (
          <motion.div key={`c${countNum}`} className="overlay-center" initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 16 }}>
            <div className="count">{countNum}</div>
          </motion.div>
        )}
        {m.phase === "live" && sinceStart < 900 && (
          <motion.div key="pull" className="overlay-center" initial={{ scale: 2.4, opacity: 0, rotate: -12 }} animate={{ scale: 1, opacity: 1, rotate: -6 }} exit={{ scale: 1.6, opacity: 0 }} transition={{ type: "spring", stiffness: 300, damping: 14 }}>
            <div className="count pull">PULL!</div>
          </motion.div>
        )}
        {m.phase === "done" && m.result?.reason === "ko" && !partying && !showResult && (
          <motion.div key="ko" className="overlay-center" initial={{ scale: 3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 1.5, opacity: 0 }} transition={{ delay: 0.3, type: "spring", stiffness: 260, damping: 12 }}>
            <div className="banner-ko">KO!</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* the rival's team is being drawn on-chain */}
      <AnimatePresence>{m.phase === "drafting" && <Drafting key="drafting" m={m} persona={persona ?? null} />}</AnimatePresence>

      {/* Rick and Val's words, karaoke style */}
      {!showResult && <Captions />}

      {/* commentary */}
      {m.phase !== "done" || !showResult ? (
        <div className="commentary">
          <AnimatePresence mode="popLayout">
            {line && !showVs && !speaking() && (
              <motion.div key={line.id} className={`say ${line.tone}`} initial={{ y: 30, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -20, opacity: 0 }} transition={{ type: "spring", stiffness: 400, damping: 22 }}>
                {line.text}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : null}

      {/* enjoy the celebration; tap to skip ahead */}
      {m.phase === "done" && partying && !showResult && (
        <button className="skip-party" onClick={() => setShowResult(true)}>
          <motion.span className="chip" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.2 }}>
            Tap for results
          </motion.span>
        </button>
      )}

      {/* result */}
      <AnimatePresence>
        {showResult &&
          m.result &&
          !linkCard &&
          (spectator ? (
            <WatchCard key="watch" id={m.id} m={m} r={m.result} mySide={mySide} replay={!!replay} onWatch={onWatch} onTry={onHome} />
          ) : (
            <ResultCard m={m} r={m.result} mySide={mySide} spectator={spectator} replay={!!replay} onHome={onHome} onPlay={onPlay} onWatch={onWatch} onRematch={onRematch} />
          ))}
      </AnimatePresence>

      {m.phase === "void" && (
        <div className="waiting-wrap">
        <div className="waiting panel">
          <h2>Match void</h2>
          <p style={{ color: "#6b5443" }}>This match was called off on-chain before kick-off (a live price or the rollup didn't answer in time), so it didn't count. Any stake is refunded.</p>
          <button className="btn" onClick={onHome}>
            Back home
          </button>
        </div>
        </div>
      )}
      <div className="corner">
        <OnChainBadge m={m} rollup={rollup} />
      </div>
    </>
  );
}

/** Signed pull with one decimal; tiny values read as a plain 0.0. */
function pullText(v: number) {
  const r = Math.round(v * 10) / 10;
  return r === 0 ? "0.0" : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
}
const pullClass = (v: number) => (Math.abs(v) < 0.05 ? "" : v > 0 ? "up" : "down");

function TeamCard({ side, name, pull, ids, m, flash }: { side: "left" | "right"; name: string; pull: number; ids: string[]; m: MatchView; flash: Record<string, "up" | "down"> }) {
  return (
    <div className={`team-card ${side}`}>
      <div className="tname">
        {side === "left" && <span className="team-dot" style={{ background: "var(--jade)" }} />}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
        {side === "right" && <span className="team-dot" style={{ background: "var(--ember)" }} />}
        <span className={`pull num ${pullClass(pull)}`} title="Team pull: each token's move divided by its usual one-minute move">
          {pullText(pull)}
        </span>
      </div>
      <div className="mini-row">
        {ids.map((id) => {
          const t = m.tokens[id];
          const move = m.baseline[id] && m.prices[id] ? m.prices[id] / m.baseline[id] - 1 : 0;
          return (
            <span key={id} className={`mini ${flash[id] ? `flash-${flash[id]}` : ""}`}>
              <TokenImg src={t?.image ?? ""} size={20} />
              <span>{t?.symbol}</span>
              <span className={move > 0 ? "up" : move < 0 ? "down" : ""}>{m.phase === "countdown" ? "" : fmtPct(move)}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function TugMeter({ u }: { u: number }) {
  const x = 50 - u * 41; // knot moves toward the winning side (left = you)
  return (
    <div className="tugmeter" aria-label="Rope position">
      <div className="mudL" />
      <div className="mudR" />
      <div className="fill" style={u >= 0 ? { left: `${x}%`, right: "50%", background: "rgba(25,195,177,.55)" } : { left: "50%", right: `${100 - x}%`, background: "rgba(255,106,77,.55)" }} />
      <div className="center" />
      <div className="knot" style={{ left: `${x}%`, transition: "left .25s ease" }} />
    </div>
  );
}

interface ResultProps {
  m: MatchView;
  r: MatchResult;
  mySide: Side;
  spectator: boolean;
  /** This card closes a replay. */
  replay: boolean;
  onHome: () => void;
  onPlay: () => void;
  onWatch: () => void;
  onRematch: (m: MatchView, same: boolean) => void;
}

/** A play triangle that renders the same everywhere (the ▶ character turns into an emoji on some phones). */
const PlayIcon = () => (
  <svg width="20" height="22" viewBox="0 0 20 22" aria-hidden>
    <path d="M3 2.5v17l14.5-8.5z" fill="currentColor" stroke="var(--ink)" strokeWidth="2.6" strokeLinejoin="round" />
  </svg>
);
const ReplayIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
    <path d="M4.5 3.5v4.2h4.2" />
  </svg>
);
const Crown = () => (
  <svg className="watch-crown" viewBox="0 0 48 38" aria-label="Winner">
    <path d="M5 31 3 9l11 9 10-14 10 14 11-9-2 22z" fill="var(--gold)" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
    <path d="M6 31h36" stroke="var(--gold-deep)" strokeWidth="3" />
    <circle cx="24" cy="21" r="3" fill="var(--ember)" stroke="var(--ink)" strokeWidth="2" />
  </svg>
);

/**
 * What a visitor from a shared card sees: the very card they tapped on X (the server draws it for every finished
 * match), framed, with two choices across its bottom edge: watch the match, or try the game. Nothing plays until
 * they tap Replay, which also lets phones play sound. If the card can't load, a drawn one stands in.
 */
function WatchCard({ id, m, r, mySide, replay, onWatch, onTry }: { id: string; m: MatchView | null; r: MatchResult | null; mySide: Side; replay: boolean; onWatch: () => void; onTry: () => void }) {
  const [art, setArt] = useState<"loading" | "ready" | "failed">("loading");
  const names = { A: m?.teams.A?.name ?? "Jade", B: m?.teams.B?.name ?? "Ember" };
  const alt = !r ? "A finished match on Tug of Tails" : r.winner === "draw" ? `${names.A} and ${names.B} drew on Tug of Tails` : `${names[r.winner]} dragged ${names[r.winner === "A" ? "B" : "A"]} into the mud on Tug of Tails`;
  // phones watch the replay sideways, like any match: the tap turns the page for them, no "turn your phone" stop
  const watchSideways = () => {
    if (layout.get().touch) layout.force(true);
    onWatch();
  };
  const watch = (
    <button key="watch" className={`btn ${replay ? "cream" : "gold"}`} onClick={watchSideways}>
      {replay ? <ReplayIcon /> : <PlayIcon />}
      Replay
    </button>
  );
  const tryIt = (
    <button key="try" className="btn" onClick={onTry}>
      Try it yourself
    </button>
  );
  return (
    <motion.div className="watch-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
      <motion.div className="watch" initial={{ y: 60, scale: 0.92 }} animate={{ y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 240, damping: 20 }}>
        <div className={`watch-frame ${art}`}>
          {art !== "failed" ? (
            <img src={apiUrl(`/api/card/${id}.jpg`)} alt={alt} onLoad={() => setArt("ready")} onError={() => setArt("failed")} />
          ) : m && r ? (
            <DrawnCard m={m} r={r} mySide={mySide} />
          ) : (
            <div className="drawn-card">
              <Logo size={110} />
            </div>
          )}
        </div>
        {/* before the replay, watching comes first; after it, trying the game does */}
        <div className="watch-actions">{replay ? [tryIt, watch] : [watch, tryIt]}</div>
      </motion.div>
    </motion.div>
  );
}

/** The stand-in when the card image can't load: the logo, both teams and the winner's crown. */
function DrawnCard({ m, r, mySide }: { m: MatchView; r: MatchResult; mySide: Side }) {
  const other: Side = mySide === "A" ? "B" : "A";
  const team = (side: Side, tone: "jade" | "ember") => (
    <div className={`vs-team ${tone}`}>
      <div className="vname">{m.teams[side]?.name ?? (tone === "jade" ? "Jade" : "Ember")}</div>
      {r.winner === side && <Crown />}
    </div>
  );
  return (
    <div className="drawn-card">
      <Logo size="var(--watch-logo)" />
      <div className="watch-vs">
        {team(mySide, "jade")}
        <div className="vs-mark">VS</div>
        {team(other, "ember")}
      </div>
    </div>
  );
}

function ResultCard({ m, r, mySide, spectator, replay, onHome, onPlay, onWatch, onRematch }: ResultProps) {
  const won = r.winner === mySide;
  const draw = r.winner === "draw";
  const other: Side = mySide === "A" ? "B" : "A";
  const secs = Math.round(r.durationMs / 1000);
  const rows = (side: Side) => r.perToken.filter((p) => p.side === side);
  const mineName = m.teams[mySide]?.name ?? "You";
  const theirName = m.teams[other]?.name ?? "Rival";
  const minePack = animalInfo(animalOf(m.teams[mySide]));
  const shareText = useMemo(() => {
    const how = r.reason === "ko" ? ` (KO in ${secs}s)` : "";
    const tag = `on Tug of Tails ${minePack.emoji}🪢`;
    const s = spectator
      ? draw ? `${mineName} and ${theirName} drew ${tag}` : `${won ? mineName : theirName} dragged ${won ? theirName : mineName} into the mud${how} ${tag}`
      : draw ? `The rope snapped! Draw vs ${theirName} ${tag}` : won ? `My ${minePack.many} dragged ${theirName} into the mud${how} ${tag}` : `${theirName} dragged my ${minePack.many} into the mud ${tag} Rematch incoming.`;
    return encodeURIComponent(s);
  }, [draw, won, spectator, mineName, theirName, r.reason, secs, minePack]);
  const settle = m.escrow?.settleTx;

  return (
    <motion.div className="result panel" initial={{ y: 120, opacity: 0, scale: 0.9 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 220, damping: 20 }} style={{ x: "-50%", translateY: "-50%" }}>
      <h1 className={draw ? "draw" : won ? "win" : "lose"}>{draw ? "DRAW!" : won ? (r.reason === "ko" ? "KNOCKOUT!" : "VICTORY!") : "MUD BATH!"}</h1>
      <div className="sub">
        {draw ? "The rope snapped. Nobody got muddy." : won ? `${mineName} beat ${theirName}` : `${theirName} beat ${mineName}`} · {r.reason === "ko" ? `KO at ${secs}s` : `by ${Math.abs(r.D).toFixed(1)} pull`}
        {m.escrow && m.escrow.stakeLamports > 0 && (
          <>
            {" "}
            · {draw ? "stakes refunded" : won ? `won the ${((m.escrow.stakeLamports * 2) / 1e9).toFixed(2)} SOL pot` : `lost ${(m.escrow.stakeLamports / 1e9).toFixed(2)} SOL`}
          </>
        )}
        {m.chain && (
          <>
            {" · "}
            {m.chain.txs.finalize ? (
              <a className="onchain-link" href={explorerTx(m.chain.txs.finalize)} target="_blank" rel="noreferrer">
                settled on Solana ✓
              </a>
            ) : (
              <span className="onchain-link">settling on Solana…</span>
            )}
          </>
        )}
      </div>
      <div className="breakdown">
        {([mySide, other] as Side[]).map((side, k) => (
          <div key={side} className={`bd-col ${k === 0 ? "jade" : "ember"}`}>
            <h3>
              <span>{k === 0 ? mineName : theirName}</span>
              <span>{pullText(r.pulls[side === "A" ? 0 : 1])}</span>
            </h3>
            {rows(side).map((p) => {
              const t = m.tokens[p.id];
              return (
                <div key={p.id} className={`bd-row ${r.mvp === p.id ? "mvp" : ""}`}>
                  <TokenImg src={t?.image ?? ""} size={24} />
                  <div>
                    {t?.symbol}
                    {r.mvp === p.id && <span className="crown">MVP</span>}
                    <div className="px num">
                      {fmtPrice(p.start)} → {fmtPrice(p.end)} · usual wiggle {(p.sigma1m * 100).toFixed(2)}%
                    </div>
                  </div>
                  <span className={`num ${p.move > 0 ? "up" : p.move < 0 ? "down" : ""}`}>{fmtPct(p.move)}</span>
                  <span className={`pz num ${pullClass(p.z)}`}>{pullText(p.z)}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="actions">
        {spectator ? (
          <button className="btn" onClick={onPlay}>
            Play your own
          </button>
        ) : (
          <button className="btn" onClick={() => onRematch(m, true)}>
            Rematch
          </button>
        )}
        {m.mode === "cpu" && !spectator && (
          <button className="btn jade" onClick={() => onRematch(m, false)}>
            New opponent
          </button>
        )}
        {replay && (
          <button className="btn jade" onClick={onWatch}>
            Watch again
          </button>
        )}
        <a className="btn sky" href={`https://x.com/intent/post?text=${shareText}&url=${encodeURIComponent(`${location.origin}/s/${m.id}`)}`} target="_blank" rel="noreferrer">
          Share on X
        </a>
        <button className="btn cream" onClick={onHome}>
          Home
        </button>
      </div>
      <div className="proof">
        {m.chain && <ChainProof m={m} />}
        {!m.chain && settle && (
          <>
            Settled on Solana ✓{" "}
            <a href={`https://explorer.solana.com/tx/${settle}?cluster=devnet`} target="_blank" rel="noreferrer">
              view transaction
            </a>
            {" · "}
          </>
        )}
        Result hash {r.resultHash.slice(0, 16)}… ·{" "}
        <a href={apiUrl(`/api/match/${m.id}/log`)} target="_blank" rel="noreferrer">
          verify the price log
        </a>
      </div>
    </motion.div>
  );
}

/** While MagicBlock VRF draws the CPU's team (or a challenge's sealed picks are revealed). */
function Drafting({ m, persona }: { m: MatchView; persona: Persona | null }) {
  const txs = m.chain?.txs ?? {};
  const pool = m.chain?.pool?.length ?? 0;
  const rex = persona?.id === "rando-rex";
  const steps =
    m.mode === "cpu"
      ? [
          { done: !!txs.create, text: "Match created on Solana" },
          { done: !!txs.vrf, text: "Handed to a MagicBlock rollup" },
          { done: false, text: rex ? `VRF picks five of all ${pool || "the"} coins` : `VRF drafts five of ${persona?.name ?? "the CPU"}'s top ${pool || 8}` },
        ]
      : [
          { done: true, text: "Both teams locked in" },
          { done: !!txs.reveal, text: "Sealed picks opened on Solana" },
          { done: false, text: "Handing the match to a MagicBlock rollup" },
        ];
  return (
    <motion.div className="overlay-center drafting-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.05 }}>
      <motion.div className="drafting panel" initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 22 }}>
        <h2>{m.mode === "cpu" ? `${persona?.name ?? "Your rival"} is drafting…` : "Setting up the match…"}</h2>
        {m.mode === "cpu" && persona && <p className="taunt">“{persona.taunt}”</p>}
        <ul className="steps">
          {steps.map((st) => (
            <li key={st.text} className={st.done ? "done" : "wait"}>
              <span className="mark">{st.done ? "✓" : <span className="spin" />}</span>
              {st.text}
            </li>
          ))}
        </ul>
        <p className="fine">Then a crank referees every pull on-chain, from live oracle prices.</p>
      </motion.div>
    </motion.div>
  );
}

/** Where to check the match on-chain: Solana devnet and the MagicBlock rollup. */
function ChainProof({ m }: { m: MatchView }) {
  const c = m.chain!;
  const tx = c.txs;
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
  return (
    <div className="chain-proof">
      Refereed on-chain by <b>MagicBlock</b>
      {c.ticks ? ` in ${c.ticks} crank ticks` : ""} · {link(explorerAccount(c.match), "match account")}
      {tx.vrf && <> · {link(explorerTx(tx.vrf, c.rpc), "VRF draft")}</>}
      {tx.reveal && <> · {link(explorerTx(tx.reveal), "sealed picks revealed")}</>}
      {tx.kickoff && <> · {link(explorerTx(tx.kickoff, c.rpc), "kick-off")}</>}
      {tx.settle && <> · {link(explorerTx(tx.settle, c.rpc), "committed to Solana")}</>}
      {tx.finalize ? <> · {link(explorerTx(tx.finalize), "final result on Solana ✓")}</> : c.committed ? null : <> · settling on Solana…</>}
    </div>
  );
}
