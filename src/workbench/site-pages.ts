import fs from "node:fs";
import path from "node:path";
import { connectForms, expandKit, isKit, KIT_JS, words } from "./site-kit";
import { addMark } from "./site-marks";
import { expandScenes } from "./site-scenes";

/**
 * Sites with several pages. The header, footer and styles are written once, in layout.html, with
 * <!-- page --> where the content goes. Pages are sent as content only and put into the layout
 * here, so each save is small, every page stays consistent, and a bad page costs only itself.
 */
export const LAYOUT = "layout.html";
const SLOT = /<!--\s*page\s*-->/i;
const START = "<!-- page starts -->", END = "<!-- page ends -->";
const FACTS = /<!--\s*facts:\s*(\[[\s\S]*?\])\s*-->\n?/;

export const isLayout = (file: string, content: string): boolean => path.basename(file).toLowerCase() === LAYOUT || (/<html\b/i.test(content) && SLOT.test(content));
const isFragment = (content: string) => !/<(?:html|body|!doctype)\b/i.test(content);
const attr = (t: string) => t.replace(/&(?!\w+;|#\d+;)/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Turn the layout as the model sent it into the one kept on disk: its <style> becomes site.css
 * and the kit's script site.js, so the pages stay small and share one copy.
 */
export function prepareLayout(raw: string, facts: string[]): { layout: string; css: string; js: string } {
  if (!SLOT.test(raw)) {
    const emptied = raw.replace(/(<main\b[^>]*>)\s*(<\/main>)/i, "$1\n<!-- page -->\n$2");
    if (!SLOT.test(emptied)) throw new Error(`${LAYOUT} needs <!-- page --> inside <main>, where each page's content goes.`);
    raw = emptied;
  }
  const own = raw.match(FACTS), kept = facts.length ? JSON.stringify(facts) : own?.[1], done = expandKit(/<style\b/i.test(raw) || /rel=["']stylesheet["'][^>]*site\.css|site\.css["'][^>]*rel=/i.test(raw) ? raw : raw.replace(/<\/head>/i, "<style>/* site-kit */</style>\n</head>"));
  const styles: string[] = [], scripts: string[] = [];
  let layout = addMark(done, `${words(done)} ${kept ?? ""}`).replace(FACTS, "").replace(/<style\b[^>]*>([\s\S]*?)<\/style>\s*/gi, (_, css: string) => { styles.push(css.trim()); return ""; })
    .replace(/<script\b(?![^>]*\bsrc=)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>\s*/gi, (_, js: string) => { if (js.trim()) scripts.push(js.trim()); return ""; });
  if (styles.some(isKit) && !scripts.some((s) => s.includes(KIT_JS))) scripts.unshift(KIT_JS);
  const link = (tag: string, has: RegExp, before: RegExp) => { if (!has.test(layout)) layout = layout.replace(before, (m) => `${tag}\n${m}`); };
  if (styles.length) link('<link rel="stylesheet" href="site.css">', /href=["']site\.css["']/, /<\/head>/i);
  if (scripts.length) link('<script src="site.js" defer></script>', /src=["']site\.js["']/, /<\/head>/i);
  if (kept) layout = layout.replace(/<\/body>/i, (m) => `<!-- facts: ${kept.replace(/--+/g, "-")} -->\n${m}`);
  return { layout, css: styles.join("\n\n"), js: scripts.join("\n\n") };
}

export function layoutFacts(layout: string): string[] {
  try { const f = JSON.parse(layout.match(FACTS)?.[1] ?? "[]") as unknown; return Array.isArray(f) ? f.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}

/** The pages the layout links to, in order. */
export function plannedPages(layout: string): string[] {
  const hrefs = [...layout.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#?:]+\.html?)(?:[?#][^"']*)?["']/gi)].map((m) => m[1].replace(/^\.\//, ""));
  return [...new Set(hrefs)].filter((h) => h.toLowerCase() !== LAYOUT);
}

/** What the model sent for one page: content only, a full document, or a page saved before. */
export function pageContent(raw: string): string {
  const from = raw.indexOf(START), to = raw.lastIndexOf(END);
  if (from >= 0 && to > from) return [...(raw.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? "").matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]).concat(raw.slice(from + START.length, to).trim()).join("\n");
  if (isFragment(raw)) return raw.trim().replace(/^<main\b[^>]*>([\s\S]*)<\/main>$/i, "$1").trim();
  const main = raw.match(/<main\b[^>]*>([\s\S]*)<\/main>/i)?.[1] ?? raw.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? raw;
  const styles = [...(raw.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? "").matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).filter((c) => !/site-kit/.test(c));
  const title = raw.match(/<title>([\s\S]*?)<\/title>/i)?.[1].trim(), about = raw.match(/<meta\b[^>]*name=["']description["'][^>]*content=(["'])([\s\S]*?)\1/i)?.[2];
  return [title || about ? `<!-- title: ${title ?? ""} | description: ${about ?? ""} -->` : "", ...styles.map((c) => `<style>${c}</style>`), main.trim()].filter(Boolean).join("\n");
}

/** Put one page's content into the layout, with its title and its place in the menu. */
export function wrapPage(layout: string, file: string, content: string): string {
  const body = expandScenes(content), meta = body.match(/<!--\s*title:\s*([\s\S]*?)(?:\s*\|\s*description:\s*([\s\S]*?))?\s*-->/i);
  const head = body.replace(/<[^>]+>/g, " ").trim() && body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1].replace(/<[^>]+>/g, "").trim();
  const site = layout.match(/<title>([\s\S]*?)<\/title>/i)?.[1].trim() ?? "", home = /^index\.html?$/i.test(path.basename(file));
  const title = meta?.[1].trim() || (home || !head ? site : `${head} | ${site}`);
  // The page's own styles belong in the head.
  const styles = [...body.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]);
  let html = layout.replace(FACTS, "").replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${attr(title)}</title>`);
  const about = meta?.[2]?.trim();
  if (about) html = /<meta\b[^>]*name=["']description["'][^>]*>/i.test(html) ? html.replace(/<meta\b[^>]*name=["']description["'][^>]*>/i, () => `<meta name="description" content="${attr(about)}">`) : html.replace(/<\/title>/i, (m) => `${m}\n<meta name="description" content="${attr(about)}">`);
  const here = path.basename(file).toLowerCase();
  html = html.replace(/<body\b([^>]*)>/i, (_, a: string) => `<body${a.replace(/\s*data-page="[^"]*"/, "")} data-page="${here.replace(/\.html?$/, "").replace(/[^a-z0-9-]/g, "-")}">`);
  html = html.replace(/<a\b([^>]*)>/gi, (tag, attrs: string) => {
    const href = attrs.match(/\bhref\s*=\s*["']([^"'#?]*)/i)?.[1].replace(/^\.\//, "").toLowerCase(), clean = attrs.replace(/\s*aria-current\s*=\s*["'][^"']*["']/i, "");
    return href === here && !/class\s*=\s*["'][^"']*\bbrand\b/i.test(attrs) ? `<a${clean} aria-current="page">` : clean === attrs ? tag : `<a${clean}>`;
  });
  html = html.replace(SLOT, () => `${START}\n${styles.reduce((b, s) => b.replace(s, ""), body).trim()}\n${END}`);
  if (styles.length) html = html.replace(/<\/head>/i, (m) => `${styles.join("\n")}\n${m}`);
  return connectForms(html, /href=["']site\.css["']/.test(layout));
}

/** The pages already in a folder that were made from its layout. */
export function builtPages(dir: string): string[] {
  return fs.readdirSync(dir).filter((f) => /\.html?$/i.test(f) && f.toLowerCase() !== LAYOUT && fs.readFileSync(path.join(dir, f), "utf8").includes(START));
}

/** Told to the model once it has saved a layout, so a one-page site never pays for reading it. */
export const PAGE_GUIDE = `HOW TO WRITE THE REST
Send one or two pages per call, content only: {"page": "site/rooms.html", "files": [{"path": "site/rooms.html", "content": "<!-- title: Rooms | description: … -->\\n<section class=\\"hero wide\\">…"}]}. No <html>, header or footer. Shared styles are in site.css; a page's own few rules go in a <style> at its top. To change the header, footer or styles, send edits to layout.html or site.css; every page follows.
Give every page a different first screen, a different background behind its main part and a different main part, chosen for what it holds:
- Things to compare (rooms, cabins, services): a filter, then the things side by side, with the same lines in the same order in each:
  <form data-filter="#rooms"><label>Guests <select name="sleeps"><option value="">Any</option><option>1</option><option>2</option><option>3</option><option>4</option></select></label><label><input type="checkbox" name="dogs"> Bringing a dog</label></form>
  <div class="tiles" id="rooms"><article data-sleeps="4" data-dogs="yes"><div class="scene" data-scene="woods dusk longhouse" aria-label="…"></div><h2>Name</h2><p>…</p><dl class="spec"><div><dt>Sleeps</dt><dd>4</dd></div></dl><a class="btn" href="book.html?room=Name">Book Name</a></article></div>
  Number fields find items with at least that number.
- Things to do or go on: large rows that swap sides, each with its own scene at its own time of day: <div class="rows"><article><div class="scene" data-scene="hills night bench" aria-label="…"></div><div><h2>Stargazing</h2><p>Two sentences: what it is like, and the small catch.</p><p class="lead">£… per person</p></div></article></div>
- A story: a full-width <div class="scene band" data-scene="…"></div>, then <div class="wrap"><div class="letter"><p>…</p></div></div>, first person, only what the user told you. Three true sentences set large are enough.
- Booking a stay: "split", rules on the left in <div class="stick">, the form on the right:
  <form data-email="…" data-subject="Stay request" data-min-nights="2"><label>Where <select name="room" required><option value="">Choose</option><option data-sleeps="4" data-price="190">Name, £190 a night</option></select></label><label>Arrive <input type="date" name="arrive" required></label><label>Leave <input type="date" name="leave" required></label><label>Guests <input type="number" name="guests" min="1" required></label><label class="full"><input type="checkbox" name="dog" data-price="20" data-per="stay" data-only="Name"> Bring a dog, £20 per stay, Name only</label> … name, phone …<button class="btn">…</button></form>
  Give every extra the user sells its own tick box with its price in the label, so that the total is right.
  The script then adds up the price (data-per is stay, night or person), and refuses past dates, short stays, too many guests, data-only mismatches, and months the page says it is closed ("Closed throughout January"). Write those rules on the page; don't script them.
Scenes are drawn for you in the site's colours. Words: place (woods trees hills fields sea lake town), time (day dawn dusk night), weather if wanted (mist rain snow), up to two things (cabin longhouse stilts house barn shop tent tub bath fire boat lighthouse pots bench logs sheep). Use a different one each time, only things the user's business really has, and one that shows the activity itself: pots for clay or craft, bench for a stop with a view, a night sky for stargazing. "pattern" draws bold geometric tiles instead, for a business where no place fits.`;
