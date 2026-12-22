export const NS = "http://www.w3.org/2000/svg";

type Attrs = Record<string, string | number | undefined>;

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (v !== undefined) e.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(e);
  return e;
}

export function set(e: Element, attrs: Attrs) {
  for (const k in attrs) {
    const v = attrs[k];
    if (v !== undefined) e.setAttribute(k, String(v));
  }
}

export function g(parent: Element, attrs: Attrs = {}) {
  return el("g", attrs, parent);
}

let uid = 0;
export const nextId = (p: string) => `${p}${++uid}`;

/** Linear gradient helper. stops: [offset, color, opacity?][] */
export function linGrad(defs: SVGDefsElement, id: string, x1: number, y1: number, x2: number, y2: number, stops: [number, string, number?][], units: "objectBoundingBox" | "userSpaceOnUse" = "objectBoundingBox") {
  const lg = el("linearGradient", { id, x1, y1, x2, y2, gradientUnits: units }, defs);
  for (const [o, c, a] of stops) el("stop", { offset: o, "stop-color": c, "stop-opacity": a ?? 1 }, lg);
  return lg;
}

export function radGrad(defs: SVGDefsElement, id: string, stops: [number, string, number?][], attrs: Attrs = {}) {
  const rg = el("radialGradient", { id, ...attrs }, defs);
  for (const [o, c, a] of stops) el("stop", { offset: o, "stop-color": c, "stop-opacity": a ?? 1 }, rg);
  return rg;
}
