import fs from "node:fs";
import path from "node:path";
import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkCampaign, copyDocument, toAssets } from "./campaign";
import { chartSvg } from "./chart";
import { checkFigures, parseDelimited, toMarkdown, Workbook, writeWorkbook } from "./data";
import { checkPage, formatPageReport, pageImage, viewPage } from "./page";
import { checkReport, checkSources } from "./research";
import { Root } from "./root";
import { saveSite } from "./site";
import { checkText, formatTextReport } from "./text";

/** Which tools each main skill needs, so an agent isn't sent descriptions of tools it won't use. */
export const TOOL_SETS = {
  website: ["save_site", "check_page", "view_page"],
  research: ["check_report", "check_sources"],
  writing: ["check_text"],
  data: ["profile_data", "query_data", "check_figures", "save_chart", "save_workbook"],
  campaign: ["check_campaign", "save_copy_document", "save_image"],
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
  const readAssets = (p: string) => {
    const [head = [], ...rows] = parseDelimited(root.read(p), ",");
    return toAssets(rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))));
  };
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
    description: "Save a website's files, then check the page in a real browser and return the faults plus desktop and phone screenshots, all in one call. Give whole files in `files`, or small changes in `edits`. Prefer this to separate write, check and view calls.",
    inputSchema: {
      page: file("The .html file to check, such as site/index.html"),
      files: z.array(z.object({ path: file("Where to save it, such as site/styles.css"), content: z.string().max(400_000) })).max(30).optional().describe("Complete files to write, replacing any with the same path"),
      edits: z.array(z.object({ path: file("A file already saved"), find: z.string().min(1).max(20_000).describe("Exact text that appears once"), replace: z.string().max(100_000) })).max(60).optional(),
    }, annotations: writes,
  }, async ({ page, files: f, edits }) => {
    const r = await saveSite(root, { ...o, page, files: f ?? [], edits: edits ?? [] });
    return { content: [{ type: "text" as const, text: `${r.text}${r.shots.length ? `\nImages: ${r.shots.map((s, i) => `${i + 1}) ${s.label}`).join(", ")}.` : ""}` }, ...r.shots.map((s) => ({ type: "image" as const, data: s.jpeg.toString("base64"), mimeType: "image/jpeg" }))] };
  });

  server.registerTool("check_text", {
    description: "Check a written draft: length, long sentences, stock phrases, repetition, leftovers. Give `sources` to also list every number and quotation in the draft that isn't in the source material.",
    inputSchema: { path: file("The draft"), max_words: z.number().int().positive().optional(), min_words: z.number().int().positive().optional(), sources: z.array(z.string().max(500)).max(20).optional().describe("Notes or source files the facts come from") }, annotations: reads,
  }, async ({ path: p, max_words, min_words, sources }) => text(formatTextReport(checkText(root.read(p), { maxWords: max_words, minWords: min_words, evidence: sources?.length ? sources.map((s) => root.read(s)).join("\n") : undefined }))));

  server.registerTool("check_report", {
    description: "Check a research report against its source ledger: every citation exists, every figure is cited, and figures and quotations match the passages recorded in the ledger.",
    inputSchema: { report: file("The report"), ledger: file("The source ledger") }, annotations: reads,
  }, async ({ report: r, ledger }) => report(checkReport(root.read(r), root.read(ledger))));

  if (o.allowNetwork) server.registerTool("check_sources", {
    description: "Open every link in a source ledger and check that the quoted passages really appear on the page. Catches misremembered and invented quotes.",
    inputSchema: { ledger: file("The source ledger") }, annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ ledger }) => text(await checkSources(root.read(ledger))));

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
    description: "Save a clean bar or line chart as an SVG file, drawn from a query. First column is the label, the rest are numbers.",
    inputSchema: { path: file("Where to save it, ending in .svg"), files, sql, kind: z.enum(["bar", "line"]), title: z.string().min(1).max(200).describe("The finding, as a sentence"), subtitle: z.string().max(300).optional().describe("What is measured, unit and period"), source: z.string().max(200).optional(), highlight: z.string().max(200).optional().describe("Bar charts: the one label to colour") }, annotations: writes,
  }, async ({ path: p, files: f, sql: s, ...c }) => {
    const target = root.writable(p, ".svg");
    const svg = withData(f, (wb) => { const r = wb.query(s, 500); return chartSvg({ ...c, columns: r.columns, rows: r.rows }); });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, svg);
    return text(`Saved ${root.relative(target)}`);
  });

  server.registerTool("save_workbook", {
    description: "Save query results as an Excel file, one sheet per query. A last sheet lists the queries.",
    inputSchema: { path: file("Where to save it, ending in .xlsx"), files, currency: z.string().max(4).optional().describe("Symbol for the money columns, such as £"), sheets: z.array(z.object({ name: z.string().min(1).max(31), sql: sql.describe('Name the columns for a reader: sum("Amount") AS "Revenue"'), money: z.array(z.string()).optional().describe("Columns to show as money"), percent: z.array(z.string()).optional().describe("Columns holding percentages, such as 14.1"), total: z.array(z.string()).optional().describe("Columns to add up in a total row") })).min(1).max(20) }, annotations: writes,
  }, async ({ path: p, files: f, currency, sheets }) => {
    const target = root.writable(p, ".xlsx");
    const info = withData(f, (wb) => writeWorkbook(target, wb, sheets.map((s) => ({ currency, ...s }))));
    return text(`Saved ${root.relative(target)}: ${info}`);
  });

  server.registerTool("check_campaign", {
    description: "Check marketing copy in a CSV (id,channel,field,text,url,audience,message): character limits per channel, tracking links, duplicates, stock phrases. Give `brief` to also catch numbers and quotes the brief doesn't contain.",
    inputSchema: { path: file("The CSV of ads, emails and posts"), brief: file("The campaign brief").optional() }, annotations: reads,
  }, async ({ path: p, brief }) => report(checkCampaign(readAssets(p), brief ? root.read(brief) : undefined)));

  server.registerTool("save_copy_document", {
    description: "Turn the campaign CSV into a readable document (.md) grouped by channel and angle, with character counts, for the user to approve and paste from.",
    inputSchema: { csv: file("The CSV of ads, emails and posts"), path: file("Where to save it, ending in .md"), title: z.string().min(1).max(200) }, annotations: writes,
  }, async ({ csv, path: p, title }) => {
    const target = root.writable(p, ".md");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, copyDocument(readAssets(csv), title));
    return text(`Saved ${root.relative(target)}`);
  });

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
