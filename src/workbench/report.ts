/** Turns a report written in Markdown into one finished document: headings, tables, charts and links on A4 pages. */
import fs from "node:fs";
import path from "node:path";
import type { Root } from "./root";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MIME: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const NUMBER = /^[-−+~]?[£$€]?\s?-?\d[\d,.]*\s?(?:%|k|m|bn|pp)?(?:\s\([^)]*\))?$/i;

export interface ReportPage { html: string; title: string; missing: string[] }

/** The part of Markdown that reports use. Anything else, HTML included, is shown as plain text. */
export function reportHtml(md: string, image: (src: string) => string | null, size: "normal" | "large" | "compact" = "normal"): ReportPage {
  const missing: string[] = [], links: string[] = [];
  let title = "";

  const inline = (raw: string): string => {
    const held: string[] = [];
    const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`;
    let s = raw.replace(/\u0000/g, "")
      .replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
      .replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, src) => {
        const data = image(src);
        if (!data) { missing.push(src); return ""; }
        return hold(`<img src="${data}" alt="${esc(alt)}">`);
      })
      .replace(/\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g, (_, label, url) => {
        if (!links.includes(url)) links.push(url);
        return `${hold(`<a href="${esc(url)}">`)}${label}${hold(`</a><sup>${links.indexOf(url) + 1}</sup>`)}`;
      })
      .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1");
    s = esc(s).replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^\w*])[*_](\S(?:[^*_]*\S)?)[*_](?![\w*])/g, "$1<em>$2</em>");
    // Held parts can hold others: a code word inside a link.
    for (let i = 0; i < 3 && s.includes("\u0000"); i++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => held[Number(n)]);
    return s;
  };

  const lines = md.replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").split("\n");
  const out: string[] = [];
  const isItem = (l: string) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l);
  const isBlock = (l: string) => /^\s*$|^#{1,6}\s|^\s*>|^```|^\s*(?:---+|\*\*\*+)\s*$/.test(l) || isItem(l);
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

  const list = (i: number, indent: number): [string, number] => {
    const ordered = /^\s*\d/.test(lines[i]), start = Number(lines[i].match(/\d+/)?.[0] ?? 1), items: string[] = [];
    while (i < lines.length) {
      const l = lines[i], own = l.search(/\S/);
      if (own < 0) { if (i + 1 < lines.length && (isItem(lines[i + 1]) || /^\s{2,}\S/.test(lines[i + 1])) && lines[i + 1].search(/\S/) >= indent) { i++; continue; } break; }
      if (isItem(l) && own <= indent + 1) {
        if (own < indent || /^\s*\d/.test(l) !== ordered) break;
        items.push(inline(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/^\[ \]\s/, "☐ ").replace(/^\[x\]\s/i, "☑ "))); i++;
      } else if (isItem(l)) { const [html, next] = list(i, own); items[items.length - 1] += html; i = next; }
      else if (own > indent || !isBlock(l)) { items[items.length - 1] += ` ${inline(l.trim())}`; i++; }
      else break;
    }
    return [`<${ordered ? `ol start="${start}"` : "ul"}>${items.map((t) => `<li>${t}</li>`).join("")}</${ordered ? "ol" : "ul"}>`, i];
  };

  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (h) { if (!title) title = h[2].replace(/[*_`]/g, ""); out.push(`<h${Math.min(4, h[1].length)}>${inline(h[2])}</h${Math.min(4, h[1].length)}>`); i++; continue; }
    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (l.startsWith("```")) { const at = i + 1; for (i = at; i < lines.length && !lines[i].startsWith("```");) i++; out.push(`<pre>${esc(lines.slice(at, i).join("\n"))}</pre>`); i++; continue; }
    if (/^\s*>/.test(l)) { const at = i; while (i < lines.length && /^\s*>/.test(lines[i])) i++; out.push(`<blockquote>${lines.slice(at, i).map((q) => q.replace(/^\s*>\s?/, "")).join("\n").split(/\n\s*\n/).map((p) => `<p>${inline(p.replace(/\n/g, " "))}</p>`).join("")}</blockquote>`); continue; }
    if (l.includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
      const head = cells(l), rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]));
      const right = head.map((_, c) => c > 0 && rows.length > 0 && rows.every((r) => !r[c] || NUMBER.test(r[c].replace(/\*/g, ""))));
      const row = (r: string[], tag: string) => `<tr>${head.map((_, c) => `<${tag}${right[c] ? ' class="n"' : ""}>${inline(r[c] ?? "")}</${tag}>`).join("")}</tr>`;
      out.push(`<table><thead>${row(head, "th")}</thead><tbody>${rows.map((r) => row(r, "td")).join("")}</tbody></table>`);
      continue;
    }
    if (isItem(l)) { const [html, next] = list(i, l.search(/\S/)); out.push(html); i = Math.max(next, i + 1); continue; }
    const at = i; do i++; while (i < lines.length && !isBlock(lines[i]) && !lines[i].includes("|"));
    const p = inline(lines.slice(at, i).map((x) => (/ {2}$/.test(x) ? `${x.trim()}\u0001` : x.trim())).join(" ")).replace(/\u0001 ?/g, "<br>");
    if (p) out.push(/^<img [^>]*>$/.test(p) ? `<figure>${p}</figure>` : `<p>${p}</p>`);
  }
  if (links.length) out.push(`<section class="links"><h2>Links</h2><p>${links.map((u, i) => `<b>${i + 1}</b> ${esc(u.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, ""))}`).join(" &nbsp; ")}</p></section>`);
  return { title, missing, html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title || "Report")}</title><style>${CSS}${size === "large" ? LARGE : size === "compact" ? COMPACT : ""}</style></head><body>${out.join("\n")}</body></html>` };
}

/** For people who don't see well, and for reading aloud. */
const LARGE = "\nbody { font-size: 18pt; line-height: 1.45; } h1 { font-size: 25pt; } h2, h3, h4 { font-size: 20pt; } table { font-size: 16pt; }";
/** For a report that runs a little over the length that was asked for. Still easy to read on paper. */
const COMPACT = "\nbody { font-size: 10pt; line-height: 1.4; } h1 { font-size: 17pt; margin-bottom: .5rem; } h2 { font-size: 12pt; margin: .9rem 0 .25rem; } h3, h4 { font-size: 10.5pt; margin: .7rem 0 .2rem; } p, ul, ol { margin-bottom: .4rem; } li { margin-bottom: .12rem; } table { font-size: 9pt; margin: .3rem 0 .6rem; } th, td { padding-top: .2rem; padding-bottom: .2rem; } .links { font-size: 6.5pt; line-height: 1.25; } .links h2 { font-size: 7.5pt; margin-top: .5rem; }";
const CSS = `@page { size: A4; margin: 18mm 19mm 17mm; }
body { font: 10.5pt/1.5 "Segoe UI", "Helvetica Neue", Arial, "Liberation Sans", sans-serif; color: #1f2933; margin: 0 auto; max-width: 44rem; }
h1 { font-size: 20pt; line-height: 1.2; margin: 0 0 .7rem; letter-spacing: -.01em; text-wrap: balance; }
h2 { font-size: 13.5pt; line-height: 1.25; margin: 1.5rem 0 .4rem; } h3, h4 { font-size: 11pt; margin: 1rem 0 .25rem; }
h1, h2, h3, h4 { break-after: avoid; } p, li { orphans: 2; widows: 2; } p { margin: 0 0 .6rem; }
ul, ol { margin: 0 0 .7rem; padding-left: 1.35rem; } li { margin-bottom: .25rem; } li > ul, li > ol { margin: .25rem 0 0; }
table { border-collapse: collapse; width: 100%; margin: .5rem 0 1rem; font-size: 9.5pt; line-height: 1.35; } tr, figure, blockquote { break-inside: avoid; } thead { display: table-header-group; }
th { text-align: left; border-bottom: 1.5pt solid #1f2933; } th, td { padding: .32rem .7rem .32rem 0; vertical-align: top; } td { border-bottom: .5pt solid #cbd2d9; } .n { text-align: right; font-variant-numeric: tabular-nums; }
figure { margin: .7rem 0 1rem; } img { max-width: 100%; max-height: 115mm; } blockquote { margin: .7rem 0; padding: .6rem .9rem; background: #f1f4f7; } blockquote p:last-child { margin: 0; }
a { color: #0b5a8f; } sup { font-size: 7pt; line-height: 0; } code { font-size: .92em; } pre { white-space: pre-wrap; font-size: 9pt; } hr { border: 0; border-top: .5pt solid #9aa5b1; margin: 1.2rem 0; }
.links { font-size: 7pt; line-height: 1.35; overflow-wrap: anywhere; color: #3e4c59; } .links h2 { font-size: 8.5pt; margin: .9rem 0 .15rem; }`;

/** For a report with sources: what a reader would challenge first. A letter or plan without links gets none of this. */
export function reviewReport(md: string): string[] {
  if ((md.match(/\]\(https?:/g) ?? []).length < 3) return [];
  const bare = (s: string) => s.replace(/\]\([^)]*\)/g, "]").replace(/[[\]*_`]/g, "").replace(/\s+/g, " ").trim().replace(/^[-+] /, "");
  const cut = (s: string) => (s.length > 130 ? `${s.slice(0, 127)}…` : s);
  const sweeping: string[] = [], unsourced: string[] = [], open: string[] = [];
  // A table's figures usually have their source in the line above or below it, so tables aren't judged.
  for (const block of md.split(/\n(?=\s*(?:[-*+]|\d+[.)])\s)|\n\s*\n/)) {
    if (/^\s*(?:#|\|)/.test(block)) continue;
    const linked = /\]\(https?:/.test(block);
    for (const s of bare(block).split(/(?<=[.!?])\s+(?=[A-Z"“])/)) {
      if (/\b(?:(?:could|did|do|can|was|were|is|are|has|have)(?:n't| not)(?: been| yet)? (?:be )?(?:able to )?(?:find|found|confirm|confirmed|verify|verified|check|checked|open|opened|settled|establish|established)|unconfirmed|unverified|no (?:published|reliable|clear) (?:figure|source|rate|guidance))\b/i.test(s)) open.push(cut(s));
      if (/\b(?:the (?:only|one) (?!way to|thing|you|time|that matters)|is(?:n't| not) legal|(?:is |it's )?illegal|no evidence|never|always|guaranteed|proven|all (?:lenders|insurers|adults|doctors|studies)|nobody|cannot be)\b/i.test(s)) sweeping.push(cut(s));
      if (!linked && /(?:[£$€]\s?\d|\d\s?(?:%|per ?cent|in (?:a |every )?(?:\d|hundred|thousand)))/i.test(s) && !/\b(?:your|you|about|so|if|my (?:sum|estimate))\b/i.test(s)) unsourced.push(cut(s));
    }
  }
  return [
    ...(open.length ? [`Points left open. If the answer or a step rests on one, search for it once more by name, or change the advice to what is right either way. If nothing rests on it, delete it:\n${open.slice(0, 6).map((s) => `  - ${s}`).join("\n")}`] : []),
    ...(sweeping.length ? [`Sweeping statements. Does the source say exactly this, and is it still true? Selling isn't buying, and one product isn't all of them:\n${sweeping.slice(0, 6).map((s) => `  - ${s}`).join("\n")}`] : []),
    ...(unsourced.length ? [`Figures with no source beside them:\n${unsourced.slice(0, 6).map((s) => `  - ${s}`).join("\n")}`] : []),
  ];
}

/** Pictures named in the report, looked up next to it. Files outside the folder and web pictures aren't used. */
export const pictures = (root: Root, beside: string) => (src: string): string | null => {
  const type = MIME[path.extname(src).toLowerCase()];
  if (!type || /^[a-z]+:/i.test(src)) return null;
  for (const at of [path.posix.join(path.posix.dirname(beside.replace(/\\/g, "/")), src), src]) {
    try { return `data:${type};base64,${fs.readFileSync(root.existing(at)).toString("base64")}`; } catch { /* try the next place */ }
  }
  return null;
};
