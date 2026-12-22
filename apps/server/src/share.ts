// Shared results: a page per match whose meta tags make X (and others) show the winner's card,
// then sends people on to the game.
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { animalInfo, animalOf } from "@tug/shared";
import { coinImage } from "./logos";
import { renderCard, CARD_W, CARD_H } from "./card";
import type { Archived, MatchEngine } from "./engine";

const CARD_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../data/cards");
fs.mkdirSync(CARD_DIR, { recursive: true });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const host = (h: string | undefined) => (h && /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? h : null);
const origin = (h: string) => `${/^(localhost|127\.)/.test(h) ? "http" : "https"}://${h}`;

// one render at a time keeps the shared server responsive
let queue: Promise<unknown> = Promise.resolve();
const drawing = new Map<string, Promise<Buffer>>();

async function cardFor(id: string, a: Archived): Promise<Buffer> {
  const file = path.join(CARD_DIR, `${id}.jpg`);
  if (fs.existsSync(file)) return fs.promises.readFile(file);
  let job = drawing.get(id);
  if (!job) {
    job = queue.then(() => renderCard(a.view, async (coin) => (await coinImage(coin, a.logos[coin]))?.body ?? null));
    queue = job.catch(() => {});
    drawing.set(id, job);
    void job
      .then((buf) => fs.promises.writeFile(file, buf))
      .catch((e) => console.warn("[card]", (e as Error).message))
      .finally(() => drawing.delete(id));
  }
  return job;
}

export function shareRoutes(app: Hono, engine: MatchEngine) {
  app.get("/api/card/:file", async (c) => {
    const id = /^([A-Za-z0-9]{10})\.jpg$/.exec(c.req.param("file"))?.[1];
    const a = id ? engine.finished(id) : null;
    if (!id || !a) return c.body(null, 404);
    const jpg = await cardFor(id, a);
    return c.body(new Uint8Array(jpg), 200, { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" });
  });

  app.get("/s/:id", (c) => {
    const id = c.req.param("id");
    const a = engine.finished(id);
    const api = host(c.req.header("host")) ?? "localhost";
    const site = host(c.req.header("x-forwarded-host")) ?? api; // the address people see (Vercel forwards it)
    const r = a?.view.result;
    const names = { A: a?.view.teams.A.name ?? "", B: a?.view.teams.B?.name ?? "" };
    const title = !r ? "Tug of Tails" : r.winner === "draw" ? `${names.A} and ${names.B} drew on Tug of Tails` : `${names[r.winner]} won at Tug of Tails`;
    const about = "Tug of war where every gecko, dog, cat and frog is a live crypto price. Pick five, and the oracle pulls the rope: every match is refereed on-chain on MagicBlock.";
    const image = a ? `${origin(api)}/api/card/${id}.jpg` : `${origin(site)}/og.jpg`;
    const alt = r && r.winner !== "draw" ? `${names[r.winner]}'s five ${animalInfo(animalOf(a?.view.teams[r.winner])).many} celebrating in the Tug of Tails arena` : "Both teams sitting in the Tug of Tails arena";
    const go = r ? `/m/${id}?side=${r.winner === "B" ? "B" : "A"}` : "/";
    const tags: [string, string, string][] = [
      ["property", "og:type", "website"],
      ["property", "og:site_name", "Tug of Tails"],
      ["property", "og:title", title],
      ["property", "og:description", about],
      ["property", "og:url", `${origin(site)}/s/${id}`],
      ["property", "og:image", image],
      ["property", "og:image:width", String(CARD_W)],
      ["property", "og:image:height", String(CARD_H)],
      ["property", "og:image:alt", alt],
      ["name", "twitter:card", "summary_large_image"],
      ["name", "twitter:title", title],
      ["name", "twitter:description", about],
      ["name", "twitter:image", image],
      ["name", "twitter:image:alt", alt],
      ["name", "description", about],
    ];
    return c.html(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${esc(v)}">`).join("")}<script>location.replace(${JSON.stringify(go)})</script></head><body style="margin:0;background:#2a1a10;color:#fff4de;font-family:system-ui;text-align:center"><p><a style="color:#ffc93c" href="${esc(go)}">Open Tug of Tails</a></p></body></html>`,
      200,
      { "cache-control": "public, max-age=300" },
    );
  });
}
