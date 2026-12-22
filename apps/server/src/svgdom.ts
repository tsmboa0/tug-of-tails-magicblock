// Just enough DOM to run the game's SVG drawing code on the server (for share cards).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

class SvgNode {
  private attrs = new Map<string, string>();
  children: SvgNode[] = [];
  style: Record<string, string> = {};
  textContent = "";
  private parent: SvgNode | null = null;
  constructor(readonly tagName: string) {}

  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  appendChild<T extends SvgNode>(c: T): T {
    c.remove();
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((x) => x !== this);
    this.parent = null;
  }
  replaceChildren(...next: SvgNode[]) {
    for (const c of [...this.children]) c.remove();
    for (const c of next) this.appendChild(c);
  }
  toString(): string {
    if (this.style.display === "none") return "";
    const css = [this.attrs.get("style"), ...Object.entries(this.style).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`)].filter(Boolean).join(";");
    let a = "";
    for (const [k, v] of this.attrs) if (k !== "style") a += ` ${k}="${esc(v)}"`;
    if (css) a += ` style="${esc(css)}"`;
    const inner = esc(this.textContent) + this.children.join("");
    return inner ? `<${this.tagName}${a}>${inner}</${this.tagName}>` : `<${this.tagName}${a}/>`;
  }
}

/** Run synchronous drawing code against the stand-in DOM. It exists only for the duration of the call. */
export function withSvgDom<T>(draw: () => T): T {
  const g = globalThis as { document?: unknown };
  const had = "document" in g;
  const before = g.document;
  g.document = { createElementNS: (_ns: string, tag: string) => new SvgNode(tag) };
  try {
    return draw();
  } finally {
    if (had) g.document = before;
    else delete g.document;
  }
}
