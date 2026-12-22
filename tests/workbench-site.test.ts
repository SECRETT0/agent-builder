import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { chromium } from "playwright-core";
import { catalogConnection, findConnector } from "@/lib/connector-catalog";
import { expandArgs } from "@/lib/mcp";
import { Root } from "@/workbench/root";
import { createWorkbenchServer, TOOL_SETS, type ToolSet } from "@/workbench/server";
import { saveSiteFiles } from "@/workbench/site";

let dir: string;
const savedBrowser = process.env.WORKBENCH_BROWSER;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-")); });
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  if (savedBrowser === undefined) delete process.env.WORKBENCH_BROWSER; else process.env.WORKBENCH_BROWSER = savedBrowser;
});

async function connect(only?: ToolSet) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "1" });
  await Promise.all([createWorkbenchServer({ dir, allowNetwork: true, only }).connect(a), client.connect(b)]);
  return client;
}
type Result = { isError?: boolean; content: { type: string; text?: string }[] };
const save = async (args: Record<string, unknown>) => (await (await connect("website")).callTool({ name: "save_site", arguments: args }, undefined, { timeout: 60_000 })) as unknown as Result;

/** A browser these tests can use, if this computer has one. */
const browser = [process.env.WORKBENCH_BROWSER, "/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));

describe("saving a site", () => {
  it("writes_files_in_new_folders_then_applies_exact_edits", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "crumb/index.html", content: "<h1>Hi</h1>" }], []);
    saveSiteFiles(root, [], [{ path: "crumb/index.html", find: "Hi", replace: "Bread $& more" }]);
    expect(fs.readFileSync(path.join(dir, "crumb/index.html"), "utf8")).toBe("<h1>Bread $& more</h1>");
  });

  it("saves_nothing_when_one_edit_does_not_match_or_matches_twice", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "a.css", content: "x{} y{} y{}" }], []);
    for (const find of ["z{}", "y{}"]) {
      expect(() => saveSiteFiles(root, [{ path: "b.css", content: "new" }], [{ path: "a.css", find: "x{}", replace: "w{}" }, { path: "a.css", find, replace: "" }])).toThrow(/Nothing was saved/);
    }
    expect(fs.readFileSync(path.join(dir, "a.css"), "utf8")).toBe("x{} y{} y{}");
    expect(fs.existsSync(path.join(dir, "b.css"))).toBe(false);
  });

  it("refuses_paths_outside_the_folder_links_and_other_file_types", () => {
    const root = new Root(dir);
    const one = (p: string) => () => saveSiteFiles(root, [{ path: p, content: "x" }], []);
    expect(one("../out.html")).toThrow(/outside/);
    expect(one(path.join(os.tmpdir(), "out.html"))).toThrow(/outside/);
    expect(one("run.bat")).toThrow(/must end in/);
    fs.symlinkSync(os.tmpdir(), path.join(dir, "link"));
    expect(one("link/out.html")).toThrow(/outside/);
  });

  it("takes_files_from_a_wrapper_and_refuses_any_other_stray_argument", async () => {
    process.env.WORKBENCH_BROWSER = path.join(dir, "no-such-browser");
    const files = [{ path: "t/index.html", content: "<h1>Hi</h1>" }];
    const ok = await save({ page: "t/index.html", site: { files } });
    expect(ok.isError, ok.content[0].text).toBeFalsy();
    expect(fs.existsSync(path.join(dir, "t/index.html"))).toBe(true);

    const bad = await save({ page: "u/index.html", html: "<h1>Hi</h1>" });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toMatch(/Nothing was saved.*no argument "html".*top level/);
  });

  it("says_so_when_no_files_were_sent_or_the_page_is_not_among_them", async () => {
    expect((await save({ page: "x.html" })).content[0].text).toMatch(/no files were sent/);
    expect((await save({ page: "x.html", files: [{ path: "y.html", content: "a" }] })).content[0].text).toMatch(/Saved y\.html, but there is no page "x\.html"/);
  });

  it.skipIf(!browser)("flags_addresses_that_only_work_on_a_web_server", async () => {
    process.env.WORKBENCH_BROWSER = browser;
    const page = (link: string, css: string) => [{ path: "index.html", content: `<!doctype html><html lang="en"><head><title>T</title><link rel="stylesheet" href="s.css"></head><body><h1>Hi</h1><a href="${link}">Home</a><a href="//example.com/">x</a></body></html>` }, { path: "s.css", content: css }];
    const bad = (await save({ page: "index.html", files: page("/", "h1{background:url(/a.svg)}") })).content[0].text!;
    expect(bad).toMatch(/opened as a file: \/, \/a\.svg/);
    expect((await save({ page: "index.html", files: page("#", "h1{color:#111}") })).content[0].text).not.toMatch(/opened as a file/);
  }, 60_000);

  it("keeps_the_files_and_says_so_when_no_browser_can_start", async () => {
    process.env.WORKBENCH_BROWSER = path.join(dir, "no-such-browser");
    const r = await save({ page: "index.html", files: [{ path: "index.html", content: "<h1>Hi</h1>" }] });
    expect(r.isError).toBeFalsy();
    expect(r.content[0].text).toMatch(/files are saved, but the page could NOT be checked/);
    expect(fs.existsSync(path.join(dir, "index.html"))).toBe(true);
  });

  it.skipIf(!browser)("reports_faults_and_returns_desktop_and_phone_pictures", async () => {
    process.env.WORKBENCH_BROWSER = browser;
    const r = await save({ page: "index.html", files: [{ path: "index.html", content: '<!doctype html><html lang="en"><head><title>T</title><link rel="stylesheet" href="s.css"></head><body><h1>Hi</h1><a href="gone.html">x</a></body></html>' }, { path: "s.css", content: "h1{color:#eee;width:2000px}" }] });
    const text = r.content[0].text!;
    expect(text).toMatch(/doesn't exist: gone\.html/);
    expect(text).toMatch(/contrast/);
    expect(text).toMatch(/sideways/i);
    expect(r.content.filter((c) => c.type === "image").length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it.skipIf(!browser)("never_lets_a_page_reach_the_network", async () => {
    expect(chromium.name()).toBe("chromium");
    process.env.WORKBENCH_BROWSER = browser;
    const r = await save({ page: "index.html", files: [{ path: "index.html", content: '<!doctype html><html lang="en"><head><title>T</title><script src="https://example.com/a.js"></script></head><body><h1>Hi</h1></body></html>' }] });
    expect(r.content[0].text).toMatch(/example\.com/);
  }, 60_000);
});

describe("tool sets", () => {
  it("offer_only_what_one_main_skill_needs", async () => {
    for (const set of Object.keys(TOOL_SETS) as ToolSet[]) {
      const { tools } = await (await connect(set)).listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_SETS[set]].sort());
    }
  });

  it("tells_models_save_site_has_no_other_arguments", async () => {
    const tool = (await (await connect("website")).listTools()).tools.find((t) => t.name === "save_site")!;
    expect(tool.inputSchema).toMatchObject({ additionalProperties: false, required: ["page"] });
  });

  it("ask_before_every_tool_that_writes", async () => {
    const { tools } = await (await connect()).listTools();
    for (const t of tools) expect(t.annotations?.readOnlyHint, t.name).toBe(!t.name.startsWith("save_"));
  });

  it.each(["site-check", "text-check", "data-check", "campaign-check"])("%s_points_at_files_and_a_tool_set_that_exist", (id) => {
    const args = expandArgs(catalogConnection(findConnector(id)!).args ?? []);
    expect(fs.existsSync(args[0])).toBe(true);
    expect(fs.existsSync(args[1])).toBe(true);
    expect(args.join(" ")).not.toContain("${");
    expect(Object.keys(TOOL_SETS)).toContain(args[args.indexOf("--for") + 1]);
  });
});
