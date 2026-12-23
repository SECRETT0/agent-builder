import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pageImage } from "@/workbench/page";
import { Root } from "@/workbench/root";

const browser = [process.env.WORKBENCH_BROWSER, "/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].some((p) => p && fs.existsSync(p));

describe.skipIf(!browser)("a_poster", () => {
  let dir: string;
  beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "poster-")); });
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const warnings = async (body: string) => {
    fs.writeFileSync(path.join(dir, "p.html"), `<!doctype html><html lang="en"><head><title>P</title><style>body{margin:0;width:600px;height:800px;position:relative;font:30px Arial}div,p,svg{margin:0;position:absolute}</style></head><body>${body}</body></html>`);
    return (await pageImage(new Root(dir), "p.html", 600, 800, { allowNetwork: false })).warnings.join("; ");
  };

  it("names_text_that_a_box_covers", async () => {
    expect(await warnings('<p style="top:100px;left:20px">Know your number</p><div style="top:110px;left:0;width:600px;height:200px;background:#123"></div>')).toMatch(/covers this text: "Know your number"/);
  }, 60_000);

  it("names_lines_that_overlap_and_text_across_a_drawing", async () => {
    expect(await warnings('<p style="top:100px;left:20px">Know your number</p><p style="top:108px;left:60px">Ten minutes</p>')).toMatch(/overlap: "Know your number" and "Ten minutes"/);
    expect(await warnings('<svg style="top:80px;left:200px" width="200" height="200"><circle cx="100" cy="100" r="90" fill="red"/></svg><p style="top:160px;left:20px">High blood pressure has no symptoms</p>')).toMatch(/across the edge of a drawing: "High blood/);
  }, 60_000);

  it("leaves_a_tidy_layout_alone", async () => {
    expect(await warnings('<div style="top:0;left:0;width:600px;height:300px;background:#123"><p style="top:40px;left:20px;color:#fff">Free <b>check</b> today</p></div><svg style="top:320px;left:100px" width="300" height="200"><rect width="300" height="200" fill="gold"/><text x="40" y="90">Sale</text></svg><p style="top:600px;left:20px">Ring us</p>')).toBe("");
  }, 60_000);
});
