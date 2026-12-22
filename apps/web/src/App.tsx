import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { ANIMALS, animalInfo, animalOf, type Animal, type MatchView } from "@tug/shared";
import { DevArena } from "./DevArena";
import { FaceLab } from "./FaceLab";
import { MusicLab } from "./MusicLab";
import { AnimalLab } from "./AnimalLab";
import { Director } from "./game/director";
import { sfx } from "./game/audio";
import { music } from "./game/music";
import { Home } from "./screens/Home";
import { Draft } from "./screens/Draft";
import { MatchScreen } from "./screens/Match";
import { HowItWorks } from "./screens/HowItWorks";
import { RotateGate } from "./components/RotateGate";
import { SoundButton } from "./components/SoundButton";
import { MicButton } from "./components/MicButton";
import { warmCommentary } from "./commentary/live";
import { layout, needsRotate, useLayout } from "./lib/layout";
import { BACKUP_LINEUP } from "./lib/backup";
import { useRoster, knowsMatch, sideFor, setSideFor, setPicksFor, soundMode, lastAnimal, setLastAnimal } from "./lib/store";
import { ensureTeamNumber, team as teamNow, useTeam } from "./lib/team";
import { Settings, SettingsButton } from "./components/Settings";
import { PhoneMenu } from "./components/PhoneMenu";
import { api } from "./net/api";
import { StakePanel, useStaking } from "./solana/StakePanel";
import { useFaucet, WalletButton, WalletPicker } from "./solana/Wallet";

type Route = { name: "home" } | { name: "play" } | { name: "challenge" } | { name: "stake" } | { name: "join"; id: string } | { name: "match"; id: string; /** from a shared link: whose side to watch from */ side?: "A" | "B"; replay?: boolean; asPlayer?: boolean; /** counts "Watch again", so each replay starts fresh */ run?: number };

function parse(path: string): Route {
  const m = /^\/(m|c)\/([A-Za-z0-9]{6,20})/.exec(path);
  const q = new URLSearchParams(path.split("?")[1]);
  const side = q.get("side");
  if (m) return m[1] === "m" ? { name: "match", id: m[2], side: side === "A" || side === "B" ? side : undefined, replay: q.has("replay"), asPlayer: q.has("player"), run: Number(q.get("run")) || 0 } : { name: "join", id: m[2] };
  if (path.startsWith("/play")) return { name: "play" };
  if (path.startsWith("/challenge")) return { name: "challenge" };
  if (path.startsWith("/stake")) return { name: "stake" };
  return { name: "home" };
}

export function App() {
  const dev = new URLSearchParams(location.search).get("dev");
  if (dev === "faces") return <FaceLab />;
  if (dev === "arena") return <DevArena />;
  if (dev === "music") return <MusicLab />;
  if (dev === "animals") return <AnimalLab />;
  return <Game />;
}

/** The homepage's tug: two different animals, a new pair each visit. */
const HOME_PAIR = (() => {
  const ids = ANIMALS.map((a) => a.id);
  const left = ids.splice(Math.floor(Math.random() * ids.length), 1)[0];
  return { left, right: ids[Math.floor(Math.random() * ids.length)] };
})();

/** Whose side a match is shown from: your own, or the one a shared link asked for (the winner's). */
const matchSide = (r: Extract<Route, { name: "match" }>) => (knowsMatch(r.id) ? sideFor(r.id) : (r.side ?? "A"));

/**
 * Who sees a finished match as a visitor (the X card with Replay and Try it yourself): anyone who didn't play it, and
 * anyone at all who follows a shared link (it carries `side=`, a player's own match page doesn't), the player too.
 * "Watch again" replays carry `side=` as well, but they're replays: the player keeps their own result card.
 */
const watching = (r: Extract<Route, { name: "match" }>) => !r.asPlayer && (!knowsMatch(r.id) || (r.side !== undefined && !r.replay));

const isDraft = (r: Route) => r.name === "play" || r.name === "challenge" || r.name === "join" || r.name === "stake";

function Game() {
  const lay = useLayout();
  const [route, setRoute] = useState<Route>(() => parse(location.pathname + location.search));
  const drafting = isDraft(route);
  const director = useMemo(() => new Director(), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const roster = useRoster(drafting ? 30_000 : 0);
  const [picks, setPicks] = useState<string[]>([]);
  /** The team's animal for this draft: null until the player picks it, the first step of every draft. */
  const [animal, setAnimal] = useState<Animal | null>(null);
  /** A PvP rematch goes back to the draft with its team and animal already chosen. */
  const keepAnimal = useRef(false);
  const routeNow = useRef(route);
  routeNow.current = route;
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [how, setHow] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const myTeam = useTeam();
  const [walletOpen, setWalletOpen] = useState(false);
  const [challenge, setChallenge] = useState<MatchView | null>(null);
  /** Waiting for an upright phone to be turned before a match is created. */
  const [gate, setGate] = useState<{ done: (ok: boolean) => void } | null>(null);
  const staking = useStaking();

  /** Arriving at a draft from elsewhere starts at the animal step (in the same render, so nothing flashes). */
  const enter = useCallback((next: Route) => {
    if (isDraft(next) && !isDraft(routeNow.current)) {
      if (!keepAnimal.current) setAnimal(null);
      keepAnimal.current = false;
    }
    setRoute(next);
  }, []);
  const nav = useCallback(
    (path: string) => {
      history.pushState(null, "", path);
      enter(parse(path));
    },
    [enter],
  );
  useEffect(() => {
    const f = () => enter(parse(location.pathname + location.search));
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, [enter]);

  const showToast = useCallback((s: string) => {
    setToast(s);
    window.setTimeout(() => setToast((t) => (t === s ? null : t)), 3800);
  }, []);
  useEffect(() => {
    const f = (e: Event) => showToast(String((e as CustomEvent).detail));
    window.addEventListener("tot:toast", f);
    return () => window.removeEventListener("tot:toast", f);
  }, [showToast]);
  const { drip } = useFaucet(staking, showToast);

  // a new player's "Team N", from the server
  useEffect(() => {
    void ensureTeamNumber();
  }, []);

  // mount the arena once
  useEffect(() => {
    director.mount(svgRef.current!);
    const off = director.engine.on((e) => {
      if (e.kind === "heave") sfx.heave(e.strength ?? 0.5);
      else if (e.kind === "slip") sfx.slip(e.strength ?? 0.5);
      else if (e.kind === "splash") sfx.splash();
      else if (e.kind === "whistle") sfx.whistle();
      else if (e.kind === "snap") sfx.snap();
      else if (e.kind === "thud") sfx.thud();
      else if (e.kind === "cheer") sfx.cheer();
      else if (e.kind === "dive") sfx.dive();
    });
    music.setEnabled(soundMode() === "on");
    // browsers keep audio off until the player touches the page
    const unlock = () => sfx.unlock();
    const gestures = ["pointerdown", "pointerup", "keydown"] as const;
    for (const g of gestures) window.addEventListener(g, unlock);
    return () => {
      off();
      for (const g of gestures) window.removeEventListener(g, unlock);
      director.engine.destroy();
    };
  }, [director]);

  // frame the arena for the screen shape
  useEffect(() => {
    const eng = director.engine;
    // short phones: stand the geckos lower, clear of the home buttons but above the corner ones
    const short = lay.mode === "portrait" && lay.h < 760;
    eng.setViewport(lay.w, lay.h, drafting ? 0.27 : short ? 0.86 : 0.8);
    eng.setPhone(lay.mode !== "desktop");
    if (!drafting) return eng.setCameraHint(null);
    if (lay.mode === "portrait") return eng.setCameraHint({ focus: -480, zoom: 1 });
    // centre your team in the space the draft panel leaves free
    const panel = lay.mode === "land" ? 0.56 : Math.min(0.62, 628 / lay.w);
    const visible = Math.min(1920, (1080 * lay.w) / lay.h);
    const free = (1920 - visible) / 2 + ((1 - panel) / 2) * visible;
    const zoom = lay.mode === "land" ? 1.05 : 1.2;
    eng.setCameraHint({ focus: -524 + (960 - free) / zoom, zoom });
  }, [director, lay, drafting]);

  // who stands in the arena on each screen
  useEffect(() => {
    if (route.name === "match") {
      sfx.crowd(0.45);
      return; // the match screen takes over
    }
    music.play("menu");
    sfx.crowd(route.name === "home" ? 0.25 : 0.18);
    if (route.name === "home") {
      // the homepage always has a tug on, two different animals, even before (or without) the live roster
      const ten = roster.length >= 10 ? roster : BACKUP_LINEUP;
      director.setLineup(ten.slice(0, 5), ten.slice(5, 10), "idle", HOME_PAIR);
      director.engine.setAttract(true); // both teams hold the rope and tug back and forth
    } else {
      // your team appears on the left as you pick, as the animal you chose
      director.setLineup(picks.flatMap((id) => roster.find((t) => t.id === id) ?? []), [], "idle", { left: animal ?? lastAnimal() ?? "gecko", right: "gecko" });
    }
  }, [route, roster, picks, director, animal]);

  /** Phones: matches only start once the screen is sideways, so nobody misses the first pull. */
  const ensureLandscape = useCallback(
    () => new Promise<boolean>((resolve) => (needsRotate(layout.get()) ? setGate({ done: resolve }) : resolve(true))),
    [],
  );
  const closeGate = useCallback(
    (ok: boolean) => {
      gate?.done(ok);
      setGate(null);
    },
    [gate],
  );
  useEffect(() => {
    if (gate && !needsRotate(lay)) closeGate(true);
  }, [gate, lay, closeGate]);

  // Rick and Val's everyday lines download while the player drafts, so the first match is ready to talk
  useEffect(() => {
    if (route.name === "play" || route.name === "match") warmCommentary();
  }, [route.name]);

  // challenge landing: decide join vs. watch
  useEffect(() => {
    if (route.name !== "join") return;
    setChallenge(null);
    api
      .match(route.id)
      .then(({ match }) => {
        const mine = localStorage.getItem(`tot:side:${match.id}`);
        if (mine || match.teams.B || match.phase !== "lobby") nav(`/m/${match.id}`);
        else setChallenge(match);
      })
      .catch(() => {
        showToast("That challenge link has expired.");
        nav("/");
      });
  }, [route, nav, showToast]);

  const lock = async (team: string[], name: string, mode: "cpu" | "pvp") => {
    if (mode === "cpu" && !(await ensureLandscape())) return;
    setBusy(true);
    sfx.lockIn();
    try {
      const { match } = await api.create({ mode, team, name, animal: animal ?? "gecko" });
      if (!match) throw new Error("Could not create the match");
      setSideFor(match.id, "A");
      setPicksFor(match.id, team);
      nav(`/m/${match.id}`);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const join = async (team: string[], name: string) => {
    if (!challenge || !(await ensureLandscape())) return;
    setBusy(true);
    sfx.lockIn();
    try {
      const { match } = await api.join(challenge.id, { team, name, animal: animal ?? "gecko" });
      if (!match) throw new Error("Could not join");
      setSideFor(match.id, "B");
      nav(`/m/${match.id}`);
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rematch = async (m: MatchView, same: boolean) => {
    const side = sideFor(m.id);
    const team = m.teams[side]?.tokens ?? picks;
    const mine = animalOf(m.teams[side]);
    try {
      if (m.mode === "pvp") {
        setPicks(team);
        keepAnimal.current = true;
        setAnimal(mine);
        nav("/challenge");
        return;
      }
      const { match } = await api.create({ mode: "cpu", team, name: teamNow().name, animal: mine, persona: same ? m.teams.B?.persona : null });
      if (!match) return;
      setSideFor(match.id, "A");
      nav(`/m/${match.id}`);
    } catch (e) {
      showToast((e as Error).message);
    }
  };

  const stake = async (team: string[], name: string) => {
    if (!staking.connected) return setWalletOpen(true);
    if (!staking.ready) return void drip();
    if (!(await ensureLandscape())) return;
    setBusy(true);
    try {
      const id = await staking.play(team, name, animal ?? "gecko");
      if (id) {
        setSideFor(id, "A");
        nav(`/m/${id}`);
      }
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const stakeCta = !staking.enabled ? "Staking is offline" : !staking.connected ? "Connect wallet" : !staking.ready ? "Get devnet SOL" : `Stake ${staking.stakeSol} SOL & pull`;

  const joinInstead = useCallback(() => {
    if (route.name === "match") nav(`/c/${route.id}`);
  }, [route, nav]);

  const walletButton = <WalletButton staking={staking} onConnect={() => setWalletOpen(true)} onPlay={route.name === "stake" ? undefined : () => nav("/stake")} onToast={showToast} />;
  // phones are tight on space: the wallet only appears once someone chooses to play for SOL
  const showWallet = lay.mode === "desktop" || route.name === "stake";

  const draftCommon = {
    roster,
    picks,
    setPicks: (p: string[]) => {
      if (p.length > picks.length) sfx.select();
      else sfx.unselect();
      setPicks(p);
    },
    busy,
    onBack: () => nav("/"),
    headerRight: showWallet ? walletButton : undefined,
    animal,
    teamName: myTeam.name,
    onEditTeam: () => setTeamOpen(true),
    lastAnimal: lastAnimal(),
    onAnimal: (a: Animal | null) => {
      if (a) {
        setLastAnimal(a);
        sfx.select();
      }
      setAnimal(a);
    },
  };
  const pack = animalInfo(animal ?? lastAnimal() ?? "gecko");

  return (
    <>
      <div className="stage">
        <svg ref={svgRef} />
      </div>
      <div className="ui" data-screen={drafting ? "draft" : route.name}>
        <AnimatePresence mode="wait">
          {route.name === "home" && (
            <Home key="home" onPlay={() => nav("/play")} onChallenge={() => nav("/challenge")} onStaked={() => nav("/stake")} onHow={() => setHow(true)} stakingEnabled={staking.enabled} />
          )}
          {route.name === "play" && (
            <Draft
              key="play"
              {...draftCommon}
              title="Pick your five"
              subtitle={<>Each token becomes a {pack.one} on your team. A CPU rival drafts its own five, and live prices pull the rope for 60 seconds.</>}
              cta="Lock in & pull!"
              onLock={(team, name) => lock(team, name, "cpu")}
            />
          )}
          {route.name === "challenge" && (
            <Draft
              key="challenge"
              {...draftCommon}
              title="Build your challenge"
              subtitle={<>Lock in five tokens and get a link for a friend. Your picks stay hidden until they lock in theirs.</>}
              cta="Create challenge link"
              ctaClass="jade"
              onLock={(team, name) => lock(team, name, "pvp")}
            />
          )}
          {route.name === "join" && challenge && (
            <Draft
              key="join"
              {...draftCommon}
              title="You've been challenged!"
              subtitle={<><b>{challenge.teams.A.name}</b> picked five tokens in secret. Pick yours. The match starts the moment you lock in.</>}
              cta="Accept & pull!"
              ctaClass="ember"
              onLock={(team, name) => join(team, name)}
            />
          )}
          {route.name === "stake" && (
            <Draft
              key="stake"
              {...draftCommon}
              title="Play for SOL"
              subtitle={<>Stake devnet SOL against the house. Your stake goes into an on-chain escrow account, and the winner takes both stakes.</>}
              cta={stakeCta}
              ctaClass="gold"
              extra={<StakePanel staking={staking} onToast={showToast} />}
              onLock={stake}
            />
          )}
          {route.name === "match" && (
            <MatchScreen key={route.id + (route.replay ? `:replay:${route.run ?? 0}` : "")} id={route.id} director={director} mySide={matchSide(route)} spectator={watching(route)} fromLink={route.side !== undefined && !route.replay} replay={route.replay} onHome={() => nav("/")} onPlay={() => nav("/play")} onWatch={() => nav(`/m/${route.id}?replay=1&side=${matchSide(route)}&run=${(route.run ?? 0) + 1}`)} onRematch={rematch} onJoinInstead={joinInstead} onToast={showToast} />
          )}
        </AnimatePresence>

        {route.name === "home" && showWallet && <div className="corner topright">{walletButton}</div>}
        {lay.mode === "desktop" ? (
          <div className="corner left">
            <SoundButton />
            <MicButton />
            <SettingsButton onClick={() => setTeamOpen(true)} />
          </div>
        ) : (
          // phones keep the screen clean: one menu button, top right
          <div className="corner menu">
            <PhoneMenu onTeam={() => setTeamOpen(true)} />
          </div>
        )}
        {how && <HowItWorks onClose={() => setHow(false)} programId={staking.programId} />}
        {teamOpen && <Settings onClose={() => setTeamOpen(false)} />}
        {walletOpen && <WalletPicker touch={lay.touch} onClose={() => setWalletOpen(false)} />}
        <AnimatePresence>
          {gate && (
            <RotateGate
              key="gate"
              onForce={() => {
                layout.force(true);
                closeGate(true);
              }}
              onBack={() => closeGate(false)}
            />
          )}
        </AnimatePresence>
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
      <div className="grain" />
    </>
  );
}
