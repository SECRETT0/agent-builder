import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { reportHtml, pictures, reviewReport } from "@/workbench/report";
import { Root } from "@/workbench/root";
import { createWorkbenchServer } from "@/workbench/server";

const html = (md: string) => reportHtml(md, () => null).html.split("<body>")[1];

describe("a report as one document", () => {
  it("shows_headings_lists_tables_and_emphasis", () => {
    const h = html("# Keep it\n\nOne **big *odd* point** in\ntwo lines.\n\n1. First\n   - inner\n2. Second\n\n| Area | Late |\n|---|---:|\n| City | **5.8%** |\n| Rural | 20.4% (89 of 437) |\n");
    expect(h).toContain("<h1>Keep it</h1>");
    expect(h).toContain("<strong>big <em>odd</em> point</strong> in two lines.");
    expect(h).toContain('<ol start="1"><li>First<ul><li>inner</li></ul></li><li>Second</li></ol>');
    expect(h).toContain('<td class="n"><strong>5.8%</strong></td>');
  });

  it("numbers_the_links_and_lists_them_for_print", () => {
    const h = html("See [Ofgem](https://www.ofgem.gov.uk/a_(b)) and [again](https://www.ofgem.gov.uk/a_(b)).");
    expect(h.match(/<sup>1<\/sup>/g)).toHaveLength(2);
    expect(h).toContain("<b>1</b> ofgem.gov.uk/a_(b)");
  });

  it("shows_markup_and_odd_links_as_text", () => {
    const h = html('<script>alert(1)</script> [x](javascript:alert(1)) snake_case_name 3 * 4 * 5 [q](https://x.example/"onload=1)');
    expect(h).not.toContain("<script");
    expect(h).not.toContain("javascript:alert(1)\"");
    expect(h).toContain("snake_case_name 3 * 4 * 5");
    expect(h).toContain("&quot;onload");
  });

  it("ends_on_unusual_lists_and_unclosed_code", () => {
    for (const md of ["  - a\n- b\n    - c\n 1. d\n- e", "```\nopen", "1. a\n\n2. b\n\n   more", "|a|b|\n|-|-|", "- a\n1. b"]) expect(html(md).length).toBeGreaterThan(5);
  });

  it("asks_about_sweeping_statements_and_bare_figures_in_a_sourced_report", () => {
    const links = "See [a](https://a.example/1), [b](https://b.example/2) and [c](https://c.example/3).";
    const r = reviewReport(`# T\n\n${links}\n\nThe one licensed product is X. Removal costs £2,000 a roof.\n\n- Costs [£900](https://a.example/1).`).join("\n");
    expect(r).toContain("The one licensed product is X.");
    expect(r).toContain("Removal costs £2,000 a roof.");
    expect(r).not.toContain("£900");
    expect(reviewReport("Dear all, it always costs £5.")).toEqual([]);
  });

  it("names_points_left_open", () => {
    const links = "See [a](https://a.example/1), [b](https://b.example/2) and [c](https://c.example/3).";
    const r = reviewReport(`# T\n\n${links}\n\nI could not confirm whether it covers older tenancies. That date is unconfirmed.\n\nYou can check it at the town hall.`).join("\n");
    expect(r).toContain("Points left open");
    expect(r).toContain("older tenancies");
    expect(r).toContain("That date is unconfirmed.");
    expect(r).not.toContain("town hall");
  });

  it("uses_only_pictures_inside_the_folder", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "report-"));
    fs.mkdirSync(path.join(dir, "in"));
    fs.writeFileSync(path.join(dir, "out.svg"), "<svg/>");
    fs.writeFileSync(path.join(dir, "in", "a.svg"), "<svg/>");
    const find = pictures(new Root(path.join(dir, "in")), "r.pdf");
    expect(find("a.svg")).toMatch(/^data:image\/svg/);
    expect([find("../out.svg"), find("https://x.example/a.png"), find("a.txt")]).toEqual([null, null, null]);
  });

  it("saves_a_document_and_its_text_and_names_missing_pictures", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "report-"));
    const server = createWorkbenchServer({ dir, allowNetwork: false, only: "research" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["save_report"]);
    const r = await client.callTool({ name: "save_report", arguments: { path: "r.pdf", markdown: "# Hi\n\n![c](no.svg)\n\nText." } });
    expect((r.content as { text: string }[])[0].text).toContain("left out: no.svg");
    expect(fs.readFileSync(path.join(dir, "r.md"), "utf8")).toContain("# Hi");
    expect(fs.existsSync(path.join(dir, "r.pdf")) || fs.existsSync(path.join(dir, "r.html"))).toBe(true);
    await client.close();
  }, 60_000);
});
