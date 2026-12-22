import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkCampaign, toAssets } from "./campaign";
import { chartSvg } from "./chart";
import { checkFigures, parseDelimited, toMarkdown, Workbook, writeWorkbook } from "./data";
import { checkPage, formatPageReport, viewPage } from "./page";
import { checkReport, checkSources } from "./research";
import { Root } from "./root";
import { checkText, formatTextReport } from "./text";

export interface WorkbenchOptions { dir: string; allowNetwork: boolean }

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const report = (r: { summary: string; findings: string[] }) =>
  text(`${r.summary}\n${r.findings.length ? `\nTo fix or justify:\n${r.findings.map((f) => `- ${f}`).join("\n")}` : "\nNothing flagged."}`);

const file = (what: string) => z.string().min(1).max(500).describe(`${what}, inside the sandbox folder`);
const files = z.array(z.string().min(1).max(500)).min(1).max(20).describe("Data files (CSV, TSV, JSON, Excel), inside the sandbox folder");
const sql = z.string().min(1).max(10_000);

/** The checking tools the main skills use. Everything is read-only except the two save_ tools, which ask first. */
export function createWorkbenchServer(o: WorkbenchOptions): McpServer {
  const root = new Root(o.dir);
  const server = new McpServer({ name: "agent-builder-workbench", version: "1.0.0" });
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
    description: "Recompute every number in an analysis report. Reruns the queries in the report's Figures table, reports any that don't match, and lists numbers in the text that have no query.",
    inputSchema: { report: file("The report"), files }, annotations: reads,
  }, async ({ report: r, files: f }) => report(withData(f, (wb) => checkFigures(root.read(r), wb))));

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
    inputSchema: { path: file("Where to save it, ending in .xlsx"), files, sheets: z.array(z.object({ name: z.string().min(1).max(31), sql })).min(1).max(20) }, annotations: writes,
  }, async ({ path: p, files: f, sheets }) => {
    const target = root.writable(p, ".xlsx");
    const info = withData(f, (wb) => writeWorkbook(target, wb, sheets));
    return text(`Saved ${root.relative(target)}: ${info}`);
  });

  server.registerTool("check_campaign", {
    description: "Check marketing copy in a CSV (id,channel,field,text,url,audience,message): character limits per channel, tracking links, duplicates, stock phrases. Give `brief` to also catch numbers and quotes the brief doesn't contain.",
    inputSchema: { path: file("The CSV of ads, emails and posts"), brief: file("The campaign brief").optional() }, annotations: reads,
  }, async ({ path: p, brief }) => {
    const [head = [], ...rows] = parseDelimited(root.read(p), ",");
    return report(checkCampaign(toAssets(rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])))), brief ? root.read(brief) : undefined));
  });

  return server;
}
