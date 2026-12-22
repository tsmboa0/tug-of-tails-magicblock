import { useState } from "react";
import { sfx } from "../game/audio";
import { music } from "../game/music";
import { setSoundMode, soundMode, type SoundMode } from "../lib/store";

const NEXT: Record<SoundMode, SoundMode> = { on: "sfx", sfx: "off", off: "on" };
const LABEL: Record<SoundMode, string> = { on: "Music and sound on", sfx: "Music off, sound on", off: "All sound off" };
const SHORT: Record<SoundMode, string> = { on: "Music & sound", sfx: "Sound only", off: "Off" };

/** One button, three states: music + sound, sound only, silent. `row`: as a line in the phone menu. */
export function SoundButton({ row = false }: { row?: boolean }) {
  const [mode, setMode] = useState<SoundMode>(soundMode());
  const change = () => {
    const next = NEXT[mode];
    setMode(next);
    setSoundMode(next);
    sfx.setEnabled(next !== "off");
    music.setEnabled(next === "on");
    if (next !== "off") sfx.pop();
  };
  const icon = (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden fill="none" stroke="#2a1a10" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10h3.6L11 6v14l-4.4-4H3z" fill={mode === "off" ? "#e7cc9a" : "#7ed957"} />
        {mode === "on" && (
          <>
            <path d="M17 17.2V7.4l5.4-1.5v9.8" />
            <circle cx="15.2" cy="17.4" r="1.9" fill="#2a1a10" />
            <circle cx="20.6" cy="15.9" r="1.9" fill="#2a1a10" />
          </>
        )}
        {mode === "sfx" && <path d="M14.8 9.8a4.6 4.6 0 0 1 0 6.4M18 7a8.4 8.4 0 0 1 0 12" />}
        {mode === "off" && <path d="M15.5 10l6 6M21.5 10l-6 6" />}
      </svg>
  );
  if (row)
    return (
      <button className="menu-row" role="menuitem" aria-label={`${LABEL[mode]}. Tap to change.`} onClick={change}>
        <span className="menu-ico">{icon}</span>
        <span className="menu-label">Sound</span>
        <span className="menu-state">{SHORT[mode]}</span>
      </button>
    );
  return (
    <button className="iconbtn" aria-label={`${LABEL[mode]}. Tap to change.`} title={LABEL[mode]} onClick={change}>
      {icon}
    </button>
  );
}
