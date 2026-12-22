import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { sfx } from "../game/audio";
import { SoundButton } from "./SoundButton";
import { MicButton } from "./MicButton";
import { SettingsButton } from "./Settings";

/** Phones: sound, commentary and Your team folded into one button at the top right, so the screen stays clean. */
export function PhoneMenu({ onTeam }: { onTeam: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="phone-menu" ref={box}>
      <button
        className={`iconbtn${open ? " on" : ""}`}
        aria-label={open ? "Close the menu" : "Menu: sound, commentary and your team"}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          sfx.pop();
          setOpen(!open);
        }}
      >
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden fill="none" stroke="#2a1a10" strokeWidth="2.6" strokeLinecap="round">
          {open ? <path d="M7 7l12 12M19 7L7 19" /> : <path d="M5.5 8h15M5.5 13h15M5.5 18h15" />}
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="menu-panel" role="menu" initial={{ opacity: 0, y: -8, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.95 }} transition={{ duration: 0.14 }}>
            <SoundButton row />
            <MicButton row />
            <SettingsButton
              row
              onClick={() => {
                setOpen(false);
                onTeam();
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
