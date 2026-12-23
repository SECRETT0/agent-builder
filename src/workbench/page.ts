/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { hasMarker, withoutKit } from "./site-kit";
import { checkHonesty, inventedDetails, inventedPrices, missingFacts } from "./honesty";
import type { Root } from "./root";

/**
 * Opens a page the agent built in the user's own Chrome or Edge (headless) and measures it.
 * The browser itself never touches the network: every request is answered here, from the
 * site's folder or, if allowed, from Google Fonts. Everything else is blocked and reported.
 */
export interface PageOptions { allowNetwork: boolean; facts?: string[]; /** Facts the user gave, so that a page isn't asked to account for them. */ known?: string[]; /** Pages of this site that come later. */ unwritten?: string[] }

const ORIGIN = "http://site.invalid";
const FONT_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);
const TYPES: Record<string, string> = { ".html": "text/html", ".htm": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain", ".mp4": "video/mp4", ".webmanifest": "application/manifest+json" };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

let axeSource: string | undefined;
const axe = () => (axeSource ??= fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"));

async function launch(): Promise<Browser> {
  // Chrome's own sandbox can't run as root (containers); everywhere else keep it on.
  const common = { headless: true, chromiumSandbox: process.getuid?.() !== 0, args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] };
  const custom = process.env.WORKBENCH_BROWSER;
  const tries = custom ? [{ executablePath: custom }] : [{ channel: "chrome" }, { channel: "msedge" }, { channel: "chromium" }, ...["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium", "/usr/bin/google-chrome"].filter((p) => fs.existsSync(p)).map((executablePath) => ({ executablePath }))];
  let last = "";
  for (const t of tries) {
    try { return await chromium.launch({ ...common, ...t }); } catch (e) { last = (e as Error).message.split("\n")[0]; }
  }
  throw new Error(`Couldn't start a browser. Install Google Chrome, Edge or Chromium, or set WORKBENCH_BROWSER to its full path. (${last})`);
}

interface Traffic { missing: Set<string>; blocked: Set<string>; errors: Set<string>; heavy: string[]; bytes: number }

async function open(browser: Browser, root: Root, file: string, o: PageOptions, ctx: Parameters<Browser["newContext"]>[0]): Promise<{ context: BrowserContext; page: Page; traffic: Traffic }> {
  const siteDir = path.dirname(file);
  const traffic: Traffic = { missing: new Set(), blocked: new Set(), errors: new Set(), heavy: [], bytes: 0 };
  const context = await browser.newContext({ userAgent: UA, serviceWorkers: "block", acceptDownloads: false, ...ctx });
  await context.routeWebSocket(/.*/, (ws) => { traffic.blocked.add(ws.url()); void ws.close(); });
  await context.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === ORIGIN) {
      const f = resolveLocal(root, siteDir, u.pathname);
      if (!f) { if (u.pathname !== "/favicon.ico") traffic.missing.add(decodeURIComponent(u.pathname.slice(1))); return route.fulfill({ status: 404, body: "" }); }
      const body = fs.readFileSync(f);
      traffic.bytes += body.length;
      if (body.length > 500_000) traffic.heavy.push(`${path.basename(f)} (${Math.round(body.length / 1000)} KB)`);
      return route.fulfill({ status: 200, body, contentType: TYPES[path.extname(f).toLowerCase()] ?? "application/octet-stream", headers: { "access-control-allow-origin": "*" } });
    }
    if (o.allowNetwork && u.protocol === "https:" && FONT_HOSTS.has(u.hostname) && route.request().method() === "GET") {
      try {
        const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "error", signal: AbortSignal.timeout(10_000) });
        if (!r.ok) throw new Error(String(r.status));
        return await route.fulfill({ status: 200, body: Buffer.from(await r.arrayBuffer()), contentType: r.headers.get("content-type") ?? "text/css", headers: { "access-control-allow-origin": "*" } });
      } catch { /* fall through: treated as blocked */ }
    }
    traffic.blocked.add(`${u.origin}${u.pathname}`.slice(0, 120));
    return route.abort();
  });
  // tsx/esbuild wraps named functions in a __name() helper that doesn't exist inside the page.
  await context.addInitScript("globalThis.__name = (f) => f");
  // In a form with a field called "children", form.children is that field.
  await context.addInitScript('globalThis.kids = (e) => Object.getOwnPropertyDescriptor(Element.prototype, "children").get.call(e)');
  const page = await context.newPage();
  page.on("pageerror", (e) => traffic.errors.add(e.message.split("\n")[0]));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) traffic.errors.add(m.text().split("\n")[0].slice(0, 200)); });
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  await page.goto(`${ORIGIN}/${encodeURIComponent(path.basename(file))}`, { waitUntil: "load", timeout: 20_000 });
  await settle(page);
  // The kit lets parts slide up as they scroll into view; measure and photograph them at rest.
  await page.addStyleTag({ content: "main > section > .wrap > *, .rows > * { animation-name: none !important; }" });
  return { context, page, traffic };
}

function resolveLocal(root: Root, siteDir: string, pathname: string): string | null {
  try {
    let p = path.join(siteDir, decodeURIComponent(pathname));
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
    if (/(^|[\\/])\./.test(path.relative(siteDir, p))) return null;
    return root.existing(p);
  } catch { return null; }
}

/** Scroll through once so scroll-triggered content shows, wait for fonts and motion, go back to the top. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await Promise.race([document.fonts.ready, wait(5000)]);
    const h = document.documentElement.scrollHeight;
    for (let y = 0, n = 0; y < h && n < 40; y += innerHeight * 0.8, n++) { scrollTo({ top: y, behavior: "instant" }); await wait(40); }
    await wait(500);
    scrollTo({ top: 0, behavior: "instant" });
    await wait(150);
  });
}

/** Defined inside the page by open(). */
declare function kids(e: Element): HTMLCollection;

const VIEWS = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

export interface PageReport { broken: string[]; claims: string[]; improve: string[]; habits: string[]; facts: string[]; /** Leave out the general reminder, when it was already given. */ quiet?: boolean }

export async function checkPage(root: Root, given: string, o: PageOptions): Promise<PageReport> {
  const file = root.existing(given);
  if (!/\.html?$/i.test(file)) throw new Error("Give the path of an .html file");
  const browser = await launch();
  try {
    const r: PageReport = { broken: [], claims: [], improve: [], habits: [], facts: [] };
    const d = await open(browser, root, file, o, { viewport: VIEWS.desktop });
    const t = d.traffic;

    if (t.missing.size) r.broken.push(`Files the page asks for that don't exist: ${[...t.missing].slice(0, 8).join(", ")}`);
    if (t.errors.size) r.broken.push(`JavaScript errors: ${[...t.errors].slice(0, 4).join(" | ")}`);
    if (t.blocked.size) {
      const fonts = [...t.blocked].filter((b) => /fonts\.(googleapis|gstatic)/.test(b)), rest = [...t.blocked].filter((b) => !fonts.includes(b));
      if (fonts.length) r.improve.push("Google Fonts couldn't load here, so this check used the fallback fonts. The page must look right with those too.");
      if (rest.length) r.improve.push(`Loads things from other sites, which were blocked in this check: ${rest.slice(0, 5).join(", ")}. Put files in the site's folder instead.`);
    }
    if (t.heavy.length) r.improve.push(`Heavy files: ${t.heavy.join(", ")}. Aim under 500 KB each.`);

    const doc = await d.page.evaluate(inspectDocument);
    r.broken.push(...doc.broken); r.improve.push(...doc.improve); r.habits.push(...doc.habits); r.facts.push(...doc.facts);
    for (const l of doc.links) {
      const u = new URL(l, `${ORIGIN}/`);
      if (u.origin === ORIGIN && u.pathname !== `/${encodeURIComponent(path.basename(file))}` && !o.unwritten?.includes(decodeURIComponent(u.pathname.slice(1))) && !resolveLocal(root, path.dirname(file), u.pathname)) r.broken.push(`Link to a page that doesn't exist: ${l}`);
    }

    // These work on a web server but not when the page is opened by double-clicking it.
    const source = siteText(root, file);
    const honest = checkHonesty(source, await d.page.evaluate(() => document.body.innerText));
    const known = o.known ?? o.facts ?? [], text = await d.page.evaluate(() => document.body.innerText);
    const given = (c: string) => { const m = missingFacts([c], known.join("\n")); return !m.gone.length && !m.partly.length; };
    r.broken.push(...honest.broken); r.claims.push(...honest.claims.filter((c) => !given(c)));
    const prices = known.length ? inventedPrices(text, known) : [];
    if (prices.length) r.broken.push(`Prices the user never gave: ${prices.slice(0, 8).join(", ")}. Customers would hold them to these. If the user did give them, add them to facts. If not, take the prices off the page (say what is sold, without a price) and ask for them at the end`);
    if (known.length) r.claims.push(...inventedDetails(text, known).filter((c) => !r.claims.includes(c)));
    if (hasMarker(source)) r.broken.push("The site-kit marker is still in the file, so the page has no styles. Only save_site puts them in: call it with one small edit to this file.");
    const shown = (await d.page.evaluate(() => document.body.innerText)).toLowerCase();
    const missing = missingFacts(o.facts ?? [], `${await d.page.title()}\n${await d.page.evaluate(() => document.body.innerText)}`);
    if (missing.partly.length) r.improve.push(`Facts that seem to be only partly on the page: ${missing.partly.join("; ")}. Fine if you said it in other words`);
    if (missing.gone.length) r.broken.push(`Facts from the user's request that aren't on the page: "${missing.gone.join('", "')}". Add each one where a visitor would look for it.`);
    if (/scrollIntoView\(\s*\{[^}]*smooth|scrollTo\(\s*\{[^}]*smooth/.test(withoutKit(source)) && !/prefers-reduced-motion/.test(withoutKit(source).replace(/<style[\s\S]*?<\/style>/gi, ""))) r.improve.push("Your script scrolls smoothly even when the visitor asked for reduced motion. Delete that script: links already scroll smoothly in CSS, and only for those who want it");
    const hidden = [...new Set([...source.matchAll(/(?:mailto:|data-email=["'])([^"'?\s>]+@[^"'?\s>]+)/gi)].map((m) => m[1]))].filter((a) => !shown.includes(a.toLowerCase()));
    if (hidden.length) r.improve.push(`The email address ${hidden.join(", ")} is used but never written out. Show it as text too: many visitors have no email app set up.`);
    r.improve.push(...(await d.page.evaluate(inspectDesign)));
    const rooted = [...source.matchAll(/\b(?:href|src|poster|action)\s*=\s*["']?(\/(?!\/)[^"'\s>]*)|url\(\s*["']?(\/(?!\/)[^"')\s]*)/gi)].map((m) => m[1] ?? m[2]);
    if (rooted.length) r.broken.push(`Addresses starting with "/" break when the page is opened as a file: ${[...new Set(rooted)].slice(0, 6).join(", ")}. Make them relative, such as "about.html" or "images/a.svg"; for the top of this page use "#".`);

    const widths: number[] = [];
    for (const width of [1280, 768, 500, 390, 320]) {
      await d.page.setViewportSize({ width, height: 800 });
      await d.page.waitForTimeout(120);
      const bad = await d.page.evaluate(findOverflow);
      if (bad) { widths.push(width); if (widths.length === 1 || width === 320) r.broken.push(`At ${width}px wide the page scrolls sideways by ${bad.by}px. Caused by: ${bad.who.join(", ") || "unknown"}`); }
      if (width === 500 || width === 390) {
        const cramped = await d.page.evaluate(findCramped);
        if (cramped.length) r.improve.push(`At ${width}px wide the header is cramped: ${cramped.join(", ")}. Let it wrap on purpose, or drop something.`);
      }
    }
    await d.context.close();

    const hasDark = /prefers-color-scheme:\s*dark/.test(source);
    const seen = new Map<string, string[]>();
    const runs: [string, Parameters<Browser["newContext"]>[0]][] = [["desktop", { viewport: VIEWS.desktop, reducedMotion: "reduce" }], ["phone", { viewport: VIEWS.phone, isMobile: true, hasTouch: true, reducedMotion: "reduce" }]];
    if (hasDark) runs.push(["dark mode", { viewport: VIEWS.desktop, colorScheme: "dark", reducedMotion: "reduce" }]);
    for (const [label, ctx] of runs) {
      const { page, context } = await open(browser, root, file, o, ctx);
      if (label === "phone") {
        const p = await page.evaluate(inspectPhone);
        r.broken.push(...p.broken); r.improve.push(...p.improve); r.facts.push(...p.facts);
      }
      if (label === "desktop") {
        const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && (a.effect?.getComputedTiming().activeDuration ?? 0) as number > 300).length);
        if (moving) r.improve.push(`${moving} animation${moving > 1 ? "s keep" : " keeps"} running when the visitor asked for reduced motion`);
      }
      // The kit's strip under the hero would stop axe from measuring any text in the hero.
      if (/\/\* site-kit: colours/.test(source)) await page.addStyleTag({ content: ".hero::after { display: none !important; } section, .foot { background-image: none !important; } .hero.over { background: var(--bg) !important; } .hero.over > .scene { display: none !important; }" });
      await page.evaluate(axe());
      const found = await page.evaluate(async () => {
        const a = (window as unknown as { axe: { run(c: Document, o: object): Promise<{ violations: { id: string; help: string; impact: string; nodes: { target: unknown[]; any: { data?: { messageKey?: string; contrastRatio?: number; expectedContrastRatio?: string; fgColor?: string; bgColor?: string } }[] }[] }[]; incomplete: { id: string; nodes: { target: unknown[]; any: { data?: { messageKey?: string } }[] }[] }[] }> } }).axe;
        const res = await a.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"], rules: { region: { enabled: false } } });
        // axe calls text in exactly the background's colour "unsure"; nobody can read it.
        const same = res.incomplete.filter((i) => i.id === "color-contrast").flatMap((i) => i.nodes).filter((x) => x.any?.[0]?.data?.messageKey === "equalRatio");
        return {
          same: same.map((x) => x.target.join(" ")),
          v: res.violations.map((v) => ({ id: v.id, help: v.help, impact: v.impact, n: v.nodes.length, where: v.nodes.slice(0, 3).map((x) => { const c = x.any?.[0]?.data; return `${x.target.join(" ")}${v.id === "color-contrast" && c?.contrastRatio ? ` (${c.fgColor} on ${c.bgColor} is ${c.contrastRatio}:1, needs ${c.expectedContrastRatio})` : ""}`; }) })),
          unsure: res.incomplete.filter((i) => i.id === "color-contrast").reduce((s, i) => s + i.nodes.length, 0) - same.length,
        };
      });
      for (const v of found.v) {
        const line = `${v.help} (${v.n}×): ${v.where.join("; ")}`;
        seen.set(line, [...(seen.get(line) ?? []), label]);
      }
      if (found.same.length) { const line = `Text that can't be seen, because it has the same colour as what is behind it: ${found.same.slice(0, 5).join(", ")}`; seen.set(line, [...(seen.get(line) ?? []), label]); }
      if (found.unsure && label === "desktop") r.facts.push(`${found.unsure} text elements sit on an image or gradient, so contrast couldn't be measured. Judge those from the screenshots.`);
      await context.close();
    }
    const minor = /landmark|Page should contain a level-one|unique/i;
    for (const [line, where] of seen) (minor.test(line) ? r.improve : r.broken).push(`${line}${where.length < runs.length ? ` [${where.join(", ")} only]` : ""}`);
    r.facts.push(`${Math.round(t.bytes / 1000)} KB of files${hasDark ? ", has a dark mode" : ""}`);
    return r;
  } finally {
    await browser.close();
  }
}

/** Signs of a page nobody designed, which light models tend to produce and not mention. */
function inspectDesign(): string[] {
  const out: string[] = [];
  const h1 = document.querySelector("h1");
  if (h1) {
    const style = getComputedStyle(h1), size = parseFloat(style.fontSize), first = style.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    if (size < 40) out.push(`The headline is only ${Math.round(size)}px on a desktop screen. Make it 48px or more, so the page has a clear start`);
    if (/^(arial|helvetica|helvetica neue|system-ui|-apple-system|blinkmacsystemfont|segoe ui|sans-serif|serif|times new roman|times|roboto|arial narrow)$/i.test(first)) out.push(`Headings use a default font (${first}). Choose a heading font that suits the subject`);
  }
  const clear = (c: string) => c === "transparent" || /, 0\)$/.test(c);
  const page = getComputedStyle(document.body).backgroundColor;
  const footer = document.querySelector("body > footer, main + footer, footer");
  if (footer) {
    const box = footer.getBoundingClientRect(), bg = getComputedStyle(footer).backgroundColor;
    if (!clear(bg) && bg !== page && (box.left > 2 || box.right < document.documentElement.clientWidth - 2)) out.push("The footer has its own background but stops short of the edges of the page. Let the colour run the full width and put the text in an inner wrapper");
  }
  const wide = [...document.querySelectorAll("form input, form select")].filter((f) => f.getBoundingClientRect().width > 800);
  if (wide.length) out.push(`${wide.length} form fields are over 800px wide. Put short fields side by side, or the form next to something`);
  const colours = new Set([document.body, ...document.querySelectorAll("header, section, main > *, main > * > *")].filter((e) => { const b = e.getBoundingClientRect(); return e === document.body || (!e.closest("footer") && b.width > innerWidth * 0.9 && b.height > 150); }).map((e) => getComputedStyle(e).backgroundColor).filter((c) => !clear(c)));
  if (colours.size < 2 && document.body.scrollHeight > 1200) out.push("Every section has the same flat background. Give one section a strong colour: with the site kit, add the class main or deep to it");
  for (const svg of document.querySelectorAll("main svg")) {
    const b = svg.getBoundingClientRect(), shapes = svg.querySelectorAll("path, rect, circle, ellipse, line, polyline, polygon").length;
    if (b.width >= 140 && b.height >= 90 && shapes > 0 && shapes < 7 && !svg.querySelector("text, image, pattern, use")) { out.push(`The drawing in the ${svg.closest("section")?.className || "page"} is only ${shapes} bare shapes and will look unfinished. Replace it with something that carries facts: the price list, the opening hours, or a labelled diagram`); break; }
  }
  for (const list of document.querySelectorAll("main ul, main ol")) {
    const rows = [...kids(list)].map((li) => [...kids(li)].map((c) => c.getBoundingClientRect())).filter((c) => c.length >= 3 && Math.abs(c[0].top + c[0].height / 2 - (c[1].top + c[1].height / 2)) < 14);
    const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    if (rows.length >= 3 && spread(rows.map((c) => c[1].left)) > 8 && spread(rows.map((c) => c[1].right)) > 8) { out.push("The middle column of the price list doesn't line up from row to row. Remove your own layout for it, so the kit's applies, or use a grid with fixed columns"); break; }
  }
  // Bands of short text on the left with nothing beside it.
  const hollow = [...document.querySelectorAll("main > section:not(.hero)")].filter((s) => {
    const seen = [...s.querySelectorAll("h1, h2, h3, p, li, td, dd, input, select, svg, img, .btn")].filter((e) => !e.closest(".btn") || e.classList.contains("btn")).map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = /^(?:H\d|P)$/.test(e.tagName) ? r.getBoundingClientRect() : e.getBoundingClientRect(); return b.width ? b.right : 0; });
    return seen.length > 0 && Math.max(...seen) < innerWidth * 0.62 && s.getBoundingClientRect().height < 700;
  });
  // A first screen with words on one side and next to nothing on the other.
  const hero = document.querySelector("main .hero, main > section, body > section");
  if (hero && !hero.querySelector(".scene, img, video, canvas, picture") && getComputedStyle(hero).backgroundImage === "none") {
    const mid = innerWidth * 0.62, floor = Math.min(hero.getBoundingClientRect().bottom, 900), all = [...hero.querySelectorAll("*")];
    const beside = all.filter((e) => { const b = e.getBoundingClientRect(); return b.left > innerWidth * 0.45 && b.width > 0 && b.height > 0 && b.top < floor; });
    const says = beside.some((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) || beside.some((e) => e.matches("svg, input, table"));
    const solid = beside.some((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return b.width > 120 && b.height > 80 && (!clear(c.backgroundColor) || c.backgroundImage !== "none" || parseFloat(c.borderTopWidth) > 0); });
    const reach = Math.max(0, ...all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }));
    if (!says && !solid && reach < mid && hero.getBoundingClientRect().height > 300) out.push("The right half of the first screen is empty, or holds only a few thin lines. It's the first thing a visitor sees. Put something with facts there, such as the opening hours as a table, the price list, or the main offer in a frame: <div class=\"frame arch\"><p>…</p><b>…</b><p>…</p></div>");
  }
  if (hollow.length > 1) out.push(`${hollow.length} sections are a little text on the left with nothing on the right: ${hollow.slice(0, 4).map((s) => `"${(s.querySelector("h2, h3")?.textContent ?? "").trim().slice(0, 30)}"`).join(", ")}. Join two of them side by side (split), give one a scene, or leave one out`);
  if (h1) {
    const lines = Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight));
    if (lines > 4) out.push(`The headline runs to ${lines} lines on a desktop screen. Shorten it, or give it more width (hero wide)`);
  }
  // Blocks of the page that touch: the last thing in one and the first thing in the next.
  const edge = (e: Element, side: "top" | "bottom"): number => {
    const own = getComputedStyle(e), box = e.getBoundingClientRect();
    if (!e.children.length || parseFloat(own.borderTopWidth) > 0) return box[side];
    const inside = [...kids(e)].filter((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(c).position !== "absolute"; }).map((c) => edge(c, side));
    return inside.length ? (side === "top" ? Math.min(...inside) : Math.max(...inside)) : box[side];
  };
  const blocks = [...document.querySelectorAll("main > *, body > section, body > footer")].filter((b) => b.getBoundingClientRect().height > 40);
  const touching: string[] = [];
  for (let i = 1; i < blocks.length; i++) if (edge(blocks[i], "top") - edge(blocks[i - 1], "bottom") < 40) touching.push(`"${(blocks[i].querySelector("h1, h2, h3")?.textContent ?? blocks[i].tagName.toLowerCase()).trim().slice(0, 30)}"`);
  if (touching.length) out.push(`Too little space above ${touching.slice(0, 4).join(", ")}: it touches the part before it. Give every section 48px or more above and below`);
  const phones = [...(document.body.innerText.matchAll(/(?:\+\d{1,3}[ -]?)?\(?0?\d{2,5}\)?[ -]\d{3,4}[ -]\d{3,4}\b/g))].map((m) => m[0]);
  const digits = (t: string) => t.replace(/\D/g, "").slice(-9), linked = [...document.querySelectorAll<HTMLAnchorElement>("a[href^='tel:'], a[href^='sms:']")].map((a) => digits(a.href));
  const plainNumber = phones.find((p) => !linked.includes(digits(p)));
  if (plainNumber) out.push(`${plainNumber} can't be tapped to call. Make it a link: <a href="tel:${plainNumber.replace(/[^\d+]/g, "")}">`);
  const brand = document.querySelector("header a, header .brand")?.textContent?.trim() ?? "", name = document.title.split(/\s[|–—-]\s|,|:/)[0].trim();
  if (brand && name.length > brand.length && name.toLowerCase().startsWith(brand.toLowerCase()) && !document.body.innerText.toLowerCase().includes(name.toLowerCase())) out.push(`The full name "${name}" is only in the tab title; the page itself says "${brand}". Write the full name in the header`);
  const toggle = [...document.querySelectorAll("header button")].find((b) => !b.hasAttribute("aria-expanded") && /menu|nav|toggle|☰/i.test(`${b.textContent} ${b.className} ${b.id} ${b.getAttribute("aria-label")}`));
  if (toggle) out.push("Your menu button has no aria-expanded, so screen readers can't tell if it is open. Delete the button and its script: the kit adds a Menu button on phones that also closes with Escape");
  // Sentences that only repeat their heading, brochure words, and talk about the website itself.
  const FILLER = new Set("about above add adds added after also and any are available away can come comes during each enjoy every experience first for from fully have here into its join make made more offer offers one our out over per person place please spend stay stays take that the their them then there these they this three time two under use visit want when where which while will with you your".split(" "));
  const stems = (t: string) => (t.toLowerCase().match(/[a-z\u00c0-\u024f]{3,}/g) ?? []).filter((w) => !FILLER.has(w)).map((w) => w.slice(0, 5));
  const flat: string[] = [], siteName = stems(`${document.querySelector(".brand")?.textContent ?? ""} ${document.title.split(/[|–—]/).at(-1) ?? ""}`);
  for (const h of document.querySelectorAll("main h2, main h3")) {
    const p = h.nextElementSibling;
    if (p?.tagName !== "P" || !(p.textContent ?? "").trim() || /[£$€\d@]/.test(p.textContent ?? "")) continue;
    const said = new Set([...stems(h.textContent ?? ""), ...siteName]), left = stems(p.textContent ?? "").filter((w) => !said.has(w));
    if (left.length < 2) flat.push(p.textContent!.trim());
  }
  if (flat.length) out.push(`These lines only repeat their heading: "${flat.slice(0, 5).join('", "')}". Rewrite each: what does the visitor do, notice or get to stop doing because of it, and what is the small honest catch? Use only the user's facts and what is true of any such thing`);
  const read = [...document.querySelectorAll("main h1, main h2, main h3, main p")].filter((e) => !e.closest("form")).map((e) => e.textContent ?? "").join("\n");
  const worn = [...new Set((read.match(/\b(?:nestled|unwind|unplug|recharge|rejuvenate|getaway|hidden gem|breathtaking|stunning|immerse|tranquil(?:ity)?|picturesque|embrace|discover|indulge|escape the|perfect (?:for|place|spot)|something for everyone|memories|step (?:into|outside|away)|look no further|passionate about|high[- ]quality|a warm welcome|welcome to)\b/gi) ?? []).map((w) => w.toLowerCase()))];
  if (worn.length) out.push(`Brochure words any competitor could use: ${worn.slice(0, 8).join(", ")}. Say the plain, particular thing instead`);
  const meta = read.match(/[^.!?\n]*\b(?:filter by|use the (?:filter|form)|the (?:list|page|total|form) (?:below |above )?(?:shows|updates?|will update|adds)|prices (?:below|above)|listed below|tick the|this (?:page|site|website))\b[^.!?\n]*/gi);
  if (meta && meta.length > 1) out.push(`These sentences describe the website instead of the business: "${meta.slice(0, 3).map((m) => m.trim()).join('", "')}". Cut them; the controls explain themselves`);
  const tick = [...document.querySelectorAll("form[data-filter] label")].find((l) => l.querySelector("input[type=checkbox]") && /\b(?:welcome|allowed|friendly|permitted)\b/i.test(l.textContent ?? ""));
  if (tick) out.push(`The tick box "${tick.textContent!.trim()}" speaks for the business. Word it as the visitor's own situation, such as "Bringing a dog"`);
  const bare = [...document.querySelectorAll("main h2")].map((h) => (h.textContent ?? "").trim()).filter((t) => /^(?:our |the )?(?:(?:services?|prices?|pricing|rates|lessons?|menu|about|contact|book(?:ings?)?|visit|find|hours|opening hours|location|details|information|get in touch|faqs?|products?|workshop)(?: us| me| now| a \w+)?(?: ?(?:&|and|,) ?)?)+$/i.test(t));
  if (bare.length > 2) out.push(`These headings are only labels: "${bare.slice(0, 5).join('", "')}". Rewrite two of them to say something about this business, with its own facts, such as "Same day for £25, three days for the works"`);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (/^\s*\||\|\s*$/.test(walk.currentNode.nodeValue ?? "") && walk.currentNode.parentElement?.getClientRects().length) { out.push('There is a loose "|" between items. Take it out and use spacing'); break; }
  return out;
}

/** Short links and buttons in the header that wrap onto two lines or touch each other. */
function findCramped(): string[] {
  const header = document.querySelector("body > header, header");
  if (!header) return [];
  const items = [...header.querySelectorAll<HTMLElement>("a, button")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= 0 && (e.textContent ?? "").trim() !== "" && b.top < 200; });
  const name = (e: HTMLElement) => `"${(e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30)}"`;
  const out: string[] = [];
  const brand = header.querySelector(".brand") ?? items[0]; // a long business name may take two lines
  for (const e of items) {
    if (e === brand && !/\d{3}/.test(e.textContent ?? "")) continue;
    const range = document.createRange(); range.selectNodeContents(e);
    const lines = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.bottom / 8)));
    if ((e.textContent ?? "").trim().length <= 24 && e.children.length === 0 && lines.size > 1) out.push(`${name(e)} breaks onto two lines`);
  }
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1].getBoundingClientRect(), b = items[i].getBoundingClientRect();
    const sameRow = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 8;
    if (sameRow && b.left - a.right < 6 && b.left >= a.left) out.push(`${name(items[i - 1])} touches ${name(items[i])}`);
  }
  return out.slice(0, 4);
}

/** The page's HTML followed by its own stylesheets and scripts. */
function siteText(root: Root, file: string): string {
  const html = fs.readFileSync(file, "utf8");
  const own = [...html.matchAll(/<(?:link[^>]+href|script[^>]+src)=["']([^"':]+\.(?:css|js))["']/gi)].map((m) => resolveLocal(root, path.dirname(file), `/${m[1].replace(/^\.?\//, "")}`)).filter((f) => f !== null).map((f) => fs.readFileSync(f, "utf8"));
  return [html, ...own].join("\n");
}

export function formatPageReport(given: string, r: PageReport): string {
  const block = (title: string, items: string[]) => (items.length ? `\n${title}\n${items.map((i) => `- ${i}`).join("\n")}\n` : "");
  return [
    `Checked ${given} at 320, 390, 500, 768 and 1280 pixels wide.`,
    block("MUST FIX", r.broken),
    r.quiet && !r.claims.length ? "" : block("CLAIMS: compare with the user's own message. Delete each one they didn't give you", [
      ...(r.claims.length ? [`Found: "${r.claims.slice(0, 16).join('", "')}"`] : []),
      "Reread the page's text too: what each service includes, promises, badges, history. If the user didn't say it, it goes",
    ]),
    block("SHOULD FIX", r.improve),
    block("COMMON HABITS OF GENERATED SITES (change each one, or have a reason from the brief)", r.habits),
    block("Facts", r.facts),
    r.broken.length + r.improve.length === 0 ? "\nNo mechanical faults. That doesn't make it good: look at the screenshots and judge it." : "",
  ].join("");
}

export interface Shot { label: string; jpeg: Buffer }

/** Up to three consecutive slices of the page, so text stays legible to the model. */
export async function viewPage(root: Root, given: string, size: "phone" | "desktop", from: number, o: PageOptions): Promise<{ note: string; shots: Shot[] }> {
  const file = root.existing(given);
  const browser = await launch();
  try {
    const { page } = await open(browser, root, file, o, size === "phone" ? { viewport: VIEWS.phone, isMobile: true, hasTouch: true } : { viewport: VIEWS.desktop });
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    const { width, height } = VIEWS[size];
    const slice = size === "phone" ? 1500 : 1400;
    const start = Math.min(Math.max(0, from), Math.max(0, total - 1));
    const shots: Shot[] = [];
    let y = start;
    if (y === 0) { shots.push({ label: `first screen, 0 to ${height}px`, jpeg: await page.screenshot({ type: "jpeg", quality: 72 }) }); y = height; }
    while (y < total && shots.length < 3) {
      const h = Math.min(slice, total - y);
      shots.push({ label: `${y} to ${y + h}px`, jpeg: await page.screenshot({ type: "jpeg", quality: 72, fullPage: true, clip: { x: 0, y, width, height: h } }) });
      y += h;
    }
    return { note: `${size} view (${width}px wide). The page is ${total}px tall. ${y < total ? `Call again with from=${y} to see the rest.` : "This is the end of the page."}`, shots };
  } finally {
    await browser.close();
  }
}

/** Render an HTML file as a picture, for social posts, ads and posters. */
export async function pageImage(root: Root, given: string, width: number, height: number, o: PageOptions): Promise<{ png: Buffer; warnings: string[] }> {
  const file = root.existing(given);
  const browser = await launch();
  try {
    const { page, traffic } = await open(browser, root, file, o, { viewport: { width, height } });
    const warnings: string[] = [];
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
    if (size[0] > width + 1 || size[1] > height + 1) warnings.push(`the content is ${size[0]}×${size[1]}px, so part of it is cut off`);
    warnings.push(...await page.evaluate(findCollisions));
    if (traffic.missing.size) warnings.push(`missing files: ${[...traffic.missing].join(", ")}`);
    if (traffic.blocked.size) warnings.push(`blocked: ${[...traffic.blocked].slice(0, 3).join(", ")}`);
    return { png: await page.screenshot({ type: "png" }), warnings };
  } finally {
    await browser.close();
  }
}

/** An A4 PDF of a page we made ourselves. It has no scripts and nothing to fetch, so both are off. Null when there's no browser. */
export async function pagePdf(html: string): Promise<{ pdf: Buffer; pages: number; filled: number } | null> {
  let browser: Browser;
  try { browser = await launch(); } catch { return null; }
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(html);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="font:8px Arial;color:#52606d;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
    // How many pages' worth of text there is, at the width and height the margins leave on A4 (172 × 262 mm).
    await page.setViewportSize({ width: 650, height: 990 });
    await page.emulateMedia({ media: "print" });
    const filled = (await page.evaluate(() => document.body.getBoundingClientRect().height)) / 990;
    return { pdf, filled, pages: (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length };
  } finally {
    await browser.close();
  }
}

// ---------- runs inside the page; must not refer to anything outside its own body ----------

/** On a poster or ad: lines of text that something covers, that run into other text, or that cross the edge of a drawing. */
function findCollisions(): string[] {
  const all = document.createElement("style");
  all.textContent = "* { pointer-events: auto !important; }";
  document.head.append(all);
  const lines: { text: string; from: Element; r: DOMRect }[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const from = n.parentElement!, text = n.textContent!.trim(), style = getComputedStyle(from);
    if (!text || /^(?:STYLE|SCRIPT|TITLE)$/i.test(from.tagName) || style.visibility === "hidden" || Number(style.opacity) < 0.3 || from.closest("[aria-hidden=true]")) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width > 8 && r.height > 8) lines.push({ text: text.length > 50 ? `${text.slice(0, 49)}…` : text, from, r });
  }
  const covered = new Set<string>(), crossed = new Set<string>(), touching = new Set<string>();
  for (const { text, from, r } of lines) {
    let hidden = 0, onDrawing = 0, seen = 0;
    for (let i = 0; i < 12; i++) for (const down of [0.35, 0.65]) {
      const x = r.left + (r.width * (i + 0.5)) / 12, y = r.top + r.height * down;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const stack = document.elementsFromPoint(x, y), at = stack.findIndex((e) => e === from);
      seen++;
      if (at < 0) continue;
      const paints = (e: Element) => { const c = getComputedStyle(e); return e instanceof SVGGeometryElement || e instanceof HTMLImageElement || c.backgroundImage !== "none" || !/^rgba\(.*, 0\)$|^transparent$/.test(c.backgroundColor); };
      if (stack.slice(0, at).some((e) => !from.contains(e) && !e.contains(from) && paints(e))) hidden++;
      else if (!(from instanceof SVGElement) && stack.slice(at + 1).some((e) => e instanceof SVGGeometryElement)) onDrawing++;
    }
    if (hidden) covered.add(text);
    // Text that lies wholly on a drawing is usually meant to; text that runs across its edge isn't.
    else if (onDrawing && onDrawing < seen * 0.8) crossed.add(text);
  }
  lines.forEach((a, i) => lines.slice(i + 1).forEach((b) => {
    if (a.from === b.from || a.from.contains(b.from) || b.from.contains(a.from)) return;
    const wide = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), high = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (wide > 4 && high > 0.35 * Math.min(a.r.height, b.r.height)) touching.add(`"${a.text}" and "${b.text}"`);
  }));
  all.remove();
  const some = (s: Set<string>) => [...s].slice(0, 4).map((t) => (t.startsWith('"') ? t : `"${t}"`)).join("; ");
  return [
    ...(covered.size ? [`something covers this text: ${some(covered)}`] : []),
    ...(touching.size ? [`these lines of text overlap: ${some(touching)}`] : []),
    ...(crossed.size ? [`this text runs across the edge of a drawing: ${some(crossed)}`] : []),
  ];
}

function findOverflow() {
  const by = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (by <= 1) return null;
  const limit = document.documentElement.clientWidth + 1;
  const name = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : ""}`;
  const clipped = (e: Element) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return true; return false; };
  const wide = [...document.body.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > limit && !clipped(e); });
  // The outermost wide element is the one whose rule needs changing.
  const outer = wide.filter((e) => !e.parentElement || !wide.includes(e.parentElement));
  return { by, who: [...new Set(outer.map(name))].slice(0, 4) };
}

function inspectPhone() {
  const broken: string[] = [], improve: string[] = [], facts: string[] = [];
  const text = [...document.querySelectorAll("p, li, dd, td")].filter((e) => (e.textContent ?? "").trim().length > 80 && e.getClientRects().length);
  const small = text.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 15.5);
  if (small.length) improve.push(`${small.length} running-text block${small.length > 1 ? "s are" : " is"} under 16px on a phone (smallest ${Math.min(...small.map((e) => parseFloat(getComputedStyle(e).fontSize)))}px)`);
  const squeezed = [...document.querySelectorAll<HTMLElement>("body *")].find((e) => { const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue ?? "").join("").trim(); const b = e.getBoundingClientRect(); return own.length > 40 && b.width > 20 && b.width < 110 && b.height > 100; });
  if (squeezed) improve.push(`On a phone this text is squeezed into a column ${Math.round(squeezed.getBoundingClientRect().width)}px wide: "${(squeezed.textContent ?? "").trim().slice(0, 40)}…". Give it the full width there`);
  const labels = [...document.querySelectorAll("svg text")].map((e) => { const m = (e as SVGGraphicsElement).getScreenCTM(); return parseFloat(getComputedStyle(e).fontSize) * (m ? Math.hypot(m.a, m.b) : 1); }).filter((n) => n > 0);
  if (labels.length && Math.min(...labels) < 11) improve.push(`The labels in a drawing shrink to ${Math.round(Math.min(...labels))}px on a phone, too small to read. Build it from HTML and CSS instead of SVG, so the text keeps its size`);
  const h1 = document.querySelector("h1");
  if (h1) { const r = h1.getBoundingClientRect(); if (r.height > innerHeight * 0.55) improve.push(`The main heading fills ${Math.round((r.height / innerHeight) * 100)}% of a phone screen. Make it smaller there`); }
  const act = [...document.querySelectorAll("main a, main button, header a, header button, body a, body button")].find((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.width > 60 && r.height >= 32 && (s.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(s.borderTopWidth) > 0) && r.bottom <= innerHeight; });
  facts.push(act ? `First button on a phone's first screen: "${(act.textContent ?? "").trim().slice(0, 40)}"` : "No button-like link on a phone's first screen");
  const fixed = [...document.querySelectorAll("body *")].filter((e) => { const p = getComputedStyle(e).position; return (p === "fixed" || p === "sticky") && e.getBoundingClientRect().height > innerHeight * 0.25 && e.getBoundingClientRect().width > innerWidth * 0.5 && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).pointerEvents !== "none"; });
  if (fixed.length) improve.push("Something fixed or sticky covers over a quarter of a phone screen");
  return { broken, improve, facts };
}

function inspectDocument() {
  const broken: string[] = [], improve: string[] = [], habits: string[] = [], facts: string[] = [];
  const all = [...document.body.querySelectorAll<HTMLElement>("*")].filter((e) => !["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(e.tagName) && !e.closest("svg"));
  const shown = all.filter((e) => e.getClientRects().length > 0);
  const own = (e: Element) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join("").trim();
  const textual = shown.filter((e) => own(e));
  const cs = (e: Element) => getComputedStyle(e);
  const clip = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 50 ? `${t.slice(0, 49)}…` : t; };
  const list = (a: string[], n = 5) => a.slice(0, n).map((s) => `"${clip(s)}"`).join(", ") + (a.length > n ? ` and ${a.length - n} more` : "");

  // Head
  if (!document.title.trim()) broken.push("No <title>");
  if (!document.querySelector('meta[name="viewport"]')) broken.push('No viewport meta tag, so phones show a shrunken desktop page');
  if (!document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim()) improve.push("No meta description (the text search results show)");
  if (!document.querySelector('link[rel~="icon"]')) improve.push('No favicon. An inline SVG works: <link rel="icon" href="data:image/svg+xml,...">');

  // Things that never appeared
  const hidden = textual.filter((e) => { for (let p: Element | null = e; p; p = p.parentElement) if (parseFloat(cs(p).opacity) < 0.05) return true; return false; });
  if (hidden.length) broken.push(`Text still invisible (opacity 0) after scrolling the whole page: ${list(hidden.map(own))}`);
  const cut = textual.filter((e) => { const s = cs(e); return (s.overflowX === "hidden" || s.overflowX === "clip") && s.textOverflow !== "ellipsis" && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 20; });
  if (cut.length) broken.push(`Text cut off by its box: ${list(cut.map(own))}`);

  // Links and buttons
  const links = [...document.querySelectorAll<HTMLAnchorElement>("a")];
  // The name at the top of a one-page site may link to "#", which goes back to the top.
  const home = document.querySelector("header a[href]:not([href^='#main'])");
  const dead = links.filter((a) => a !== home || a.getAttribute("href") !== "#").filter((a) => { const h = a.getAttribute("href"); return h === null || h === "" || h === "#" || /^javascript:/i.test(h); });
  if (dead.length) broken.push(`Links that go nowhere: ${list(dead.map((a) => a.textContent || a.getAttribute("aria-label") || "(no text)"))}`);
  const lost = links.filter((a) => { const h = a.getAttribute("href") ?? ""; if (!/^#./.test(h)) return false; try { return !document.getElementById(decodeURIComponent(h.slice(1))) && h !== "#top"; } catch { return true; } });
  if (lost.length) broken.push(`Links to a section that isn't on the page: ${[...new Set(lost.map((a) => a.getAttribute("href")))].slice(0, 6).join(", ")}`);
  const rooted = links.filter((a) => /^\/(?!\/)/.test(a.getAttribute("href") ?? ""));
  if (rooted.length) improve.push(`Links that start with "/" break when the file is opened from disk: ${[...new Set(rooted.map((a) => a.getAttribute("href")))].slice(0, 4).join(", ")}`);
  const vague = [...document.querySelectorAll("a, button")].filter((e) => /^(?:learn more|read more|click here|get started|explore|discover more|submit|find out more|here|more)\W*$/i.test((e.textContent ?? "").trim()));
  if (vague.length) improve.push(`Labels that don't say what happens: ${list(vague.map((e) => e.textContent ?? ""))}`);

  // Images
  const imgs = [...document.images];
  const gone = imgs.filter((i) => i.complete && !i.naturalWidth && i.getAttribute("src"));
  if (gone.length) broken.push(`Images that don't load: ${gone.slice(0, 5).map((i) => i.getAttribute("src")?.slice(0, 60)).join(", ")}`);
  const shifty = imgs.filter((i) => i.naturalWidth && !(i.getAttribute("width") && i.getAttribute("height")) && cs(i).aspectRatio === "auto");
  if (shifty.length) improve.push(`${shifty.length} image${shifty.length > 1 ? "s have" : " has"} no width and height attributes, so the page jumps while loading`);
  const blurry = imgs.filter((i) => i.naturalWidth && !/\.svg|svg\+xml/.test(i.currentSrc) && i.getBoundingClientRect().width > i.naturalWidth * 1.3);
  if (blurry.length) improve.push(`Stretched, blurry images: ${blurry.slice(0, 4).map((i) => i.getAttribute("src")?.slice(0, 60)).join(", ")}`);

  // Leftovers
  const body = document.body.innerText;
  const left = [...body.matchAll(/lorem ipsum|\bTODO\b|\[[A-Za-z][^\]\n]{2,60}\]|\b(?:your (?:company|tagline|name) here)\b|\(?555\)?[ -]\d{3}[ -]?\d{4}|\bexample\.com\b/gi)].map((m) => m[0]);
  if (left.length) facts.push(`Placeholders the user must replace (list them when you hand over): ${list([...new Set(left)], 10)}`);

  // Type
  const paras = shown.filter((e) => e.tagName === "P" && (e.textContent ?? "").trim().length > 160);
  const wide = paras.filter((e) => { const s = cs(e), lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2, lines = Math.round(e.getBoundingClientRect().height / lh); return lines >= 2 && (e.textContent ?? "").trim().length / lines > 85; });
  if (wide.length) improve.push(`Lines of text over 85 characters long: ${list(wide.map((e) => e.textContent ?? ""), 3)}. Set max-width around 65ch`);
  const tight = paras.filter((e) => { const s = cs(e); return parseFloat(s.lineHeight) / parseFloat(s.fontSize) < 1.35; });
  if (tight.length) improve.push(`Running text with line height under 1.35: ${list(tight.map((e) => e.textContent ?? ""), 2)}`);
  const sizes = new Map<number, number>(), fams = new Map<string, number>();
  for (const e of textual) { const s = cs(e); const z = Math.round(parseFloat(s.fontSize) * 2) / 2; sizes.set(z, (sizes.get(z) ?? 0) + 1); const f = s.fontFamily.split(",")[0].replace(/["']/g, "").trim(); fams.set(f, (fams.get(f) ?? 0) + own(e).length); }
  const zs = [...sizes.keys()].sort((a, b) => a - b);
  facts.push(`Fonts: ${[...fams].sort((a, b) => b[1] - a[1]).map(([f]) => `${f}${/^(system-ui|sans-serif|serif|monospace|ui-|-apple)/.test(f) ? "" : [...document.fonts].some((x) => x.family.replace(/["']/g, "") === f && x.status === "loaded") ? " (loaded)" : " (not a loaded web font; shows only if installed)"}`).join(", ")}. Text sizes: ${zs.join(", ")}px`);
  if (zs.length > 9) improve.push(`${zs.length} different text sizes. Cut to 6 to 8 from one scale`);
  if (fams.size > 3) improve.push(`${fams.size} font families. Two is usually enough`);
  const h1s = shown.filter((e) => e.tagName === "H1"), h2s = shown.filter((e) => e.tagName === "H2");
  if (h1s.length > 1) improve.push(`${h1s.length} h1 headings. Use one`);
  if (h1s[0] && h2s.length) { const a = parseFloat(cs(h1s[0]).fontSize), b = Math.max(...h2s.map((e) => parseFloat(cs(e).fontSize))); if (a < b * 1.2) improve.push(`The main heading (${a}px) is hardly bigger than section headings (${b}px)`); }

  // Habits that make sites look generated
  const main = [...fams].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  if (fams.size === 1 && /^(inter|roboto|system-ui|-apple-system|arial|helvetica|open sans|poppins|segoe ui|sans-serif)$/i.test(main)) habits.push(`Everything is set in ${main}, the default choice`);
  if (textual.some((e) => { const s = cs(e); return s.backgroundClip === "text" || (s as unknown as Record<string, string>).webkitBackgroundClip === "text"; })) habits.push("Gradient-filled heading text");
  const hue = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number); if (!m || m.length < 3) return null; const [r, g, b] = m.map((v) => v / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; if (d < 0.15) return null; const h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
  const purple = shown.filter((e) => { const g = cs(e).backgroundImage; if (!g.includes("gradient")) return false; const hs = (g.match(/rgba?\([^)]+\)/g) ?? []).map(hue).filter((h) => h !== null); return hs.length >= 2 && hs.some((h) => h > 225 && h < 320) && hs.every((h) => h > 190 && h < 345); });
  if (purple.length) habits.push("Blue-to-purple gradient");
  const bg = cs(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
  const bgv = bg.length >= 3 && (bg[3] ?? 1) > 0 ? bg : [255, 255, 255];
  const cream = bgv[0] > 235 && bgv[0] - bgv[2] >= 6 && bgv[0] - bgv[2] < 45 && bgv[1] >= bgv[2] && bgv[0] >= bgv[1];
  const h1f = h1s[0] ? cs(h1s[0]).fontFamily : "";
  const serif = /serif/i.test(h1f.replace(/sans-serif/gi, "")) || /playfair|fraunces|cormorant|instrument serif|dm serif|lora|georgia/i.test(h1f);
  const warm = shown.some((e) => { const h = hue(cs(e).backgroundColor); return h !== null && h > 8 && h < 32 && e.getBoundingClientRect().width > 60; });
  if (cream && serif) habits.push(`Cream background with a serif headline${warm ? " and a terracotta or orange accent" : ""}, currently the most common generated look`);
  if (Math.max(...bgv.slice(0, 3)) < 30) habits.push("Near-black background. Does the setting call for dark?");
  const emoji = textual.filter((e) => /^\p{Extended_Pictographic}/u.test(own(e)) && !/^[©®™\d]/.test(own(e)));
  if (emoji.length) habits.push(`Emoji used as icons or bullets (${emoji.length}×)`);
  const eyebrow = textual.filter((e) => { const s = cs(e), n = own(e); return n.length < 45 && parseFloat(s.fontSize) <= 15 && parseFloat(s.letterSpacing) > 0.4 && (s.textTransform === "uppercase" || (n === n.toUpperCase() && /[A-Z]{3}/.test(n))) && !e.closest("nav, footer, table, button, a, dl, form"); });
  if (eyebrow.length >= 3) habits.push(`${eyebrow.length} small spaced-out capital labels: ${list(eyebrow.map(own), 4)}. Most say nothing the heading doesn't`);
  const numbered = textual.filter((e) => /^0\d\W*$/.test(own(e)));
  if (numbered.length >= 3) habits.push("Sections or cards numbered 01, 02, 03 without being a real sequence?");
  const cards = shown.filter((p) => { const k = [...kids(p)].filter((c) => c.getClientRects().length); if (k.length < 3 || k.length > 6) return false; const r = k.map((c) => c.getBoundingClientRect()); return k.every((c) => c.tagName === k[0].tagName && c.querySelector("h2,h3,h4") && c.querySelector("p")) && r.filter((x) => Math.abs(x.top - r[0].top) < 4 && Math.abs(x.width - r[0].width) < 3).length >= 3; });
  if (cards.length) habits.push(`${cards.length} row${cards.length > 1 ? "s" : ""} of identical cards (heading plus sentence, same width). Are those points really equal, and is a card the best shape for them?`);
  const secs = [...document.querySelectorAll("main > section, body > section, main > div")].filter((e) => e.getClientRects().length);
  const mid = secs.filter((s) => { const h = s.querySelector("h1,h2"); return h && cs(h).textAlign === "center"; });
  if (secs.length >= 4 && mid.length / secs.length > 0.6) habits.push(`${mid.length} of ${secs.length} sections have centred headings`);
  const accent = shown.filter((e) => { const s = cs(e); return parseFloat(s.borderLeftWidth) >= 3 && parseFloat(s.borderRightWidth) === 0 && parseFloat(s.borderTopLeftRadius) > 3 && e.tagName !== "BLOCKQUOTE"; });
  if (accent.length >= 2) habits.push("Rounded boxes with a coloured left edge");

  const local = [...new Set(links.map((a) => a.getAttribute("href") ?? "").filter((h) => h && !/^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(h)))];
  facts.push(`${body.split(/\s+/).filter(Boolean).length} words, ${secs.length || "no"} sections, ${imgs.length} images`);
  return { broken, improve, habits, facts, links: local };
}
