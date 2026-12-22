declare module "opentype.js" {
  export interface Glyph {
    advanceWidth?: number;
    getPath(x: number, y: number, size: number): { toPathData(decimals?: number): string };
  }
  export interface Font {
    unitsPerEm: number;
    charToGlyph(ch: string): Glyph;
    charToGlyphIndex(ch: string): number;
    getKerningValue(a: Glyph, b: Glyph): number;
  }
  const opentype: { parse(buffer: ArrayBuffer): Font };
  export default opentype;
}
