import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkPage, formatPageReport, viewPage, type PageOptions, type Shot } from "./page";
import type { Root } from "./root";
import { expandKit } from "./site-kit";

export interface SiteFile { path: string; content: string }
export interface SiteEdit { path: string; find: string; replace: string }

const WRAPPED = z.object({
  files: z.array(z.object({ path: z.string().min(1).max(500), content: z.string().max(400_000) })).max(30).default([]),
  edits: z.array(z.object({ path: z.string().min(1).max(500), find: z.string().min(1).max(20_000), replace: z.string().max(100_000) })).max(60).default([]),
});

/**
 * Smaller models sometimes wrap the files in an object of their own ("site": {"files": […]}).
 * Take them from there, and refuse any other stray argument: dropping it silently would leave
 * the model believing its files were saved.
 */
export function siteInput(input: { page: string; files?: SiteFile[]; edits?: SiteEdit[]; facts?: string[]; [key: string]: unknown }): { page: string; files: SiteFile[]; edits: SiteEdit[]; facts: string[] } {
  const { page, files = [], edits = [], facts = [], ...rest } = input;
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

/** Work everything out first, then write, so a failed edit leaves the site as it was. */
export function saveSiteFiles(root: Root, files: SiteFile[], edits: SiteEdit[]): string[] {
  const pending = new Map<string, string>();
  for (const f of files) pending.set(root.writable(f.path, SITE_FILES), f.content);
  for (const e of edits) {
    const target = root.writable(e.path, SITE_FILES);
    const now = pending.get(target) ?? root.read(e.path);
    const count = e.find ? now.split(e.find).length - 1 : 0;
    if (count !== 1) throw new Error(`Nothing was saved. In ${e.path}, the text to find ${count ? `appears ${count} times; include more of the surrounding text` : "isn't there; it must match exactly"}: ${JSON.stringify(e.find.slice(0, 80))}`);
    pending.set(target, now.replace(e.find, () => e.replace));
  }
  for (const [target, raw] of pending) {
    const content = /\.(html?|css)$/i.test(target) ? expandKit(raw) : raw;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return [...pending.keys()];
}

/**
 * Save, check and photograph a site in one call. An agent pays one model request per step, and
 * free keys allow only a few a day, so the usual write, check, look round is a single tool.
 */
export async function saveSite(root: Root, o: PageOptions & { page: string; files: SiteFile[]; edits: SiteEdit[]; facts?: string[] }): Promise<{ text: string; shots: Shot[] }> {
  const saved = saveSiteFiles(root, o.files, o.edits);
  const names = saved.map((f) => root.relative(f)).join(", ");
  let page: string;
  try { page = root.existing(o.page); } catch {
    throw new Error(saved.length ? `Saved ${names}, but there is no page "${o.page}" to check. Set page to the .html file you saved.` : `Nothing was saved, because no files were sent, and "${o.page}" doesn't exist yet. Send it in files: [{"path": "${o.page}", "content": "…"}].`);
  }
  const head = `Saved ${names || "nothing new"}.\nTo see it, open this file in a browser: ${page}\n\n`;
  try {
    // All at once: the user is waiting.
    const [checked, desktop, phone] = await Promise.all([checkPage(root, o.page, o), viewPage(root, o.page, "desktop", 0, o), viewPage(root, o.page, "phone", 0, o)]);
    const report = formatPageReport(o.page, checked);
    const shots: Shot[] = [];
    let views = "";
    for (const [size, v] of [["desktop", desktop], ["phone", phone]] as const) {
      views += `\n${v.note.replace("Call again with", "Use view_page with")}`;
      shots.push(...v.shots.map((s) => ({ ...s, label: `${size}, ${s.label}` })));
    }
    return { text: `${head}${report}\n${views}`, shots };
  } catch (e) {
    return { text: `${head}The files are saved, but the page could NOT be checked: ${(e as Error).message}\nTell the user it hasn't been checked in a browser. Trying again won't help.`, shots: [] };
  }
}
