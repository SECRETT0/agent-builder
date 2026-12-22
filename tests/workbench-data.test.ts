import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as XLSX from "@e965/xlsx";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chartSvg } from "@/workbench/chart";
import { checkFigures, parseDelimited, Workbook, writeWorkbook } from "@/workbench/data";

let dir: string, wb: Workbook;
const CSV = `Order ID,Date,Region,Amount,Status
1,2026-01-05,North,"£1,200.50",paid
2,2026-01-20,north ,£100,paid
2,2026-01-20,north ,£100,paid
3,2026-03-02,South,£300,refunded
Total,,,"£1,700.50",
`;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "wbd-"));
  fs.writeFileSync(path.join(dir, "sales.csv"), CSV);
  wb = new Workbook([path.join(dir, "sales.csv")]);
});
afterEach(() => { wb.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const one = (sql: string) => wb.query(sql).rows[0][0];

describe("reading data", () => {
  it("reads_quoted_fields_with_commas_quotes_and_line_breaks", () => {
    expect(parseDelimited('a,b\n"x, ""y""\nz",2\n')).toEqual([["a", "b"], ['x, "y"\nz', "2"]]);
  });
  it("turns_money_text_into_numbers", () => {
    expect(one(`SELECT sum("Amount") FROM "sales" WHERE "Status" = 'paid'`)).toBeCloseTo(1400.5);
  });
  it("points_out_duplicates_total_rows_and_spellings_before_analysis", () => {
    const p = wb.profile();
    expect(p).toMatch(/duplicate/i);
    expect(p).toMatch(/total/i);
    expect(p).toMatch(/north/i);
  });
  it("computes_medians", () => {
    expect(one(`SELECT median(v) FROM (SELECT 1 v UNION ALL SELECT 3 UNION ALL SELECT 100)`)).toBe(3);
  });
  it.each(["DELETE FROM sales", "ATTACH 'x.db' AS x", "PRAGMA user_version", "SELECT 1; DROP TABLE sales"])("refuses_%s", (sql) => {
    expect(() => wb.query(sql)).toThrow();
    expect(one(`SELECT count(*) FROM "sales"`)).toBeGreaterThan(0);
  });
});

describe("checking a report's figures", () => {
  const figures = "| ID | Value | Query |\n|---|---|---|\n| F1 | £1,300.50 | `SELECT sum(a) FROM (SELECT DISTINCT \"Order ID\", \"Amount\" a FROM \"sales\" WHERE \"Status\" = 'paid')` |\n";
  it("passes_when_the_number_matches_its_query", () => {
    expect(checkFigures("Sales were £1,300.50.", wb, figures).findings).toEqual([]);
  });
  it("reports_a_wrong_number_and_a_number_nobody_computed", () => {
    expect(checkFigures("Sales were £1,300.50.", wb, figures.replace("1,300.50", "1,400.50")).findings.join()).toMatch(/F1/);
    expect(checkFigures("Sales were £1,300.50, up 47%.", wb, figures).findings.join()).toMatch(/47%/);
  });
});

describe("Excel files", () => {
  const file = () => path.join(dir, "out.xlsx");
  const sheet = (n: string) => XLSX.read(fs.readFileSync(file()), { cellFormula: true, cellNF: true }).Sheets[n];
  it("have_real_dates_money_formats_and_a_live_total", () => {
    writeWorkbook(file(), wb, [{ name: "Orders", sql: `SELECT "Date", "Amount" FROM "sales" WHERE "Status" <> ''`, currency: "£", money: ["Amount"], total: ["Amount"] }]);
    const s = sheet("Orders");
    expect(s.A2).toMatchObject({ t: "n", z: "yyyy-mm-dd" });
    expect(s.B2.z).toContain("£");
    expect(s.B6).toMatchObject({ f: "SUM(B2:B5)", v: 1700.5 });
  });
  it("refuse_fractions_given_as_percentages", () => {
    expect(() => writeWorkbook(file(), wb, [{ name: "S", sql: `SELECT 0.57 AS "Share"`, percent: ["Share"] }])).toThrow(/fractions/);
    expect(() => writeWorkbook(file(), wb, [{ name: "S", sql: `SELECT 57.1 AS "Share"`, percent: ["Share"] }])).not.toThrow();
  });
  it("allow_sums_in_the_calculator_but_nothing_that_fetches_or_runs", () => {
    const sheets = [{ name: "S", sql: "SELECT 1 AS a" }];
    writeWorkbook(file(), wb, sheets, { name: "What if", rows: [["Margin", 2], ["Gain", "=ROUND(B1*2,0)"]] });
    expect(sheet("What if").B2.f).toBe("ROUND(B1*2,0)");
    for (const bad of ['=WEBSERVICE("http://x")', "=cmd|' /C calc'!A0", "=[other.xlsx]S!A1", '=HYPERLINK("http://x")']) {
      expect(() => writeWorkbook(file(), wb, sheets, { name: "W", rows: [[bad]] }), bad).toThrow(/isn't allowed/);
    }
  });
});

describe("charts", () => {
  it("escape_labels_and_draw_every_bar", () => {
    const svg = chartSvg({ kind: "bar", title: "A <b> & c", columns: ["r", "n"], rows: [["<script>", 5], ["b", 10]] });
    expect(svg).not.toMatch(/<script>|<b>/);
    expect(svg.match(/height="22"/g)).toHaveLength(2);
  });
  it("refuse_what_cannot_be_read", () => {
    expect(() => chartSvg({ kind: "line", title: "t", columns: ["m", "a", "b", "c", "d", "e"], rows: [["1", 1, 1, 1, 1, 1], ["2", 1, 1, 1, 1, 1]] })).toThrow(/4 lines/);
    expect(() => chartSvg({ kind: "bar", title: "t", columns: ["m", "a"], rows: [] })).toThrow(/no rows/);
  });
});
