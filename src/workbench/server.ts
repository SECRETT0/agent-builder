import fs from "node:fs";
import path from "node:path";
import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkAds } from "./campaign";
import { chartSvg, partMonth } from "./chart";
import { checkFigures, toMarkdown, Workbook, writeWorkbook } from "./data";
import { checkPage, formatPageReport, pageImage, pagePdf, viewPage } from "./page";
import { pictures, reportHtml, reviewReport } from "./report";
import { Root } from "./root";
import { saveSite, siteInput } from "./site";
import { checkText, formatTextReport } from "./text";

/** Which tools each main skill needs, so an agent isn't sent descriptions of tools it won't use. */
export const TOOL_SETS = {
  website: ["save_site", "check_page", "view_page"],
  writing: ["check_text", "save_report"],
  research: ["save_report"],
  data: ["profile_data", "query_data", "check_figures", "save_chart", "save_workbook", "save_report"],
  campaign: ["check_ads", "check_text", "save_image", "save_report"],
};
export type ToolSet = keyof typeof TOOL_SETS;

export interface WorkbenchOptions { dir: string; allowNetwork: boolean; only?: ToolSet }

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const report = (r: { summary: string; findings: string[] }) =>
  text(`${r.summary}\n${r.findings.length ? `\nTo fix or justify:\n${r.findings.map((f) => `- ${f}`).join("\n")}` : "\nNothing flagged."}`);

const file = (what: string) => z.string().min(1).max(500).describe(`${what}, inside the sandbox folder`);
const files = z.array(z.string().min(1).max(500)).min(1).max(20).describe("Data files (CSV, TSV, JSON, Excel), inside the sandbox folder");
const sql = z.string().min(1).max(10_000);

/** The checking tools the main skills use. The save_ tools write files, so they ask first; the rest only read. */
export function createWorkbenchServer(o: WorkbenchOptions): McpServer {
  const root = new Root(o.dir);
  const server = new McpServer({ name: "agent-builder-workbench", version: "1.0.0" });
  const registered = new Map<string, RegisteredTool>();
  const register = server.registerTool.bind(server);
  server.registerTool = ((name: string, ...rest: [never, never]) => {
    const tool = register(name, ...rest);
    registered.set(name, tool);
    return tool;
  }) as typeof server.registerTool;
  const reads = { readOnlyHint: true, openWorldHint: false };
  const writes = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
  const withData = <T,>(given: string[], f: (wb: Workbook) => T): T => {
    const wb = new Workbook(given.map((g) => root.existing(g)));
    try { return f(wb); } finally { wb.close(); }
  };

  server.registerTool("check_page", {
    description: "Open an HTML page you built in a real browser and measure it: broken links and files, sideways scrolling on phones, contrast, missing labels, invisible text, text sizes, and habits that make sites look generated.",
    inputSchema: { path: file("The .html file") }, annotations: reads,
  }, async ({ path: p }) => text(formatPageReport(p, await checkPage(root, p, o))));

  server.registerTool("view_page", {
    description: "Take screenshots of an HTML page you built, as phone or desktop, to judge how it looks. Only useful if you can see images.",
    inputSchema: { path: file("The .html file"), size: z.enum(["phone", "desktop"]), from: z.number().int().min(0).optional().describe("Start this many pixels down the page") }, annotations: reads,
  }, async ({ path: p, size, from }) => {
    const v = await viewPage(root, p, size, from ?? 0, o);
    return { content: [{ type: "text" as const, text: `${v.note} Images: ${v.shots.map((s, i) => `${i + 1}) ${s.label}`).join(", ")}.` }, ...v.shots.map((s) => ({ type: "image" as const, data: s.jpeg.toString("base64"), mimeType: "image/jpeg" }))] };
  });

  server.registerTool("save_site", {
    description: "Save a website's files, then check the page in a real browser and return the faults plus desktop and phone screenshots, all in one call. For several pages, save layout.html first, then one or two pages per call. Give whole files in `files`, or small changes in `edits`, both at the top level next to `page`. Prefer this to separate write, check and view calls.",
    // Models are told no other arguments exist. Accept them anyway, so siteInput() can say what's wrong.
    inputSchema: z.looseObject({
      page: file("The .html file to check, such as site/index.html").optional(),
      files: z.array(z.object({ path: z.string().max(500).optional().describe("Required. Where to save it, such as site/index.html"), content: z.string().max(400_000) })).max(30).optional().describe("Complete files to write, replacing any with the same path"),
      edits: z.array(z.looseObject({ path: file("A file already saved"), find: z.string().max(20_000).optional().describe("Exact text that appears once"), replace: z.string().max(100_000).optional() })).max(60).optional().describe('Small changes: {"path": "site/index.html", "find": "old text", "replace": "new text"}'),
      facts: z.array(z.string().max(200)).max(60).optional().describe("Every fact in the user's request, a few words each, such as \"closed Sunday\", \"opened in 2019\", \"Full Service £140\". The report names those missing from the page"),
    }).meta({ additionalProperties: false, required: ["page"] }), annotations: writes,
  }, async (input) => {
    const r = await saveSite(root, { ...o, ...siteInput(input) });
    return { content: [{ type: "text" as const, text: `${r.text}${r.shots.length ? `\nImages: ${r.shots.map((s, i) => `${i + 1}) ${s.label}`).join(", ")}.` : ""}` }, ...r.shots.map((s) => ({ type: "image" as const, data: s.jpeg.toString("base64"), mimeType: "image/jpeg" }))] };
  });

  server.registerTool("check_text", {
    description: "Check a written draft: length, long sentences, stock phrases, repetition, leftovers. Give `sources` to also list every number and quotation in the draft that isn't in the source material.",
    inputSchema: { path: file("The draft"), max_words: z.number().int().positive().optional(), min_words: z.number().int().positive().optional(), sources: z.array(z.string().max(500)).max(20).optional().describe("Notes or source files the facts come from") }, annotations: reads,
  }, async ({ path: p, max_words, min_words, sources }) => text(formatTextReport(checkText(root.read(p), { maxWords: max_words, minWords: min_words, evidence: sources?.length ? sources.map((s) => root.read(s)).join("\n") : undefined }))));

  server.registerTool("profile_data", {
    description: "Describe data files before analysing them: tables, columns, types, missing values, duplicates, outliers, inconsistent spellings, gaps in dates. Gives the table names to use in query_data.",
    inputSchema: { files }, annotations: reads,
  }, async ({ files: f }) => text(withData(f, (wb) => wb.profile())));

  server.registerTool("query_data", {
    description: "Run one SELECT query (SQLite) on data files and get the exact result. Use it for every sum, average, count and percentage instead of working it out yourself. Extra functions: median(x), percentile(x, 0.9), stddev(x).",
    inputSchema: { files, sql: sql.describe('SQLite SELECT. Put names in double quotes: SELECT "Region", sum("Amount") FROM "sales" GROUP BY 1') }, annotations: reads,
  }, async ({ files: f, sql: s }) => text(withData(f, (wb) => toMarkdown(wb.query(s)))));

  server.registerTool("check_figures", {
    description: "Recompute every number in an analysis report. Reruns the queries in the Figures table (in the report or in a separate file), reports any that don't match, and lists numbers in the text that have no query.",
    inputSchema: { report: file("The report"), figures: file("The file with the Figures table, if it isn't in the report").optional(), files }, annotations: reads,
  }, async ({ report: r, figures, files: f }) => report(withData(f, (wb) => checkFigures(root.read(r), wb, figures ? root.read(figures) : undefined))));

  server.registerTool("save_chart", {
    description: "Save a clean bar or line chart as an SVG file, drawn from a query. First column is the label, the rest are numbers: up to 3 per bar label to put groups side by side, up to 4 lines.",
    inputSchema: { path: file("Where to save it, ending in .svg"), files, sql, kind: z.enum(["bar", "line"]), title: z.string().min(1).max(200).describe("The finding, as a sentence"), subtitle: z.string().max(300).optional().describe("What is measured, unit and period"), source: z.string().max(200).optional(), highlight: z.string().max(200).optional().describe("Bar charts: the one label to colour"), marks: z.array(z.object({ from: z.string().max(40), to: z.string().max(40).optional(), label: z.string().min(1).max(60) })).max(4).optional().describe('Line charts: point out what happened when, such as [{"from": "2026-03", "label": "New prices"}, {"from": "2026-04", "to": "2026-06", "label": "Shop front closed"}]') }, annotations: writes,
  }, async ({ path: p, files: f, sql: s, ...c }) => {
    const target = root.writable(p, ".svg");
    let note = "";
    const svg = withData(f, (wb) => { const r = wb.query(s, 500); note = partMonth(r.rows, wb.lastDay()) ?? "";
      // Said on the picture itself: a report can forget to.
      if (note) note = `The last month is not complete: ${note.charAt(0).toLowerCase()}${note.slice(1)}.`;
      return chartSvg({ ...c, subtitle: note ? `${c.subtitle ? `${c.subtitle.replace(/\.?\s*$/, ". ")}` : ""}${note}` : c.subtitle, columns: r.columns, rows: r.rows });
    });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, svg);
    return text(`Saved ${root.relative(target)}${note ? `. ${note} The chart says so. Don't call it a fall in the report: compare full months, or the same days of both months.` : ""}`);
  });

  server.registerTool("save_report", {
    description: "Save a report, letter or plan as one finished PDF with its tables, charts and links, ready to send or print. Write it in Markdown; the Markdown is saved beside the PDF for editing. Put a chart or picture in with ![what it shows](chart.svg).",
    inputSchema: { path: file("Where to save it, ending in .pdf"), markdown: z.string().max(200_000).optional().describe("The whole text"), from: file("Or: a Markdown file already saved").optional(), pages: z.number().int().min(1).max(50).optional().describe("The most pages the user wants: 1 for a page, a short or a quick answer. Tightens the layout to fit, and says how much to cut if that isn't enough"), large_type: z.boolean().optional().describe("18-point type, for readers who don't see well or for reading aloud") }, annotations: writes,
  }, async ({ path: p, markdown, from, pages, large_type }) => {
    const target = root.writable(p, ".pdf");
    if (!markdown && !from) throw new Error("Give the text in `markdown`, or the name of a saved file in `from`");
    const md = markdown ?? root.read(from!);
    const page = (size: "normal" | "large" | "compact") => reportHtml(md, pictures(root, from ?? p), size);
    let { html, missing } = page(large_type ? "large" : "normal");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const saved: string[] = [];
    const write = (extension: string, data: string | Buffer) => { const f = root.writable(p.replace(/\.pdf$/i, extension), extension); fs.writeFileSync(f, data); saved.push(root.relative(f)); };
    let made = await pagePdf(html);
    if (made && pages && made.pages > pages && !large_type) { ({ html, missing } = page("compact")); made = await pagePdf(html); }
    if (made) write(".pdf", made.pdf); else write(".html", html);
    if (markdown) write(".md", markdown);
    const review = reviewReport(md);
    const words = md.replace(/\]\([^)]*\)/g, "]").split(/\s+/).filter((w) => /\w/.test(w)).length;
    const over = made && pages && made.pages > pages ? Math.max(20, Math.ceil(words * (1 - pages / Math.max(made.filled, pages)) * 1.15 / 10) * 10) : 0;
    return text(`Saved ${saved.join(" and ")}: ${made ? `${made.pages} page${made.pages === 1 ? "" : "s"}, ` : ""}${words} words.${made ? "" : " No browser was found to make a PDF, so it's a web page that can be opened and printed."}${over ? ` Too long: the user wants ${pages} page${pages === 1 ? "" : "s"}. Cut about ${over} words, starting with whatever wouldn't change what they do, and save again.` : ""}${missing.length ? ` Not found, so left out: ${missing.join(", ")}.` : ""}${review.length ? `\n\nCheck against the pages you read, and correct in one go if needed:\n${review.map((r) => `- ${r}`).join("\n")}` : ""}`);
  });

  server.registerTool("save_workbook", {
    description: "Save query results as an Excel file, one sheet per query, with formats, totals and an optional what-if calculator.",
    inputSchema: { path: file("Where to save it, ending in .xlsx"), files, currency: z.string().max(4).optional().describe("Symbol for the money columns, such as £"), sheets: z.array(z.object({ name: z.string().min(1).max(31), sql: sql.describe('Name the columns for a reader: sum("Amount") AS "Revenue"'), money: z.array(z.string()).optional().describe("Columns to show as money"), percent: z.array(z.string()).optional().describe("Columns holding percentages as numbers such as 14.1, not 0.141"), total: z.array(z.string()).optional().describe("Columns to add up in a total row") })).min(1).max(20), calculator: z.object({ name: z.string().min(1).max(31), rows: z.array(z.array(z.union([z.string().max(500), z.number()])).max(12)).min(1).max(60) }).optional().describe('A small sheet the user can play with, for what-if sums. Cells starting with = are formulas: [["Would have joined anyway", 56], ["Gain", "=B1*2"]]') }, annotations: writes,
  }, async ({ path: p, files: f, currency, sheets, calculator }) => {
    const target = root.writable(p, ".xlsx");
    const info = withData(f, (wb) => writeWorkbook(target, wb, sheets.map((s) => ({ currency, ...s })), calculator));
    return text(`Saved ${root.relative(target)}: ${info}`);
  });

  server.registerTool("check_ads", {
    description: "Measure ad and email texts against each platform's length limits and rules. Send the texts themselves, all in one call.",
    inputSchema: { ads: z.array(z.object({ id: z.string().min(1).max(60).describe("Which ad or email it belongs to, such as Ad B"), channel: z.string().max(40).describe("google-search, google-pmax, meta, linkedin, tiktok, x, email, sms or landing"), field: z.string().max(40).describe("headline, description, primary, intro, text, subject, preheader, title, …"), text: z.string().min(1).max(5000) })).min(1).max(200) }, annotations: reads,
  }, async ({ ads }) => report(checkAds(ads)));

  server.registerTool("save_image", {
    description: "Turn an HTML file you made into a PNG picture, for a social post, ad or poster. Sizes: square 1080×1080, portrait 1080×1350, story 1080×1920, link preview 1200×630.",
    inputSchema: { html: file("The .html file, laid out for exactly this size"), path: file("Where to save it, ending in .png"), width: z.number().int().min(100).max(3000), height: z.number().int().min(100).max(4500) }, annotations: writes,
  }, async ({ html, path: p, width, height }) => {
    const target = root.writable(p, ".png");
    const { png, warnings } = await pageImage(root, html, width, height, o);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, png);
    return { content: [{ type: "text" as const, text: `Saved ${root.relative(target)}${warnings.length ? `. Problem: ${warnings.join("; ")}` : ""}` }, { type: "image" as const, data: png.toString("base64"), mimeType: "image/png" }] };
  });

  if (o.only) for (const [name, tool] of registered) if (!TOOL_SETS[o.only].includes(name)) tool.remove();
  return server;
}
