import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { speaking, voices } from "../commentary/live";
import type { CaptionNow } from "../commentary/player";

/** Karaoke captions for Rick and Val: one short line at the very bottom, the word being said lit up. */
export function Captions() {
  const [cap, setCap] = useState<CaptionNow | null>(null);
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let key = "";
    const loop = () => {
      const c = speaking() ? voices.caption() : null;
      const k = c?.key ?? "";
      if (k !== key) {
        key = k;
        setCap(c);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  // a new page pops in; words lighting up within a page don't
  const page = cap ? cap.key.split(":").slice(0, 2).join(":") : "";
  // one line, always: a page wider than the room shrinks to fit
  useLayoutEffect(() => {
    const el = line.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    el.style.fontSize = "";
    // the words' own widths (a centred line's overflow on the left isn't in scrollWidth)
    const css = getComputedStyle(el);
    const kids = [...el.children] as HTMLElement[];
    const need = kids.reduce((n, k) => n + k.offsetWidth, 0) + (parseFloat(css.columnGap) || 0) * (kids.length - 1);
    const room = box.clientWidth;
    if (need > room + 1) el.style.fontSize = `${Math.floor(parseFloat(css.fontSize) * (room / need) * 0.97)}px`;
  }, [page]);
  if (!cap) return null;
  return (
    <div className="captions" aria-hidden>
      <div className="cap-line" key={page} ref={line}>
        <span className={`cap-who ${cap.who}`}>{cap.who === "rick" ? "Rick:" : "Val:"}</span>
        {cap.words.map((w, i) => (
          <span key={i} className={`cap-w${w.said ? " said" : ""}${w.on ? " on" : ""}`}>
            {w.text}
          </span>
        ))}
      </div>
    </div>
  );
}
