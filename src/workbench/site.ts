import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkPage, formatPageReport, viewPage, type PageOptions, type Shot } from "./page";
import type { Root } from "./root";
import { missingFacts } from "./honesty";
import { expandKit, hasMarker, KIT_JS } from "./site-kit";
import { builtPages, isLayout, LAYOUT, layoutFacts, PAGE_GUIDE, pageContent, plannedPages, prepareLayout, wrapPage } from "./site-pages";
import { bareScenes } from "./site-scenes";

export interface SiteFile { path?: string; content: string }
export interface SiteEdit { path: string; find: string; replace: string }

const WRAPPED = z.object({
  files: z.array(z.object({ path: z.string().max(500).optional(), content: z.string().max(400_000) })).max(30).default([]),
  edits: z.array(z.object({ path: z.string().min(1).max(500), find: z.string().min(1).max(20_000), replace: z.string().max(100_000) })).max(60).default([]),
});

/**
 * Smaller models sometimes wrap the files in an object of their own ("site": {"files": […]}).
 * Take them from there, and refuse any other stray argument: dropping it silently would leave
 * the model believing its files were saved.
 */
export function siteInput(input: { page?: string; files?: SiteFile[]; edits?: Partial<SiteEdit>[]; facts?: string[]; [key: string]: unknown }): { page: string; files: SiteFile[]; edits: SiteEdit[]; facts: string[] } {
  const { files = [], edits: given = [], facts = [], ...rest } = input;
  delete rest.page;
  const edits = (given as (Partial<SiteEdit> & { old?: string; new?: string })[]).map((e): SiteEdit => {
    const find = e.find ?? e.old, replace = e.replace ?? e.new;
    if (!e.path || !find || replace === undefined) throw new Error('Nothing was saved. Each edit needs "path", "find" (exact text that appears once) and "replace".');
    return { path: e.path, find, replace };
  });
  const page = input.page || [...files, ...edits].map((f) => f.path ?? "").find((p) => /\.html?$/i.test(p) && path.basename(p) !== LAYOUT) || "index.html";
  for (const [key, value] of Object.entries(rest)) {
    const inner = typeof value === "object" && value !== null && ("files" in value || "edits" in value) ? WRAPPED.safeParse(value) : null;
    if (!inner?.success) throw new Error(`Nothing was saved. save_site has no argument "${key}". Send {"page": "${page}", "files": [{"path": "…", "content": "…"}]} with files and edits at the top level.`);
    files.push(...inner.data.files);
    edits.push(...inner.data.edits);
  }
  return { page, files, edits, facts };
}

/** Text files a website is made of. */
const SITE_FILES = [".html", ".css", ".js", ".svg", ".json", ".txt", ".xml", ".md", ".webmanifest"];

/** Where the text stands, letting spaces, line breaks and quote marks differ. Null unless there is exactly one place. */
function looseMatch(text: string, find: string): string | null {
  const parts = find.trim().split(/\s+/).filter(Boolean);
  if (parts.join("").length < 6) return null;
  const word = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/["'“”‘’]/g, "[\"'“”‘’]").replace(/([><;{}:,])(?=.)/g, "$1\\s*");
  const found = [...text.matchAll(new RegExp(parts.map(word).join("\\s*"), "g"))];
  return found.length === 1 ? found[0][0] : null;
}

/** The lines most like the text that wasn't found, so the next try can copy them. */
function nearest(text: string, find: string): string {
  const words = new Set((find.toLowerCase().match(/[\p{L}\p{N}#-]{3,}/gu) ?? []));
  let best = "", score = 0;
  for (const line of text.split("\n")) {
    if (line.length > 2000) continue;
    const own = new Set(line.toLowerCase().match(/[\p{L}\p{N}#-]{3,}/gu) ?? []), n = [...words].filter((w) => own.has(w)).length / Math.sqrt(own.size + 4);
    if (n > score) { score = n; best = line; }
  }
  return best.trim().slice(0, 400);
}

interface Saved { files: string[]; notes: string[]; layoutDir?: string; newLayout: boolean }

/**
 * Work everything out first, then write. An edit that can't be placed, like a file that can't be
 * used, is left out and reported with the text that is really there: sending four good edits again
 * because of a fifth costs a free key's user a request each time.
 */
export function saveSiteFiles(root: Root, files: SiteFile[], edits: SiteEdit[], facts: string[] = []): Saved {
  const pending = new Map<string, string>(), notes: string[] = [];
  const failed: string[] = [];
  let newLayout = false, layoutDir: string | undefined, placed = 0;
  for (const f of files) {
    if (!f.path) { notes.push(`One file had no path, so it was NOT saved. It starts "${f.content.replace(/<!doctype[^>]*>|<head\b[\s\S]*?<\/head>|<style\b[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim().slice(0, 60)}". Send only that one again, with its path.`); continue; }
    const target = root.writable(f.path, SITE_FILES);
    pending.set(isLayout(target, f.content) ? path.join(path.dirname(target), LAYOUT) : target, f.content);
  }
  const current = (target: string, given: string) => pending.get(target) ?? (/\.html?$/i.test(target) ? bareScenes(root.read(given)) : root.read(given));
  for (const e of edits) {
    let target = root.writable(e.path, SITE_FILES), now = current(target, e.path);
    // In a larger site the header and styles live in shared files; an edit aimed at the wrong one is still clear.
    const dir = path.dirname(target), inLayout = fs.existsSync(path.join(dir, LAYOUT)) || pending.has(path.join(dir, LAYOUT));
    const its = (t: string, text: string) => (/\.html?$/i.test(t) && path.basename(t) !== LAYOUT ? pageContent(text).includes(e.find) || /<title|name=["']description/i.test(e.find) : text.includes(e.find));
    if (inLayout && !its(target, now)) {
      const other = [LAYOUT, "site.css"].map((f) => path.join(dir, f)).find((f) => f !== target && (pending.has(f) || fs.existsSync(f)) && its(f, current(f, root.relative(f))));
      if (other) { target = other; now = current(other, root.relative(other)); notes.push(`The edit to ${path.basename(e.path)} was made in ${path.basename(other)}, which holds that part for every page.`); }
    }
    const count = e.find ? now.split(e.find).length - 1 : 0;
    // After an interruption the same call can arrive twice; what it asks for is already there.
    if (count === 0 && e.replace.length > 12 && now.split(e.replace).length === 2) { placed++; notes.push(`An edit to ${path.basename(e.path)} was already made.`); continue; }
    const at = count === 1 ? e.find : count === 0 ? looseMatch(now, e.find) : null;
    if (!at) {
      const near = count ? "" : nearest(now, e.find);
      failed.push(`In ${e.path}, the text to find ${count ? `appears ${count} times; include more of the surrounding text` : "isn't there"}: ${JSON.stringify(e.find.slice(0, 80))}.${near ? ` The nearest line in the file is: ${near}` : ""}`);
      continue;
    }
    placed++;
    pending.set(target, now.replace(at, () => e.replace));
  }
  if (failed.length) {
    const some = failed.map((f) => `\n- ${f}`).join("");
    if (!placed && !files.length) throw new Error(`Nothing was saved. ${failed.length === 1 ? "The edit" : `None of the ${failed.length} edits`} could be placed.${some}\nSend it again with text copied from the file.`);
    notes.push(`NOT MADE: ${failed.length} of ${edits.length} edits. Everything else is saved. Send only ${failed.length === 1 ? "this one" : "these"} again, with text copied from the file.${some}`);
  }

  const out = new Map<string, string>();
  const dirs = new Set([...pending.keys()].map((t) => path.dirname(t)));
  const layouts = new Map<string, string>();
  for (const dir of dirs) {
    const file = path.join(dir, LAYOUT), onDisk = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : undefined;
    let raw = pending.get(file);
    if (raw === undefined) { if (onDisk) { layouts.set(dir, onDisk); layoutDir = dir; } continue; }
    pending.delete(file);
    // A stylesheet or script sent beside the layout goes into the shared files with the rest.
    raw = raw.replace(/<link\b[^>]*\bhref=["']([^"':]+\.css)["'][^>]*>|<script\b[^>]*\bsrc=["']([^"':]+\.js)["'][^>]*>\s*<\/script>/gi, (tag, css?: string, js?: string) => {
      const beside = path.join(dir, css ?? js ?? ""), sent = pending.get(beside);
      if (sent === undefined) return tag;
      pending.delete(beside);
      return css ? `<style>\n${sent}\n</style>` : `<script>${sent}</script>`;
    });
    const made = prepareLayout(raw, facts.length ? facts : layoutFacts(onDisk ?? ""));
    for (const [name, text] of [["site.css", made.css], ["site.js", made.js]] as const) {
      if (!text) continue;
      const f = path.join(dir, name), old = !text.includes("site-kit") && fs.existsSync(f) ? `${fs.readFileSync(f, "utf8").trim()}\n\n` : "";
      out.set(f, old + text);
    }
    out.set(file, made.layout); layouts.set(dir, made.layout); layoutDir = dir; newLayout ||= onDisk === undefined;
    for (const page of fs.existsSync(dir) ? builtPages(dir) : []) if (!pending.has(path.join(dir, page))) out.set(path.join(dir, page), wrapPage(made.layout, page, pageContent(bareScenes(fs.readFileSync(path.join(dir, page), "utf8")))));
  }
  for (const [target, raw] of pending) {
    const layout = layouts.get(path.dirname(target)), html = /\.html?$/i.test(target);
    if (html && layout) out.set(target, wrapPage(layout, target, pageContent(raw)));
    else {
      if (html && /^\s*<!--\s*title:/i.test(raw)) notes.push(`${root.relative(target)} is content only, and there is no ${LAYOUT} in its folder, so it has no header or styles. Save ${LAYOUT}, with the header, footer and <!-- page --> inside <main>, then send this page again.`);
      out.set(target, html || /\.css$/i.test(target) ? expandKit(raw) : /\.js$/i.test(target) && hasMarker(raw) ? raw.replace(/\/\*\s*site-kit[^*]*\*\//, () => KIT_JS) : raw);
    }
  }
  for (const [target, content] of out) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return { files: [...out.keys()], notes, layoutDir, newLayout };
}

/**
 * Save, check and photograph a site in one call. An agent pays one model request per step, and
 * free keys allow only a few a day, so the usual write, check, look round is a single tool.
 * For a site with several pages the answer also says which pages are still missing, so the work
 * can carry on from what is on disk after any failure.
 */
export async function saveSite(root: Root, o: PageOptions & { page: string; files: SiteFile[]; edits: SiteEdit[]; facts?: string[] }): Promise<{ text: string; shots: Shot[] }> {
  const { files, notes, layoutDir, newLayout } = saveSiteFiles(root, o.files, o.edits, o.facts);
  const names = files.map((f) => root.relative(f)).join(", ");
  const noted = notes.map((n) => `\n${n}`).join("");
  // A call that only asks for a check still belongs to the larger site.
  const beside = path.dirname(root.writable(o.page, SITE_FILES)), dir = layoutDir ?? (fs.existsSync(path.join(beside, LAYOUT)) ? beside : undefined);
  if (dir) return saveLargerSite(root, o, dir, newLayout, files, `Saved ${names || "nothing new"}.${noted}`);
  let page: string;
  try { page = root.existing(o.page); } catch {
    throw new Error(files.length ? `Saved ${names}, but there is no page "${o.page}" to check. Set page to the .html file you saved.${noted}` : `Nothing was saved${notes.length ? `.${noted}` : `, because no files were sent, and "${o.page}" doesn't exist yet. Send it in files: [{"path": "${o.page}", "content": "…"}].`}`);
  }
  const head = `Saved ${names || "nothing new"}.${noted}\nTo see it, open this file in a browser: ${page}\n\n`;
  const r = await inspect(root, o.page, o, 3);
  return { text: head + r.text, shots: r.shots };
}

/** Check one page and photograph it, all at once: the user is waiting. */
async function inspect(root: Root, page: string, o: PageOptions, shotsEach: number): Promise<{ text: string; shots: Shot[] }> {
  try {
    const [checked, desktop, phone] = await Promise.all([checkPage(root, page, o), viewPage(root, page, "desktop", 0, o), viewPage(root, page, "phone", 0, o)]);
    const shots: Shot[] = [];
    let views = "";
    for (const [size, v] of [["desktop", desktop], ["phone", phone]] as const) {
      views += `\n${v.note.replace("Call again with", "Use view_page with")}`;
      shots.push(...v.shots.slice(0, size === "phone" && shotsEach < 3 ? 1 : shotsEach).map((s) => ({ ...s, label: `${shotsEach < 3 ? `${path.basename(page)} ` : ""}${size}, ${s.label}` })));
    }
    return { text: `${formatPageReport(page, { ...checked, quiet: o.unwritten !== undefined && !/index\.html?$/i.test(page) })}\n${shotsEach < 3 ? "" : views}`, shots };
  } catch (e) {
    return { text: `The files are saved, but the page could NOT be checked: ${(e as Error).message}\nTell the user it hasn't been checked in a browser. Trying again won't help.\n`, shots: [] };
  }
}

async function saveLargerSite(root: Root, o: PageOptions & { page: string; files: SiteFile[]; edits: SiteEdit[] }, dir: string, isNew: boolean, saved: string[], head: string): Promise<{ text: string; shots: Shot[] }> {
  const layout = fs.readFileSync(path.join(dir, LAYOUT), "utf8"), facts = layoutFacts(layout);
  const planned = plannedPages(layout), left = planned.filter((p) => !fs.existsSync(path.join(dir, p)));
  // Pages sent or edited in this call; after a change to the shared files, the page that was named.
  const touched = new Set([...o.files, ...o.edits].map((f) => path.basename(f.path ?? "")));
  let check = saved.filter((f) => /\.html?$/i.test(f) && path.basename(f) !== LAYOUT && touched.has(path.basename(f)));
  if (!check.length) { const named = path.join(dir, path.basename(o.page)); check = [named, ...builtPages(dir).map((p) => path.join(dir, p))].filter((f) => path.basename(f) !== LAYOUT && fs.existsSync(f)).slice(0, 1); }
  const shots: Shot[] = [];
  const html = builtPages(dir).map((p) => fs.readFileSync(path.join(dir, p), "utf8")).join("\n");
  let text = `${head}\nTo see the site, open this file in a browser: ${path.join(dir, planned[0] ?? "index.html")}\n`;
  text += left.length ? `\nSTILL TO WRITE: ${left.join(", ")}. The site isn't finished, so don't tell the user it is. Next, send ${left.slice(0, 2).join(" and ")}${check.length ? ", with any fixes to the page below as edits in the same call" : ""}.\n` : "\nEvery page in the menu is saved.\n";
  if (!left.length) {
    const all = builtPages(dir).map((p) => bareScenes(fs.readFileSync(path.join(dir, p), "utf8")).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&pound;/g, "£").replace(/&amp;/g, "&").replace(/&(?:rsquo|#39|apos);/g, "'")).join("\n");
    const m = missingFacts(facts, all);
    if (m.gone.length) text += `MUST FIX: facts from the user's request that are on no page: "${m.gone.join('", "')}".\n`;
  }
  // Things sold beside a stay belong in its price, or the total is wrong.
  const stay = html.match(/<form\b[^>]*data-(?:email|min-nights)[^>]*>(?:(?!<\/form>)[\s\S])*type=["']date["'](?:(?!<\/form>)[\s\S])*type=["']date["'][\s\S]*?<\/form>/i)?.[0];
  const priced = [/<li\b[^>]*>\s*<b>([^<]+)<\/b>(?:(?!<\/li>)[\s\S])*?[£$€]\d/gi, /<article\b(?:(?!<\/article>)[\s\S])*?<h[23]\b[^>]*>([^<]+)<\/h[23]>(?:(?!<\/article>)[\s\S])*?[£$€]\d/gi];
  const extras = stay && !left.length ? [...new Set(priced.flatMap((re) => [...html.matchAll(re)].map((m) => m[1].trim())))].filter((n) => !stay.toLowerCase().includes(n.toLowerCase())) : [];
  if (extras.length) text += `\nSHOULD FIX: the booking form can't add ${extras.slice(0, 8).join(", ")}, so its total leaves them out. Give each a tick box, such as <label class="full"><input type="checkbox" name="…" data-price="18" data-per="person"> ${extras[0]}, £18 per person</label>.\n`;
  // One price a head and a box for the number of people: the kit can add it up.
  const heads = html.match(/<form\b(?![^>]*data-(?:each|filter))[^>]*data-email[^>]*>(?:(?!<\/form>)[\s\S])*?(?:how many (?:people|places|are coming)|number of (?:people|places))[\s\S]*?<\/form>/i)?.[0];
  const each = [...new Set([...html.replace(/<[^>]+>/g, " ").matchAll(/([£$€]\d[\d.]*)\s*(?:each|a head|(?:a|per|for each) person|pp)\b/gi)].map((m) => m[1]))];
  if (heads && !stay && each.length === 1) text += `\nSHOULD FIX: the form asks how many people. Add data-each="${each[0]}" to its <form> and the page shows the total.\n`;
  if (/<strong[^>]*>\s*(?:ask|tbc|call|enquire|n\/a)\s*<\/strong>/i.test(html)) text += `\nSHOULD FIX: a price list shows "Ask" where the price should be. Take that line out of the list, or say in its own sentence what is known, and ask the user for the price at the end.\n`;
  // Light models skip the pictures, and then every page is boxes of text.
  if (!/data-scene|<img\b|class="frame /.test(html)) text += /\b(?:cabins?|cottages?|lodge|farm|beach|coast|harbour|canal|river|lake|woods?|woodland|forest|hills?|allotment|hotel|campsite|orchard|village|boats?)\b/i.test(html.replace(/<[^>]+>/g, " "))
    ? `\nSHOULD FIX: no page has a picture, and the place is part of what is offered. Open the home page with a scene: <section class="hero over"><div class="scene" data-scene="fields day barn" aria-label="…"></div><div class="wrap">…, with words that fit this place, and use other scenes on one or two more pages.\n`
    : `\nSHOULD FIX: no page has a picture or a drawn shape. Put the main offer in a frame from the business's world beside the home page's headline, such as <div class="frame arch"><p>Fridays from 5</p><b>£12</b><p>for four halves</p></div> (arch jar window sign tag plate app), or use a scene if the place matters.\n`;
  // A drawn shop or lighthouse says there is one.
  const said = html.replace(/<[^>]+>/g, " ") + facts.join(" "), real: Record<string, RegExp> = { shop: /\b(?:shops?|stores?|caf|bakery|salon|barber|boutique|counter)/i, lighthouse: /lighthouse/i, boat: /\b(?:boats?|sail|yacht|ferry|harbour|fishing|marina)/i, tent: /\b(?:tents?|camp|glamping|yurt|festival)/i, sheep: /\b(?:sheep|lambs?|farm|wool)/i, barn: /\b(?:barns?|farm|stables?)/i };
  const wrong = [...new Set([...html.matchAll(/data-scene="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)))].filter((w) => real[w] && !real[w].test(said));
  if (wrong.length) text += `\nSHOULD FIX: the pictures show a ${wrong.join(" and a ")}, which the pages never mention. Draw something they really have.\n`;
  for (const f of check.slice(0, 4)) {
    const r = await inspect(root, root.relative(f), { ...o, facts: undefined, known: facts, unwritten: left }, check.length > 2 ? 1 : 2);
    text += `\n===== ${path.basename(f)}\n${r.text}`; shots.push(...r.shots);
  }
  if (isNew) text += `\n${PAGE_GUIDE}`;
  return { text, shots };
}
