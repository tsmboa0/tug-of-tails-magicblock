import { useEffect, useState } from "react";
import { sfx } from "../game/audio";
import { commentaryOn, onCommentaryChange, setCommentaryOn } from "../commentary/live";

/** Rick and Val on or off. Off brings back the written commentary. `row`: as a line in the phone menu. */
export function MicButton({ row = false }: { row?: boolean }) {
  const [on, setOn] = useState(commentaryOn());
  useEffect(() => onCommentaryChange(setOn), []);
  const label = on ? "Commentary on" : "Commentary off";
  const toggle = () => {
    setCommentaryOn(!on);
    sfx.pop();
  };
  const icon = (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden fill="none" stroke="#2a1a10" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9.5" y="3.5" width="7" height="12" rx="3.5" fill={on ? "#7ed957" : "#e7cc9a"} />
        <path d="M6 12.5a7 7 0 0 0 14 0M13 19.5v3.5M9.5 23h7" />
        {!on && <path d="M4.5 4.5l17 17" />}
      </svg>
  );
  if (row)
    return (
      <button className="menu-row" role="menuitemcheckbox" aria-checked={on} aria-label={`${label}. Tap to turn it ${on ? "off" : "on"}.`} onClick={toggle}>
        <span className="menu-ico">{icon}</span>
        <span className="menu-label">Commentary</span>
        <span className="menu-state">{on ? "On" : "Off"}</span>
      </button>
    );
  return (
    <button className="iconbtn" aria-label={`${label}. Tap to turn it ${on ? "off" : "on"}.`} aria-pressed={on} title={label} onClick={toggle}>
      {icon}
    </button>
  );
}
