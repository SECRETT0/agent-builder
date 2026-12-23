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

  it("keeps_the_good_edits_and_shows_the_real_text_for_one_that_fails", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "a.css", content: "x{} y{} y{}\n.price-list { color: red; }\n" }], []);
    const { notes } = saveSiteFiles(root, [], [{ path: "a.css", find: "x{}", replace: "w{}" }, { path: "a.css", find: "y{}", replace: "" }, { path: "a.css", find: ".price-list { color: blue; margin: 0 }", replace: "z" }]);
    expect(fs.readFileSync(path.join(dir, "a.css"), "utf8")).toContain("w{} y{} y{}");
    expect(notes.join()).toMatch(/NOT MADE: 2 of 3 edits[\s\S]*appears 2 times[\s\S]*nearest line in the file is: \.price-list \{ color: red; \}/);
  });

  it("saves_nothing_and_says_so_when_no_edit_can_be_placed", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "a.css", content: "x{}" }], []);
    expect(() => saveSiteFiles(root, [], [{ path: "a.css", find: "z{}", replace: "" }])).toThrow(/Nothing was saved/);
  });

  it("finds_text_whose_spacing_or_quotes_differ_but_not_other_words", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "a.html", content: '<li>\n  <b>Rye</b>\n  <strong>£5</strong>\n</li>' }], []);
    saveSiteFiles(root, [], [{ path: "a.html", find: "<li><b>Rye</b> <strong>£5</strong></li>", replace: "<li><b>Rye</b></li>" }]);
    expect(fs.readFileSync(path.join(dir, "a.html"), "utf8")).toBe("<li><b>Rye</b></li>");
    expect(() => saveSiteFiles(root, [], [{ path: "a.html", find: "<b>Ryes</b>", replace: "" }])).toThrow(/isn't there/);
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

  it("swaps_the_kit_markers_for_the_stylesheet_and_script", () => {
    const root = new Root(dir);
    saveSiteFiles(root, [{ path: "a.html", content: "<style>\n/* site-kit */\n:root{--main:#123}</style><script>/* site-kit */</script>" }, { path: "b.html", content: "<style>p{}</style>" }], []);
    const page = root.read("a.html");
    expect(page).toMatch(/<style>[^]*\.prices li[^]*:root\{--main:#123\}<\/style><script>[^]*data-email[^]*<\/script>/);
    expect(page).not.toMatch(/\/\* site-kit \*\//);
    expect(page.match(/end of site-kit/g)).toHaveLength(1);
    expect(root.read("b.html")).toBe("<style>p{}</style>");
  });

  it("connects_a_form_whose_own_script_sends_nothing", () => {
    const root = new Root(dir);
    const page = (form: string, script: string) => `<body><style>/* site-kit */</style>${form}<a href="mailto:a@b.example">a@b.example</a>${script}</body>`;
    const save1 = (html: string) => { saveSiteFiles(root, [{ path: "f.html", content: html }], []); return root.read("f.html"); };
    const fake = save1(page('<form id="f">x</form>', '<script>f.onsubmit=()=>alert("Request prepared")</script>'));
    expect(fake).toContain('<form data-email="a@b.example" id="f">');
    expect(fake.match(/stopImmediatePropagation/g)).toHaveLength(1);
    expect(save1(page('<form data-email="">x</form>', "<script>/* site-kit */</script>")).match(/stopImmediatePropagation/g)).toHaveLength(1);
    for (const own of [page('<form id="f">x</form>', '<script>fetch("https://x.example")</script>'), page('<form action="https://x.example">x</form>', "")]) expect(save1(own)).not.toContain("stopImmediatePropagation");
  });

  it.skipIf(!browser)("points_out_a_plain_page_and_an_unwritten_email_address", async () => {
    process.env.WORKBENCH_BROWSER = browser;
    const page = (body: string, css = "") => [{ path: "index.html", content: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>T</title><style>${css}</style></head><body>${body}</body></html>` }];
    const plain = (await save({ page: "index.html", files: page('<header style="display:flex;width:150px"><a href="tel:1">0117 496 0123</a><a href="#f">Book a repair</a></header><h1>Hi</h1><a id="f" href="mailto:a@b.example">Email us</a><footer style="background:#123;color:#fff;margin:20px">x</footer>') })).content[0].text!;
    for (const x of [/headline is only/, /default font/, /stops short of the edges/, /a@b\.example is used but never written out/, /500px wide the header is cramped/]) expect(plain).toMatch(x);
    const kit = (await save({ page: "index.html", files: page('<header class="top"><div class="wrap"><a class="brand" href="#">Tidewater Cycles</a><nav><a href="#b">Book</a></nav><a class="btn" href="tel:1">0117 496 0123</a></div></header><main><section class="hero main"><div class="wrap"><h1>Bike repairs</h1></div></section><section id="b"><form class="wrap" data-email="a@b.example"><label>Name <input name="n"></label><button class="btn">Email us</button></form></section></main><footer class="foot"><div class="wrap">x</div></footer><script>/* site-kit */</script>', "/* site-kit */ :root{--head:Bungee,sans-serif}") })).content[0].text!;
    expect(kit).not.toMatch(/MUST FIX|cramped|never written out|stops short|headline is only|default font/);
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
