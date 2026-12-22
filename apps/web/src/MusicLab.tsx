// Dev: hear the three soundtrack styles side by side. Open with ?dev=music
import { useState } from "react";
import { music, STYLES, type Sting } from "./game/music";
import { sfx } from "./game/audio";

type Mode = "menu" | "match" | "final";

export function MusicLab() {
  const [on, setOn] = useState<{ id: string; mode: Mode } | null>(null);
  const start = (id: string, mode: Mode) => {
    sfx.unlock();
    music.stop(0.05);
    music.setStyle(id);
    music.play(mode === "menu" ? "menu" : "match");
    music.set(mode === "final" ? 1 : 0.4, mode === "final" ? 1 : 0);
    setOn({ id, mode });
  };
  return (
    <div style={{ position: "fixed", inset: 0, overflow: "auto", background: "linear-gradient(#9a8ff0,#f7b0a6 55%,#ffe6b2)", padding: 28 }}>
      <div className="panel" style={{ maxWidth: 860, margin: "0 auto", padding: "22px 26px" }}>
        <h2 style={{ fontFamily: "var(--display)", fontWeight: 400, fontSize: 38, margin: 0 }}>Pick the soundtrack</h2>
        <p style={{ color: "#4b382b" }}>Each style has a home loop, a match loop and a faster last ten seconds.</p>
        {STYLES.map((s) => (
          <div key={s.id} className="step" style={{ margin: "14px 0" }}>
            <h4 style={{ margin: 0 }}>{s.name}</h4>
            <p style={{ margin: "4px 0 12px" }}>{s.blurb}</p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {(["menu", "match", "final"] as Mode[]).map((m) => (
                <button key={m} className={`btn small ${on?.id === s.id && on.mode === m ? "gold" : "cream"}`} onClick={() => start(s.id, m)}>
                  {m === "menu" ? "Home" : m === "match" ? "Match" : "Last 10 seconds"}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn small ember" disabled={!on} onClick={() => (music.stop(0.2), setOn(null))}>
            Stop
          </button>
          {(["win", "lose", "draw"] as Sting[]).map((k) => (
            <button key={k} className="btn small jade" onClick={() => (sfx.unlock(), music.sting(k))}>
              {k === "win" ? "You win" : k === "lose" ? "You lose" : "Draw"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
