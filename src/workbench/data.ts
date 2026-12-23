import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import * as XLSX from "@e965/xlsx";
import { evaluate, styleWorkbook } from "./workbook-format";

/**
 * Loads CSV, TSV, JSON and Excel files into a throwaway in-memory SQLite database, so an
 * agent gets its numbers from a query instead of doing arithmetic in its head.
 */
type Cell = string | number | null;
export interface Table { name: string; columns: string[]; rows: Cell[][]; notes: string[]; types: ColumnType[] }
export type ColumnType = "number" | "date" | "text";

const MAX_FILE = 100 * 1024 * 1024;
const MISSING = /^(?:|n\/?a|null|none|nil|nan|-+|–|—|#n\/a|#ref!|#value!|#div\/0!|unknown|\?)$/i;

export function parseDelimited(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const d = delimiter ?? sniff(src);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

function sniff(s: string): string {
  const head = s.split(/\r?\n/).slice(0, 10).map((l) => l.replace(/"[^"]*"/g, ""));
  const score = (d: string) => { const n = head.map((l) => l.split(d).length - 1).filter((x, i) => head[i]); return Math.min(...n) * 1000 + n.reduce((a, b) => a + b, 0); };
  return [",", ";", "\t", "|"].sort((a, b) => score(b) - score(a))[0];
}

const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "").replace(/^(?=\d)/, "t_") || "data";

/** Titles and blank lines often sit above the real header in exported sheets. */
function headerRow(rows: Cell[][]): number {
  const filled = rows.slice(0, 15).map((r) => r.filter((c) => c !== null && String(c).trim() !== "").length);
  const widest = Math.max(...filled);
  return Math.max(0, filled.findIndex((n) => n >= Math.max(1, widest * 0.6)));
}

export function loadFile(file: string): Table[] {
  if (fs.statSync(file).size > MAX_FILE) throw new Error("File is over 100 MB");
  const ext = path.extname(file).toLowerCase();
  const base = slug(path.basename(file, path.extname(file)));
  if ([".xlsx", ".xlsm", ".xls", ".ods"].includes(ext)) {
    const wb = XLSX.read(fs.readFileSync(file), { cellNF: true, cellText: false });
    const out: Table[] = [];
    for (const sheet of wb.SheetNames) {
      const ws = wb.Sheets[sheet];
      if (!ws["!ref"]) continue;
      const r = XLSX.utils.decode_range(ws["!ref"]);
      const rows: Cell[][] = [];
      for (let y = r.s.r; y <= r.e.r; y++) {
        const row: Cell[] = [];
        for (let x = r.s.c; x <= r.e.c; x++) row.push(excelValue(ws[XLSX.utils.encode_cell({ r: y, c: x })]));
        if (row.some((c) => c !== null && c !== "")) rows.push(row);
      }
      if (rows.length) out.push(toTable(wb.SheetNames.length > 1 ? `${base}_${slug(sheet)}` : base, rows));
    }
    return out;
  }
  const buf = fs.readFileSync(file);
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1252").decode(buf); }
  if (ext === ".json") {
    const v = JSON.parse(text) as unknown;
    const list = Array.isArray(v) ? v : Object.values(v as object).find(Array.isArray);
    if (!Array.isArray(list) || !list.length || typeof list[0] !== "object") throw new Error("JSON must be a list of objects");
    const cols = [...new Set(list.flatMap((o) => Object.keys(o as object)))];
    return [toTable(base, [cols, ...list.map((o) => cols.map((c) => { const x = (o as Record<string, unknown>)[c]; return x === null || x === undefined ? null : typeof x === "number" ? x : typeof x === "object" ? JSON.stringify(x) : String(x); }))])];
  }
  if (![".csv", ".tsv", ".txt"].includes(ext)) throw new Error(`Can't read ${ext || "this"} files. Use CSV, TSV, JSON or Excel.`);
  return [toTable(base, parseDelimited(text, ext === ".tsv" ? "\t" : undefined))];
}

function excelValue(c: XLSX.CellObject | undefined): Cell {
  if (!c || c.v === undefined || c.v === null) return null;
  if (c.t === "e") return "#N/A";
  if (c.t === "n" && typeof c.z === "string" && XLSX.SSF.is_date(c.z)) {
    const d = XLSX.SSF.parse_date_code(c.v as number) as { y: number; m: number; d: number; H: number; M: number; S: number };
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.y}-${p(d.m)}-${p(d.d)}${d.H || d.M || d.S ? ` ${p(d.H)}:${p(d.M)}:${p(Math.floor(d.S))}` : ""}`;
  }
  return typeof c.v === "number" ? c.v : String(c.v);
}

export function toTable(name: string, raw: Cell[][]): Table {
  const notes: string[] = [];
  if (!raw.length) return { name, columns: [], rows: [], notes: ["empty"], types: [] };
  const h = headerRow(raw);
  if (h > 0) notes.push(`skipped ${h} line${h > 1 ? "s" : ""} above the header`);
  const width = Math.max(...raw.map((r) => r.length));
  const seen = new Set<string>();
  const columns = Array.from({ length: width }, (_, i) => {
    let n = String(raw[h][i] ?? "").trim().replace(/\s+/g, " ") || `column_${i + 1}`;
    const base = n;
    for (let k = 2; seen.has(n.toLowerCase()); k++) n = `${base}_${k}`;
    seen.add(n.toLowerCase());
    return n;
  });
  const body = raw.slice(h + 1);
  const ragged = body.filter((r) => r.length !== raw[h].length).length;
  if (ragged) notes.push(`${ragged} row${ragged > 1 ? "s have" : " has"} a different number of cells than the header`);
  const totals = body.filter((r) => r.some((c) => typeof c === "string" && /^(?:grand |sub)?-?\s?total\b/i.test(c.trim()))).length;
  if (totals) notes.push(`${totals} row${totals > 1 ? "s look" : " looks"} like a total line. Exclude ${totals > 1 ? "them" : "it"} before summing, or everything is counted twice`);

  const cols: Cell[][] = [], names: string[] = [], types: ColumnType[] = [];
  columns.forEach((col, i) => {
    const values = body.map((r) => { const v = r[i] ?? null; return typeof v === "string" ? v.trim() : v; });
    const c = convert(col, values, notes);
    cols.push(c.values); names.push(col); types.push(c.type);
    if (c.raw) { cols.push(c.raw); names.push(`${col} (raw)`); types.push("text"); }
  });
  return { name, columns: names, rows: body.map((_, y) => cols.map((c) => c[y])), notes, types };
}

const NUM = /^\(?-?\s?[$€£¥]?\s?-?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?\s?%?\)?$/;
function toNumber(s: string): number | null {
  if (!NUM.test(s) || !/\d/.test(s)) return null;
  const n = Number(s.replace(/[^\d.]/g, ""));
  return /^\(.*\)$|-/.test(s) ? -n : n;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += y < 70 ? 2000 : 1900;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/;

function convert(col: string, values: Cell[], notes: string[]): { values: Cell[]; type: ColumnType; raw?: Cell[] } {
  const present = values.filter((v): v is string | number => v !== null && !(typeof v === "string" && MISSING.test(v)));
  const blank = (v: Cell) => (v === null || (typeof v === "string" && MISSING.test(v)) ? null : v);
  const markers = [...new Set(values.filter((v): v is string => typeof v === "string" && v !== "" && MISSING.test(v)))];
  if (markers.length) notes.push(`"${col}": ${markers.map((m) => `"${m}"`).join(", ")} treated as missing`);
  if (!present.length) return { values: values.map(blank), type: "text" };

  const strings = present.filter((v): v is string => typeof v === "string");
  // Codes such as 00123 or long card and phone numbers lose digits if treated as numbers.
  const isCode = strings.some((s) => /^0\d+$/.test(s)) || strings.some((s) => /^\d{16,}$/.test(s));
  if (!isCode) {
    const ok = present.filter((v) => typeof v === "number" || toNumber(v) !== null).length;
    if (ok === present.length || (ok / present.length >= 0.8 && present.length >= 5)) {
      const bad = [...new Set(strings.filter((s) => toNumber(s) === null))];
      const symbols = strings.some((s) => /[$€£¥,%()]/.test(s) && toNumber(s) !== null);
      if (symbols) notes.push(`"${col}": currency signs, commas or % removed (12% is stored as 12)`);
      const kinds = new Set(strings.flatMap((s) => s.match(/[$€£¥]/g) ?? []));
      if (kinds.size > 1) notes.push(`"${col}": MIXED CURRENCIES (${[...kinds].join(" ")}). Do not add these together`);
      if (bad.length) notes.push(`"${col}": ${strings.filter((s) => toNumber(s) === null).length} values aren't numbers and count as missing: ${bad.slice(0, 5).map((b) => `"${b}"`).join(", ")}. Originals are in "${col} (raw)"`);
      return { values: values.map((v) => { const b = blank(v); return typeof b === "string" ? toNumber(b) : b; }), type: "number", raw: bad.length ? values : undefined };
    }
  }
  if (strings.length === present.length) {
    const slash = strings.map((s) => DMY.exec(s)).filter((m) => m !== null);
    const named = (s: string) => {
      const m = /^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?,?[\s-](\d{4}|\d{2})$/.exec(s) ?? undefined;
      const n = m ? undefined : /^([A-Za-z]{3,9})\.?\s(\d{1,2}),?\s(\d{4})$/.exec(s) ?? undefined;
      const [d, mon, y] = m ? [m[1], m[2], m[3]] : n ? [n[2], n[1], n[3]] : ["", "", ""];
      const k = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
      return k < 0 ? null : iso(Number(y), k + 1, Number(d));
    };
    const isoLike = (s: string) => /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s);
    const dateish = strings.filter((s) => isoLike(s) || DMY.test(s) || named(s)).length;
    if (dateish / strings.length >= 0.8) {
      const dayFirst = slash.some((m) => Number(m[1]) > 12), monthFirst = slash.some((m) => Number(m[2]) > 12);
      if (slash.length && dayFirst === monthFirst) {
        notes.push(`"${col}": dates like "${slash[0][0]}" ${dayFirst ? "mix day-first and month-first" : "could be day-first or month-first"}. Left as text. Ask the user which it is`);
        return { values: values.map(blank), type: "text" };
      }
      const conv = (s: string) => {
        if (isoLike(s)) return s.replace("T", " ");
        const m = DMY.exec(s);
        if (m) return dayFirst ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : iso(Number(m[3]), Number(m[1]), Number(m[2]));
        return named(s);
      };
      const bad = [...new Set(strings.filter((s) => conv(s) === null))];
      if (slash.length) notes.push(`"${col}": read as ${dayFirst ? "day/month/year" : "month/day/year"} and stored as yyyy-mm-dd`);
      if (bad.length) notes.push(`"${col}": not valid dates, count as missing: ${bad.slice(0, 5).map((b) => `"${b}"`).join(", ")}. Originals are in "${col} (raw)"`);
      return { values: values.map((v) => (blank(v) === null ? null : conv(String(v)))), type: "date", raw: bad.length ? values : undefined };
    }
  }
  return { values: values.map((v) => { const b = blank(v); return b === null ? null : String(b); }), type: "text" };
}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

export class Workbook {
  readonly db = new Database(":memory:");
  readonly tables: Table[] = [];

  constructor(files: string[]) {
    const names = new Set<string>();
    for (const t of files.flatMap(loadFile)) {
      let name = t.name;
      for (let i = 2; names.has(name); i++) name = `${t.name}_${i}`;
      names.add(name);
      this.tables.push({ ...t, name });
      if (!t.columns.length) continue;
      this.db.exec(`CREATE TABLE ${q(name)} (${t.columns.map((c, i) => `${q(c)} ${t.types[i] === "number" ? "REAL" : "TEXT"}`).join(", ")})`);
      const ins = this.db.prepare(`INSERT INTO ${q(name)} VALUES (${t.columns.map(() => "?").join(",")})`);
      this.db.transaction(() => { for (const r of t.rows) ins.run(...r); })();
    }
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    const quantile = (a: number[], p: number) => { if (!a.length) return null; const s = sorted(a), i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
    const push = (a: number[], v: unknown) => { if (typeof v === "number") a.push(v); return a; };
    this.db.aggregate("median", { start: () => [] as number[], step: push as never, result: (a: number[]) => quantile(a, 0.5) } as never);
    this.db.aggregate("stddev", { start: () => [] as number[], step: push as never, result: (a: number[]) => { if (a.length < 2) return null; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); } } as never);
    this.db.aggregate("percentile", { start: () => ({ a: [] as number[], p: 0.5 }), step: ((s: { a: number[]; p: number }, v: unknown, p: number) => { push(s.a, v); s.p = p > 1 ? p / 100 : p; return s; }) as never, result: ((s: { a: number[]; p: number }) => quantile(s.a, s.p)) as never } as never);
    this.db.pragma("query_only = ON");
  }

  /** The newest day in any date column. */
  lastDay(): string | null {
    const days = this.tables.flatMap((t) => t.columns.flatMap((c, i) => (t.types[i] === "date" ? t.rows.map((r) => String(r[i] ?? "").slice(0, 10)).filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)) : [])));
    return days.reduce<string | null>((a, b) => (!a || b > a ? b : a), null);
  }

  close() { this.db.close(); }

  query(sql: string, max = 200): { columns: string[]; rows: Cell[][]; more: boolean } {
    if (/\brecursive\b/i.test(sql)) throw new Error("Recursive queries are not allowed");
    // Not a PRAGMA: one could switch the read-only setting off.
    if (!/^\s*(select|with)\b/i.test(sql.replace(/^(\s*--[^\n]*\n)+/, ""))) throw new Error("Only SELECT queries are allowed");
    const st = this.db.prepare(sql);
    if (!st.reader) throw new Error("Only SELECT queries are allowed");
    const columns = st.columns().map((c) => c.name);
    const rows: Cell[][] = [];
    let more = false;
    for (const r of st.raw().iterate() as IterableIterator<Cell[]>) { if (rows.length >= max) { more = true; break; } rows.push(r); }
    return { columns, rows, more };
  }

  profile(): string {
    return this.tables.map((t) => this.profileTable(t)).join("\n\n");
  }

  /** Days in a daily file that look like a broken till or a missed export rather than a quiet day. */
  private oddDays(t: Table, duplicates: number): string[] {
    const at = t.types.indexOf("date");
    if (at < 0) return [];
    const day = `substr(${q(t.columns[at])}, 1, 10)`, name = q(t.name);
    const days = this.db.prepare(`SELECT ${day}, count(*) FROM ${name} WHERE ${q(t.columns[at])} IS NOT NULL GROUP BY 1 ORDER BY 1`).raw().all() as [string, number][];
    if (days.length < 21) return [];
    const list = (d: string[]) => `${d.slice(0, 8).join(", ")}${d.length > 8 ? `, and ${d.length - 8} more` : ""}`;
    const warn: string[] = [];
    if (duplicates) {
      const cols = t.columns.map(q).join(", ");
      const where = (this.db.prepare(`SELECT DISTINCT d FROM (SELECT ${day} d FROM ${name} GROUP BY ${cols} HAVING count(*) > 1) ORDER BY 1`).raw().all() as [string][]).map((r) => r[0]);
      if (where.length <= 8) warn.push(`The duplicate rows are all from ${list(where)}`);
    }
    if (t.rows.length / days.length >= 3) t.columns.forEach((c, i) => {
      if (t.types[i] !== "number") return;
      const zero = (this.db.prepare(`SELECT ${day} FROM ${name} GROUP BY 1 HAVING count(${q(c)}) >= 3 AND min(${q(c)}) = 0 AND max(${q(c)}) = 0`).raw().all() as [string][]).map((r) => r[0]);
      if (zero.length && zero.length <= days.length / 20) warn.push(`"${c}": 0 in every row on ${list(zero)}. Closed, or not recorded? Leave out of averages unless it's real`);
    });
    // A weekday that is nearly always there but missing now and then.
    const has = new Set(days.map((d) => d[0])), byWeekday = new Map<number, { seen: number; gone: string[] }>();
    const first = Date.parse(days[0][0]), last = Date.parse(days[days.length - 1][0]);
    if (!(last - first < 5 * 366 * 864e5)) return warn;
    for (let ms = first; ms <= last; ms += 864e5) {
      const iso = new Date(ms).toISOString().slice(0, 10), w = new Date(ms).getUTCDay(), e = byWeekday.get(w) ?? { seen: 0, gone: [] };
      if (has.has(iso)) e.seen++; else e.gone.push(iso);
      byWeekday.set(w, e);
    }
    const missing = [...byWeekday.values()].filter((e) => e.gone.length && e.seen >= 9 * e.gone.length).flatMap((e) => e.gone).sort();
    if (missing.length) warn.push(`No rows at all on ${list(missing)}, though those weekdays are normally there. Closed, or missing from the export?`);
    return warn;
  }

  private profileTable(t: Table): string {
    const one = (sql: string) => this.db.prepare(sql).raw().get() as Cell[];
    const n = t.rows.length;
    const out = [`## Table ${q(t.name)}: ${n} rows, ${t.columns.length} columns`];
    if (!n) return `${out[0]}\n(no rows)`;
    const cols = t.columns.map(q).join(", ");
    const dup = n - (one(`SELECT count(*) FROM (SELECT DISTINCT ${cols} FROM ${q(t.name)})`)[0] as number);
    const warn = t.notes.map((x) => x);
    if (dup) warn.push(`${dup} exact duplicate row${dup > 1 ? "s" : ""}. Real repeats or a double export?`);
    out.push("", "| Column | Type | Missing | Distinct | Values |", "|---|---|---|---|---|");
    const keys: string[] = [];
    t.columns.forEach((c, i) => {
      const [present, distinct] = one(`SELECT count(${q(c)}), count(DISTINCT ${q(c)}) FROM ${q(t.name)}`) as number[];
      if (distinct === n) keys.push(c);
      let info: string;
      if (t.types[i] === "number") {
        const [lo, q1, med, q3, hi, mean, sum] = one(`SELECT min(${q(c)}), percentile(${q(c)}, 0.25), median(${q(c)}), percentile(${q(c)}, 0.75), max(${q(c)}), avg(${q(c)}), sum(${q(c)}) FROM ${q(t.name)}`) as number[];
        info = `min ${show(lo)}, median ${show(med)}, mean ${show(mean)}, max ${show(hi)}, sum ${show(sum)}`;
        const spread = q3 - q1;
        if (spread > 0 && distinct > 5) {
          const [far] = one(`SELECT count(*) FROM ${q(t.name)} WHERE ${q(c)} > ${q3 + 3 * spread} OR ${q(c)} < ${q1 - 3 * spread}`) as number[];
          if (far) warn.push(`"${c}": ${far} extreme value${far > 1 ? "s" : ""} (range ${show(lo)} to ${show(hi)}, middle half ${show(q1)} to ${show(q3)}). Look at those rows before averaging`);
        }
        const [neg] = one(`SELECT count(*) FROM ${q(t.name)} WHERE ${q(c)} < 0`) as number[];
        if (neg && neg < present / 2) warn.push(`"${c}": ${neg} negative value${neg > 1 ? "s" : ""}. Refunds, or errors?`);
      } else {
        const top = this.db.prepare(`SELECT ${q(c)}, count(*) FROM ${q(t.name)} WHERE ${q(c)} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ?`).raw().all(distinct <= 12 ? 12 : 3) as [string, number][];
        if (t.types[i] === "date") {
          const [lo, hi] = one(`SELECT min(${q(c)}), max(${q(c)}) FROM ${q(t.name)}`) as string[];
          info = `${lo} to ${hi}`;
          const months = new Set((this.db.prepare(`SELECT DISTINCT substr(${q(c)}, 1, 7) FROM ${q(t.name)} WHERE ${q(c)} IS NOT NULL`).raw().all() as [string][]).map((r) => r[0]));
          const gaps: string[] = [];
          for (let [y, m] = lo.slice(0, 7).split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` <= hi.slice(0, 7) && gaps.length < 13; m === 12 ? (y++, (m = 1)) : m++) { const k = `${y}-${String(m).padStart(2, "0")}`; if (!months.has(k)) gaps.push(k); }
          if (gaps.length && gaps.length <= 12) warn.push(`"${c}": no rows in ${gaps.join(", ")}`);
          const lastDay = Number(hi.slice(8, 10)), days = new Date(Date.UTC(Number(hi.slice(0, 4)), Number(hi.slice(5, 7)), 0)).getUTCDate();
          if (months.size > 1 && lastDay < days - 3) warn.push(`"${c}": the last month stops on ${hi.slice(0, 10)}, so it may be incomplete. Don't compare it with full months`);
        } else {
          info = top.map(([v, k]) => `${String(v).slice(0, 40).replace(/\|/g, "/")} (${k})`).join(", ") + (distinct > top.length ? ", …" : "");
          if (distinct <= 2000) {
            const all = (this.db.prepare(`SELECT DISTINCT ${q(c)} FROM ${q(t.name)} WHERE ${q(c)} IS NOT NULL`).raw().all() as [string][]).map((r) => r[0]);
            const by = new Map<string, string[]>();
            for (const v of all) { const k = String(v).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); by.set(k, [...(by.get(k) ?? []), v]); }
            const same = [...by.values()].filter((v) => v.length > 1);
            if (same.length) warn.push(`"${c}": the same thing spelled differently: ${same.slice(0, 5).map((v) => v.map((x) => `"${x}"`).join(" = ")).join("; ")}. Merge before grouping`);
          }
        }
      }
      out.push(`| ${c.replace(/\|/g, "/")} | ${t.types[i]} | ${n - present}${present < n ? ` (${(((n - present) / n) * 100).toFixed(0)}%)` : ""} | ${distinct} | ${info} |`);
    });
    warn.push(...this.oddDays(t, dup));
    out.push("", keys.length ? `Unique in every row: ${keys.map((k) => `"${k}"`).join(", ")}.` : "No single column identifies a row. Work out what one row stands for before counting.");
    if (warn.length) out.push("", "Check before analysing:", ...warn.map((w) => `- ${w}`));
    return out.join("\n");
  }
}

export const show = (n: number | null) => (n === null ? "none" : Number.isInteger(n) ? String(n) : Math.abs(n) >= 1 ? String(Math.round(n * 100) / 100) : String(Number(n.toPrecision(3))));

export function toMarkdown(r: { columns: string[]; rows: Cell[][]; more: boolean }): string {
  const esc = (c: Cell) => (c === null ? "" : typeof c === "number" ? show2(c) : c.replace(/\|/g, "\\|").replace(/\n/g, " "));
  return [`| ${r.columns.join(" | ")} |`, `|${r.columns.map(() => "---").join("|")}|`, ...r.rows.map((x) => `| ${x.map(esc).join(" | ")} |`), r.rows.length ? "" : "(no rows)", r.more ? `Only the first ${r.rows.length} rows are shown. Aggregate or add a LIMIT.` : ""].join("\n").trim();
}
const show2 = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e4) / 1e4));

// ---------- check that every figure in a report can be recomputed ----------

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, b: 1e9, billion: 1e9 };
export function parseFigure(s: string): { value: number; tolerance: number; percent: boolean } | null {
  const m = /([-−(]?)\s?[$€£¥]?\s?([-−]?)(\d+(?:,\d{3})*|\d+)(?:\.(\d+))?\s?(k|m|bn|b|thousand|million|billion)?\b\s?(%|percent)?/i.exec(s);
  if (!m) return null;
  const scale = SCALE[(m[5] ?? "").toLowerCase()] ?? 1;
  const value = Number(`${m[3].replace(/,/g, "")}.${m[4] ?? "0"}`) * scale * (m[1] || m[2] ? -1 : 1);
  return { value, tolerance: Math.max(0.5 * 10 ** -(m[4]?.length ?? 0) * scale * 1.001, /^\s*(?:about|around|roughly|nearly|almost|some|~)/i.test(s) ? Math.abs(value) * 0.04 : 0), percent: !!m[6] || /%/.test(s) };
}

/** The Figures table may sit in the report or, better for readers, in a file of its own (`figuresFile`). */
export function checkFigures(report: string, wb: Workbook, figuresFile?: string): { summary: string; findings: string[] } {
  const findings: string[] = [];
  const figures: { id: string; shown: string; value: number }[] = [];
  const lines = report.split("\n");
  let ok = 0;
  const rowRe = /^\s*\|\s*(F\d+)\s*\|\s*([^|]+?)\s*\|\s*`(.+)`\s*\|?\s*$/;
  for (const l of [...lines, ...(figuresFile?.split("\n") ?? [])]) {
    const m = rowRe.exec(l);
    if (!m) continue;
    const [, id, shown, sql] = m;
    const f = parseFigure(shown);
    if (!f) { findings.push(`${id}: "${shown}" has no number in it.`); continue; }
    figures.push({ id, shown, value: f.value });
    try {
      const r = wb.query(sql.replace(/\\\|/g, "|"), 2);
      const v = r.rows[0]?.[0];
      if (r.rows.length !== 1 || typeof v !== "number") { findings.push(`${id}: the query must return exactly one number. It returned ${r.rows.length ? `"${r.rows[0][0]}"${r.more || r.rows.length > 1 ? " and more rows" : ""}` : "nothing"}.`); continue; }
      const match = (x: number) => Math.abs(Math.abs(x) - Math.abs(f.value)) <= f.tolerance;
      if (match(v) || (f.percent && match(v * 100))) ok++;
      else findings.push(`${id}: the report says ${shown}, the query gives ${show2(v)}.`);
    } catch (e) { findings.push(`${id}: the query fails: ${(e as Error).message}`); }
  }
  if (!figures.length) return { summary: "No figures table found.", findings: ['Make a table with one row per number used: | F1 | 12,345 | `SELECT sum(amount) FROM sales` |'] };

  const loose: string[] = [];
  let tail = false;
  lines.forEach((l, i) => {
    if (/^#{1,6}\s+(figures|method|queries)/i.test(l)) tail = true;
    else if (/^#{1,2}\s/.test(l)) tail = false;
    if (tail || rowRe.test(l) || /^\s*#/.test(l)) return;
    const clean = l.replace(/`[^`]*`/g, " ").replace(/!?\[[^\]]*\]\([^)]*\)/g, " ").replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, " ")
      .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/gi, " ")
      .replace(/\b(?:19|20)\d{2}\b/g, " ").replace(/^\s*\d+[.)]\s/, " ").replace(/\b(?:Q[1-4]|F\d+|H[12])\b/g, " ");
    for (const m of clean.matchAll(/(?<![\w.,-])[-−]?[$€£¥]?\s?\d+(?:,\d{3})*(?:\.\d+)?\s?(?:k|m|bn|thousand|million|billion)?\b\s?%?/gi)) {
      const f = parseFigure(m[0]);
      if (!f || (Number.isInteger(f.value) && Math.abs(f.value) < 10 && !f.percent)) continue;
      if (!figures.some((g) => Math.abs(Math.abs(g.value) - Math.abs(f.value)) <= Math.max(f.tolerance, 1e-9))) loose.push(`line ${i + 1}: ${m[0].trim()}`);
    }
  });
  if (loose.length) findings.push(`Numbers in the text that have no row in the Figures table: ${loose.slice(0, 15).join("; ")}${loose.length > 15 ? `; and ${loose.length - 15} more` : ""}.`);
  // "Most are A and B" is a sum too, and the one most often wrong.
  const claims = lines.flatMap((l, i) => (rowRe.test(l) ? [] : [...l.matchAll(/[^.!?|]*\b(?:most(?! recent)|majority|half|twice|double|a third|two thirds|nearly all|almost all|mainly)\b[^.!?|]*/gi)].map((m) => `line ${i + 1} "${m[0].replace(/[#*]/g, "").trim().slice(0, 90)}"`)));
  if (claims.length) findings.push(`Words that claim a share or a multiple. Query each one, with all its conditions counted together ("most" is over half; "most cancellations are late and online" needs over half to be both): ${claims.slice(0, 8).join("; ")}${claims.length > 8 ? `; and ${claims.length - 8} more` : ""}.`);
  return { summary: `${ok} of ${figures.length} figures match their query.`, findings };
}

// ---------- output files ----------

export interface SheetInput { name: string; sql: string; currency?: string; money?: string[]; percent?: string[]; total?: string[] }

/** Arithmetic and these functions only: a formula in a file people open must not fetch or run anything. */
const SAFE_FUNCTIONS = new Set(["SUM", "AVERAGE", "MIN", "MAX", "IF", "ROUND", "ROUNDUP", "ROUNDDOWN", "ABS", "AND", "OR", "NOT", "COUNT", "SUMPRODUCT", "MEDIAN"]);
function calculatorSheet(rows: (string | number)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (typeof c === "string" && c.startsWith("=") ? 0 : c))));
  const values = evaluate(rows);
  rows.forEach((r, y) => r.forEach((c, x) => {
    if (typeof c !== "string" || !c.startsWith("=")) return;
    const f = c.slice(1), names = [...f.matchAll(/([A-Za-z_.]+)\s*\(/g)].map((m) => m[1].toUpperCase());
    const bad = names.find((n) => !SAFE_FUNCTIONS.has(n));
    if (bad || /[|[\]]/.test(f)) throw new Error(`The formula ${c} isn't allowed${bad ? ` (${bad})` : ""}. Use arithmetic and: ${[...SAFE_FUNCTIONS].join(", ")}`);
    // The result is stored too, because previews and some phone apps don't calculate.
    const v = values[y][x];
    ws[XLSX.utils.encode_cell({ r: y, c: x })] = v === undefined ? { t: "n", f } : { t: typeof v === "number" ? "n" : typeof v === "boolean" ? "b" : "s", f, v, ...(typeof v === "number" && !Number.isInteger(v) ? { z: "#,##0.00" } : {}) };
  }));
  ws["!cols"] = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, x) => ({ wch: Math.min(60, Math.max(12, ...rows.map((r) => (String(r[x] ?? "").startsWith("=") ? 0 : String(r[x] ?? "").length + 2)))) }));
  return ws;
}

export function writeWorkbook(target: string, wb: Workbook, sheets: SheetInput[], calculator?: { name: string; rows: (string | number)[][] }): string {
  const out = XLSX.utils.book_new();
  const used = new Set<string>();
  const info: string[] = [], sizes: number[] = [];
  const most = (n: number) => sizes.some((s) => s >= n * 0.5);
  const add = (s: SheetInput) => {
    const name = s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
    if (used.has(name.toLowerCase())) throw new Error(`Two sheets are called "${name}"`);
    used.add(name.toLowerCase());
    const r = wb.query(s.sql, 100_000);
    if (r.more) throw new Error(`"${name}" has over 100,000 rows`);
    for (const c of [...(s.money ?? []), ...(s.percent ?? []), ...(s.total ?? [])]) if (!r.columns.includes(c)) throw new Error(`"${name}" has no column "${c}". It has: ${r.columns.join(", ")}`);
    const ws = XLSX.utils.aoa_to_sheet([r.columns, ...r.rows]);
    const totalRow = s.total?.length && r.rows.length ? r.rows.length + 1 : 0;
    for (const c of s.percent ?? []) {
      const vals = r.rows.map((row) => row[r.columns.indexOf(c)]).filter((v): v is number => typeof v === "number");
      if (vals.length && vals.every((v) => Math.abs(v) <= 1) && vals.some((v) => v && !Number.isInteger(v))) throw new Error(`"${c}" in "${name}" holds fractions such as ${vals.find((v) => v)}, which would show as ${vals.find((v) => v)!.toFixed(1)}%. Multiply by 100.0 in the query. If they really are below 1%, leave the column out of percent and put (%) in its name.`);
    }
    r.columns.forEach((c, x) => {
      const nums = r.rows.map((row) => row[x]).filter((v): v is number => typeof v === "number");
      const col = XLSX.utils.encode_col(x);
      if (totalRow) {
        const at = XLSX.utils.encode_cell({ r: totalRow, c: x });
        // A live formula, with its value stored so previews show it too.
        if (s.total!.includes(c)) ws[at] = { t: "n", f: `SUM(${col}2:${col}${totalRow})`, v: nums.reduce((a, b) => a + b, 0) };
        else if (x === 0) ws[at] = { t: "s", v: "Total" };
      }
      const places = nums.some((n) => !Number.isInteger(n)) ? (Math.max(...nums.map(Math.abs)) >= 1000 ? 0 : 2) : 0;
      const plain = places ? "#,##0.00" : "#,##0";
      const fmt = s.money?.includes(c) ? `"${(s.currency ?? "").replace(/"/g, "")}"${plain}` : s.percent?.includes(c) ? '0.0"%"' : nums.length && !/year|\bid$/i.test(c) ? (nums.every(Number.isInteger) ? "#,##0" : "#,##0.00") : undefined;
      if (fmt) for (let y = 1; y <= Math.max(r.rows.length, totalRow); y++) { const cell = ws[XLSX.utils.encode_cell({ r: y, c: x })]; if (cell?.t === "n") cell.z = fmt; }
    });
    // Dates arrive as text; store real ones, so Excel can sort, filter and group them.
    r.rows.forEach((row, y) => row.forEach((v, x) => {
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
      const day = Date.parse(`${v}T00:00:00Z`);
      if (!Number.isNaN(day)) ws[XLSX.utils.encode_cell({ r: y + 1, c: x })] = { t: "n", v: day / 86_400_000 + 25_569, z: "yyyy-mm-dd" };
    }));
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r.rows.length, totalRow), c: r.columns.length - 1 } });
    ws["!cols"] = r.columns.map((c, x) => ({ wch: Math.min(60, Math.max(c.length + 2, 10, ...r.rows.slice(0, 200).map((row) => String(row[x] ?? "").length + 2))) }));
    if (r.rows.length) ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r.rows.length, c: r.columns.length - 1 } }) };
    XLSX.utils.book_append_sheet(out, ws, name);
    info.push(`${name} (${r.rows.length} rows)`); sizes.push(r.rows.length);
  };
  sheets.forEach(add);
  // A reader who doubts a total wants the rows behind it. Added when no sheet comes close to holding them.
  const biggest = wb.tables.filter((t) => t.columns.length && t.rows.length && t.rows.length <= 50_000).sort((a, b) => b.rows.length - a.rows.length)[0];
  const personal = biggest?.columns.filter((c) => /e-?mail|phone|mobile|address|post ?code|birth|\bdob\b|(?:^|[ _])(?:first|last|full|customer|client|patient|staff|contact)?[ _]?name$/i.test(c)) ?? [];
  if (biggest && biggest.rows.length > 12 && !most(biggest.rows.length) && personal.length) info.push(`the rows behind the totals are left out, because they hold personal details (${personal.slice(0, 3).join(", ")}); add a sheet without those columns so the totals can be checked`);
  else if (biggest && biggest.rows.length > 12 && !most(biggest.rows.length)) {
    const base = biggest.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 24).trim() || "Data", name = used.has(base.toLowerCase()) ? `${base} rows` : base;
    if (!used.has(name.toLowerCase()) && name.toLowerCase() !== calculator?.name.toLowerCase()) { add({ name, sql: `SELECT * FROM ${q(biggest.name)}` }); info.push("the last one added for you: every row as it is in the file, so the totals can be checked"); }
  }
  if (calculator) {
    if (used.has(calculator.name.toLowerCase())) throw new Error(`Two sheets are called "${calculator.name}"`);
    XLSX.utils.book_append_sheet(out, calculatorSheet(calculator.rows), calculator.name.replace(/[\\/?*[\]:]/g, " ").trim() || "What if");
    info.push(calculator.name);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, styleWorkbook(XLSX.write(out, { type: "buffer", bookType: "xlsx" }) as Buffer, calculator ? [sizes.length + 1] : []));
  return info.join(", ");
}
