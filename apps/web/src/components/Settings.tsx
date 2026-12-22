import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { TEAM_NAME_MAX, teamNameProblem, type VoiceStatus } from "@tug/shared";
import { sfx } from "../game/audio";
import { hearTeamName } from "../commentary/live";
import { saveTeamName, useTeam, voiceState } from "../lib/team";

/** What Rick's knowledge of the name looks like to the player. */
const SAYS: Partial<Record<VoiceStatus, string>> = {
  static: "Rick already knows this one.",
  ready: "Rick knows your name.",
  pending: "Rick is learning your name…",
  off: "Saved. Rick can't learn new names right now, so he'll call you the challengers for a while.",
};

/** Your team: the name Rick and Val call you in every match, set once and kept. */
export function Settings({ onClose }: { onClose: () => void }) {
  const t = useTeam();
  const [draft, setDraft] = useState(t.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const clean = draft.trim();
  const edited = clean !== t.name;
  const problem = clean ? teamNameProblem(clean) : "Give your team a name.";

  // how Rick stands with the saved name; while he's learning it, check back until he has it
  useEffect(() => {
    let alive = true;
    void voiceState(t.name).then((s) => alive && setVoice(s));
    return () => {
      alive = false;
    };
  }, [t.name]);
  useEffect(() => {
    if (voice !== "pending") return;
    let alive = true;
    let tries = 0;
    let timer = 0;
    const check = async () => {
      const s = await voiceState(t.name);
      if (!alive) return;
      if (s === "pending" && ++tries < 15) timer = window.setTimeout(check, 1200);
      else setVoice(s === "pending" ? "off" : s);
    };
    timer = window.setTimeout(check, 1200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [voice, t.name]);

  const save = async () => {
    if (!edited || problem || busy) return;
    setBusy(true);
    const r = await saveTeamName(clean);
    setBusy(false);
    setNote(null);
    if ("error" in r) return setError(r.error);
    setError(null);
    setVoice(r.status);
    sfx.select();
  };
  const hear = async () => {
    const ok = await hearTeamName(t.name);
    setNote(ok ? null : !sfx.enabled ? "Turn the sound on to hear it." : "Not ready yet. Give Rick a moment.");
  };

  const message = error ?? (edited ? problem : null) ?? (voice ? SAYS[voice] : null);
  return (
    <div className="modal-bg" onClick={onClose}>
      <motion.div className="modal panel settings" role="dialog" aria-modal="true" aria-labelledby="team-title" onClick={(e) => e.stopPropagation()} initial={{ scale: 0.92, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 22 }}>
        <h2 id="team-title">Your team</h2>
        <p>Rick and Val call you this in every match, and it goes on your share card.</p>
        <label className="team-field">
          <span>Team name</span>
          <input
            value={draft}
            maxLength={TEAM_NAME_MAX}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void save()}
          />
        </label>
        <p className={`team-msg${error || (edited && problem) ? " bad" : ""}`} role="status">
          {message ?? " "}
        </p>
        <div className="team-actions">
          <button className="btn gold small" disabled={!edited || !!problem || busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button className="btn sky small" disabled={edited || voice === "pending"} onClick={() => void hear()}>
            ▶ Hear Rick say it
          </button>
          {t.custom && t.number && (
            <button className="btn cream small" onClick={() => setDraft(`Team ${t.number}`)}>
              Use Team {t.number}
            </button>
          )}
        </div>
        {note && <p className="team-note">{note}</p>}
        <div className="team-done">
          <button className="btn cream small" onClick={onClose}>
            Done
          </button>
        </div>
      </motion.div>
    </div>
  );
}

/** Opens Your team. `row`: as a line in the phone menu, with the team's name. */
export function SettingsButton({ onClick, row = false }: { onClick: () => void; row?: boolean }) {
  const t = useTeam();
  const open = () => {
    sfx.pop();
    onClick();
  };
  const icon = (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden fill="none" stroke="#2a1a10" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <g transform="translate(1 1)">
          <path
            fill="#e7cc9a"
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
          />
          <circle cx="12" cy="12" r="3" fill="#fff4de" />
        </g>
      </svg>
  );
  if (row)
    return (
      <button className="menu-row" role="menuitem" aria-label={`Your team: ${t.name}`} onClick={open}>
        <span className="menu-ico">{icon}</span>
        <span className="menu-label">Your team</span>
        <span className="menu-state">{t.name}</span>
      </button>
    );
  return (
    <button className="iconbtn" aria-label="Your team" title="Your team" onClick={open}>
      {icon}
    </button>
  );
}
