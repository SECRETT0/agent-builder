import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as XLSX from "@e965/xlsx";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chartSvg, partMonth } from "@/workbench/chart";
import { evaluate } from "@/workbench/workbook-format";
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
  it("asks_for_a_query_behind_most_and_twice", () => {
    expect(checkFigures("Sales were £1,300.50. Most cancellations are late and online.", wb, figures).findings.join()).toMatch(/line 1 "Most cancellations are late and online"/);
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
  it("have_bold_frozen_headings", () => {
    writeWorkbook(file(), wb, [{ name: "Orders", sql: `SELECT "Amount" FROM "sales"` }], { name: "What if", rows: [["Margin", 2]] });
    const zip = XLSX.CFB.read(fs.readFileSync(file()), { type: "buffer" }), xml = (n: string) => Buffer.from(XLSX.CFB.find(zip, n)!.content as Uint8Array).toString();
    expect(xml("/xl/styles.xml")).toContain("<font><b/>");
    expect(xml("/xl/worksheets/sheet1.xml")).toContain('state="frozen"');
    expect(xml("/xl/worksheets/sheet2.xml")).not.toContain('state="frozen"');
  });
  it("refuse_fractions_given_as_percentages", () => {
    expect(() => writeWorkbook(file(), wb, [{ name: "S", sql: `SELECT 0.57 AS "Share"`, percent: ["Share"] }])).toThrow(/fractions/);
    expect(() => writeWorkbook(file(), wb, [{ name: "S", sql: `SELECT 57.1 AS "Share"`, percent: ["Share"] }])).not.toThrow();
  });
  it("allow_sums_in_the_calculator_but_nothing_that_fetches_or_runs", () => {
    const sheets = [{ name: "S", sql: "SELECT 1 AS a" }];
    writeWorkbook(file(), wb, sheets, { name: "What if", rows: [["Margin", 2], ["Gain", "=ROUND(B1*2,0)"]] });
    expect(sheet("What if").B2).toMatchObject({ f: "ROUND(B1*2,0)", v: 4 });
    for (const bad of ['=WEBSERVICE("http://x")', "=cmd|' /C calc'!A0", "=[other.xlsx]S!A1", '=HYPERLINK("http://x")']) {
      expect(() => writeWorkbook(file(), wb, sheets, { name: "W", rows: [[bad]] }), bad).toThrow(/isn't allowed/);
    }
  });
});

describe("the calculator's stored results", () => {
  it("match_what_a_spreadsheet_gives", () => {
    const f = (...cells: string[]) => evaluate([[10, 4, "note"], [2, 0.5], cells])[2];
    expect(f("=A1-B1*A2", "=(A1-B1)*A2", "=SUM(A1:B2)", "=-A2^2", "=A1*20%", "=IF(A1>=10,\"yes\",\"no\")", "=ROUND(-2.5,0)", "=ROUND(1.005,2)", "=SUMPRODUCT(A1:B1,A2:B2)", "=MEDIAN(A1:B2)", "=$A$1/B1")).toEqual([2, 12, 16.5, 4, 2, "yes", -3, 1.01, 22, 3, 2.5]);
  });
  it("are_left_out_when_unknown", () => {
    expect(evaluate([["=A1", "=1/0", "=C1+x", "=Other!A1", "=\"a\"*2", "=1+1"]])[0]).toEqual([undefined, undefined, undefined, undefined, undefined, 2]);
  });
});

describe("days that look wrong", () => {
  it("names_days_with_only_zeros_missing_days_and_where_duplicates_are", () => {
    const rows = ["date,item,sold"];
    for (let d = 0; d < 84; d++) {
      const day = new Date(Date.UTC(2026, 0, 5 + d)), iso = day.toISOString().slice(0, 10);
      if (day.getUTCDay() === 1 || iso === "2026-02-12") continue; // closed on Mondays; one day lost
      for (const [i, item] of ["a", "b", "c"].entries()) { const r = `${iso},${item},${iso === "2026-01-20" ? 0 : 5 + i + (d % 4)}`; rows.push(r); if (iso === "2026-03-03") rows.push(r); }
    }
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "days-")), "s.csv");
    fs.writeFileSync(f, rows.join("\n"));
    const wb = new Workbook([f]), out = wb.profile(); wb.close();
    expect(out).toContain('"sold": 0 in every row on 2026-01-20.');
    expect(out).toContain("No rows at all on 2026-02-12,");
    expect(out).toContain("duplicate rows are all from 2026-03-03");
  });
});

describe("charts", () => {
  it("writes_dates_the_way_people_do", () => {
    const svg = chartSvg({ kind: "line", title: "t", columns: ["d", "n"], rows: [["2026-07-06", 5], ["2026-07-13", 6]] });
    expect(svg).toContain(">6 Jul<");
    expect(chartSvg({ kind: "line", title: "t", columns: ["d", "n"], rows: [["2026-07", 5], ["2026-08", 6]] })).toContain(">Jul 26<");
  });

  it("marks_moments_and_periods_on_a_line", () => {
    const rows: [string, number][] = [["2026-01", 5], ["2026-02", 6], ["2026-03", 4], ["2026-04", 7]];
    const svg = chartSvg({ kind: "line", title: "t", columns: ["m", "n"], rows, marks: [{ from: "2026-02", label: "New prices" }, { from: "2026-02-10", to: "2026-04-01", label: "Road works" }] });
    expect(svg).toContain(">New prices<");
    expect(svg).toContain('fill="#e9edf1"');
    expect(() => chartSvg({ kind: "line", title: "t", columns: ["m", "n"], rows: [["Mon", 1], ["Tue", 2]], marks: [{ from: "Sat", label: "x" }] })).toThrow(/labels in the first column/);
  });

  it("draws_up_to_three_groups_side_by_side_with_a_key", () => {
    const svg = chartSvg({ kind: "bar", title: "t", columns: ["Area", "Ours", "Theirs"], rows: [["City", 5.8, 9.2], ["Rural", 20.4, null]] });
    expect(svg).toContain(">Ours<");
    expect(svg).toContain(">9.2<");
    expect(svg.match(/height="18"/g)).toHaveLength(3); // no bar where there is no figure
    expect(() => chartSvg({ kind: "bar", title: "t", columns: ["m", "a", "b", "c", "d"], rows: [["x", 1, 2, 3, 4]] })).toThrow(/3 number columns/);
  });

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

it("knows_when_the_last_month_is_only_part_of_a_month", () => {
  const rows = [["2026-11", 5], ["2026-12", 2]];
  expect(partMonth(rows, "2026-12-15")).toBe("Only 15 of 31 days");
  expect(partMonth(rows, "2026-12-30")).toBeNull();
  expect(partMonth([["Website", 1]], "2026-12-15")).toBeNull();
});

it("adds_the_rows_behind_the_totals_unless_they_hold_personal_details", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "wb-")), rows = Array.from({ length: 20 }, (_, i) => `2026-07-${String(i + 1).padStart(2, "0")},${i}`);
  const save = (head: string) => { const f = path.join(folder, "orders.csv"); fs.writeFileSync(f, [head, ...rows].join("\n")); const wb = new Workbook([f]); try { return writeWorkbook(path.join(folder, "o.xlsx"), wb, [{ name: "Sum", sql: "SELECT count(*) AS n FROM orders" }]); } finally { wb.close(); } };
  expect(save("date,amount")).toMatch(/orders \(20 rows\)/);
  expect(save("date,customer_name")).toMatch(/left out.*customer_name/);
  fs.rmSync(folder, { recursive: true });
});
