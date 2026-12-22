// Sets text in the game's fonts as vector outlines, so the server needs no installed fonts.
import fs from "node:fs";
import opentype, { type Font, type Glyph } from "opentype.js";

const load = (pkg: string, file: string): Font => {
  const b = fs.readFileSync(new URL(`../node_modules/@fontsource/${pkg}/files/${file}.woff`, import.meta.url));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const nunito = ["latin", "latin-ext", "cyrillic", "cyrillic-ext", "vietnamese"].map((s) => load("nunito", `nunito-${s}-900-normal`));
const lilita = ["latin", "latin-ext"].map((s) => load("lilita-one", `lilita-one-${s}-400-normal`));

/** Player names can hold any letters: fall back to Nunito when Lilita One lacks one. */
const STACK = { display: [...lilita, ...nunito], ui: nunito };
export type Face = keyof typeof STACK;

export interface Lettering {
  d: string;
  width: number;
  /** What could actually be drawn (emoji and unsupported scripts are dropped). */
  text: string;
}

export function lettering(text: string, face: Face, size: number, spacing = 0): Lettering {
  let x = 0;
  let d = "";
  let drawn = "";
  let prevFont: Font | null = null;
  let prevGlyph: Glyph | null = null;
  for (const ch of text.normalize("NFC")) {
    const font = STACK[face].find((f) => f.charToGlyphIndex(ch) > 0);
    if (!font) continue;
    const glyph = font.charToGlyph(ch);
    const k = size / font.unitsPerEm;
    if (prevGlyph && prevFont === font) x += font.getKerningValue(prevGlyph, glyph) * k;
    d += glyph.getPath(x, 0, size).toPathData(1);
    x += (glyph.advanceWidth ?? 0) * k + spacing;
    drawn += ch;
    prevFont = font;
    prevGlyph = glyph;
  }
  return { d, width: Math.max(0, x - spacing), text: drawn.trim() };
}

/** Largest size (up to `max`) at which the text fits the width. */
export function fit(text: string, face: Face, max: number, width: number, spacing = 0): Lettering & { size: number } {
  const full = lettering(text, face, max, spacing);
  if (full.width <= width) return { ...full, size: max };
  const size = Math.floor((max * width) / full.width);
  return { ...lettering(text, face, size, spacing), size };
}
