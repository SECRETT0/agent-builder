import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inventedDetails, missingFacts } from "@/workbench/honesty";
import { Root } from "@/workbench/root";
import { saveSiteFiles, siteInput } from "@/workbench/site";
import { expandKit } from "@/workbench/site-kit";
import { layoutFacts, plannedPages } from "@/workbench/site-pages";
import { drawScene, expandScenes, SCENE_WORDS } from "@/workbench/site-scenes";

const LAYOUT = `<!doctype html><html lang="en"><head><title>Gull Point</title><meta name="description" content="Huts"><style>/* site-kit: lodge */
:root { --main: #1d4e6b; }</style></head><body><header class="top"><div class="wrap"><a class="brand" href="index.html">Gull Point</a><nav><a href="index.html">Home</a><a href="huts.html">Huts</a><a href="story.html">Story</a></nav><a class="btn" href="book.html">Book</a></div></header><main id="main"><!-- page --></main><footer class="foot">hi@gull.example</footer><script>/* site-kit */</script></body></html>`;

describe("a site with several pages", () => {
  let dir: string, root: Root;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pages-")); root = new Root(dir); });
  const read = (f: string) => fs.readFileSync(path.join(dir, "gull", f), "utf8");
  const first = () => saveSiteFiles(root, [{ path: "gull/layout.html", content: LAYOUT }, { path: "gull/index.html", content: "<!-- title: Huts by the sea | description: Two huts -->\n<section><h1>Hello</h1></section>" }], [], ["Two huts", "£110"]);

  it("puts_content_into_the_shared_layout", () => {
    expect(first()).toMatchObject({ newLayout: true, notes: [] });
    const home = read("index.html");
    expect(home).toContain("<title>Huts by the sea</title>");
    expect(home).toContain('content="Two huts"');
    expect(home).toContain('<link rel="stylesheet" href="site.css">');
    expect(home).toContain('<a href="index.html" aria-current="page">Home</a>');
    expect(home).not.toMatch(/<style|facts:/);
    expect(read("site.css")).toContain("--main: #1d4e6b");
    expect(read("site.js")).toContain("site-kit: forms");
    expect(layoutFacts(read("layout.html"))).toEqual(["Two huts", "£110"]);
    expect(plannedPages(read("layout.html"))).toEqual(["index.html", "huts.html", "story.html", "book.html"]);
  });

  it("keeps_the_good_files_when_one_has_no_path", () => {
    first();
    const r = saveSiteFiles(root, [{ path: "gull/huts.html", content: "<h1>Huts</h1>" }, { content: "<h1>Lost page</h1>" }], []);
    expect(r.notes.join()).toMatch(/no path.*Lost page/);
    expect(read("huts.html")).toContain("<title>Huts | Gull Point</title>");
  });

  it("adds_a_mark_that_suits_the_trade_and_survives_an_edit", () => {
    saveSiteFiles(root, [{ path: "gull/layout.html", content: LAYOUT }, { path: "gull/index.html", content: "<h1>Hi</h1>" }], [], ["boat trips from the harbour"]);
    expect(read("index.html")).toMatch(/class="brand" href="index.html"><svg class="mark"[\s\S]*rel="icon"|rel="icon"[\s\S]*class="brand" href="index.html"><svg class="mark"/);
    saveSiteFiles(root, [], [{ path: "gull/layout.html", find: '<a class="brand" href="index.html">Gull Point</a>', replace: '<a class="brand" href="index.html">Gull Point Trips</a>' }]);
    expect(read("index.html").match(/class="mark"/g)).toHaveLength(1);
    expect(read("index.html").match(/rel="icon"/g)).toHaveLength(1);
  });

  it("takes_the_same_edit_twice_after_an_interruption", () => {
    first();
    const edit = [{ path: "gull/index.html", find: "<h1>Hello</h1>", replace: "<h1>Hello again</h1>" }];
    saveSiteFiles(root, [], edit);
    expect(saveSiteFiles(root, [], edit).notes.join()).toMatch(/already made/);
  });

  it("changes_every_page_when_the_layout_changes", () => {
    first();
    saveSiteFiles(root, [{ path: "gull/huts.html", content: '<style>.a { color: red; }</style><h1>Huts</h1><div data-scene="sea day"></div>' }], []);
    saveSiteFiles(root, [], [{ path: "gull/layout.html", find: ">Story<", replace: ">Our story<" }]);
    for (const f of ["index.html", "huts.html"]) expect(read(f)).toContain(">Our story<");
    expect(read("huts.html").match(/<svg viewBox="0 0 1600/g)).toHaveLength(1);
    expect(read("huts.html").match(/\.a \{ color: red; \}/g)).toHaveLength(1);
    expect(read("site.css")).toContain("--main: #1d4e6b");
    expect(layoutFacts(read("layout.html"))).toHaveLength(2);
  });

  it("edits_a_page_by_what_was_sent_and_finds_shared_parts_in_their_file", () => {
    first();
    saveSiteFiles(root, [{ path: "gull/huts.html", content: '<h1>Huts</h1><div class="scene" data-scene="sea day" aria-label="Sea"></div>' }], []);
    saveSiteFiles(root, [], [{ path: "gull/huts.html", find: '<div class="scene" data-scene="sea day" aria-label="Sea">', replace: '<div class="scene" data-scene="sea night" aria-label="Sea">' }]);
    expect(read("huts.html")).toContain('data-scene="sea night" aria-label="Sea" role="img" data-sky="dark"><svg');
    const r = saveSiteFiles(root, [], [{ path: "gull/huts.html", find: ">Story<", replace: ">Us<" }, { path: "gull/layout.html", find: "--main: #1d4e6b", replace: "--main: #123456" }]);
    expect(r.notes.join()).toMatch(/made in layout\.html.*made in site\.css/);
    expect(read("index.html")).toContain(">Us<");
    expect(read("site.css")).toContain("--main: #123456");
  });

  it("takes_a_whole_document_or_separate_styles_too", () => {
    saveSiteFiles(root, [
      { path: "gull/layout.html", content: LAYOUT.replace(/<style>[\s\S]*<\/style>/, '<link rel="stylesheet" href="styles.css">') },
      { path: "gull/styles.css", content: "/* site-kit: lodge */\n.b { color: blue; }" },
      { path: "gull/huts.html", content: "<!doctype html><html><head><title>Our huts</title></head><body><header>Old</header><main><h1>Huts</h1></main></body></html>" },
    ], []);
    expect(read("site.css")).toContain(".b { color: blue; }");
    expect(read("huts.html")).toContain("<title>Our huts</title>");
    expect(read("huts.html")).not.toContain("Old");
    expect(read("huts.html")).toContain("Gull Point</a>");
  });
});

it("accepts_other_names_for_the_two_halves_of_an_edit", () => {
  expect(siteInput({ page: "a.html", edits: [{ path: "a.html", old: "x", new: "y" } as never] }).edits).toEqual([{ path: "a.html", find: "x", replace: "y" }]);
  expect(() => siteInput({ page: "a.html", edits: [{ path: "a.html", find: "x" }] })).toThrow(/"replace"/);
});

it("matches_facts_by_number_and_ignores_the_ones_about_the_site_itself", () => {
  expect(missingFacts(["Max 14 people", "2 hours", "colours green and orange", "five for £40"], "No group is bigger than 14 people. Two hours. Five for £40").gone).toEqual([]);
  expect(missingFacts(["£45 clay workshop", "Bramble"], "A walk").gone).toHaveLength(2);
});

describe("scenes", () => {
  it("draws_every_word_the_same_way_each_time", () => {
    for (const w of [...SCENE_WORDS.place, ...SCENE_WORDS.time, ...SCENE_WORDS.thing]) {
      const { svg, unknown } = drawScene(w);
      expect(svg, w).not.toMatch(/NaN|undefined|Infinity/);
      expect(unknown).toEqual([]);
    }
    const html = '<div data-scene="woods night cabin" aria-label="A cabin"></div>', bare = (s: string) => s.replace(/sc[a-z0-9]+(?=[smto"])/g, "");
    expect(bare(expandScenes(expandScenes(html)))).toBe(bare(expandScenes(html)));
  });
});

it("lists_details_the_facts_do_not_cover", () => {
  const facts = ["The Lantern has a wood-fired hot tub", "minimum two nights", "opened in 2021 by sisters"];
  expect(inventedDetails("Our grandfather felled the trees. Raised 4 metres up. Minimum two nights. A copper bath.\n“We wanted a place where nobody could ring us at all.”", facts))
    .toEqual(["grandfather", "“We wanted a place where nobody could ring us at all.”", "4 metres", "copper"]);
});

const executablePath = [process.env.WORKBENCH_BROWSER, "/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));
describe.skipIf(!executablePath)("the kit's script on larger sites", () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ executablePath, chromiumSandbox: process.getuid?.() !== 0 }); });
  afterAll(async () => { await browser?.close(); });
  const open = async (main: string, width = 1280): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route("**/*", (r) => r.abort());
    await page.setContent(expandKit(`<!doctype html><html lang="en-GB"><head><style>/* site-kit: lodge */</style></head><body><header class="top"><div class="wrap"><a class="brand" href="#">T</a><nav><a href="#a">A</a><a href="#b">B</a><a href="#c">C</a><a href="#d">D</a></nav></div></header><main>${main}</main><footer class="foot"><p>Closed throughout January. Minimum stay two nights.</p><a href="mailto:hi@x.example">hi@x.example</a></footer><script>/* site-kit */</script></body></html>`));
    return page;
  };
  const STAY = '<form data-email="hi@x.example"><label>Cabin <select name="cabin"><option value="">Choose</option><option>The Lantern, sleeps 2, £145 a night</option><option>The Burrow, sleeps 4, £190 a night</option></select></label><label>Guests <input type="number" name="guests"></label><label>Arrive <input type="date" name="arrive"></label><label>Leave <input type="date" name="leave"></label><label><input type="checkbox" name="dog"> Bring a dog, £20 per stay, The Burrow only</label><label><input type="checkbox" name="walk"> Dawn walk, £18 per person</label><button class="btn">Request</button></form>';

  it("prices_a_stay_and_refuses_the_ones_that_cannot_happen", async () => {
    const page = await open(STAY);
    const stay = async (cabin: string, guests: number, from: string, to: string, extras: string[] = []) => {
      await page.evaluate(([c, g, a, b, x]) => {
        const f = document.querySelector("form")!, el = (n: string) => f.elements.namedItem(n) as HTMLInputElement;
        const s = f.querySelector("select")!; s.value = [...s.options].find((o) => o.text.includes(c as string))!.value;
        el("guests").value = String(g); el("arrive").value = a as string; el("leave").value = b as string;
        for (const n of ["dog", "walk"]) el(n).checked = (x as string[]).includes(n);
        f.dispatchEvent(new Event("change"));
      }, [cabin, guests, from, to, extras] as const);
      return page.evaluate(() => `${document.querySelector("form")!.checkValidity() ? "ok" : "no"}: ${(document.querySelector(".sum .total, .sum .wrong") as HTMLElement).innerText.replace(/\s+/g, " ")}`);
    };
    expect(await stay("Burrow", 4, "2040-03-05", "2040-03-08", ["dog", "walk"])).toBe("ok: Total £662"); // 3×190 + 20 + 4×18
    await page.locator('select[name=walk-places]').selectOption("2");
    expect(await page.locator(".sum .total").innerText()).toMatch(/£626/); // only two of the four walk
    expect(await stay("Lantern", 2, "2040-03-24", "2040-03-31")).toBe("ok: Total £1,015"); // over the clock change
    expect(await stay("Lantern", 2, "2020-03-05", "2020-03-08")).toMatch(/^no: .*passed/);
    expect(await stay("Lantern", 2, "2040-12-28", "2041-02-03")).toMatch(/^no: .*runs into January/);
    expect(await stay("Lantern", 2, "2041-01-10", "2041-01-14")).toMatch(/^no: .*closed in January/);
    expect(await stay("Lantern", 2, "2040-03-05", "2040-03-06")).toMatch(/^no: The shortest stay is 2 nights/);
    expect(await stay("Lantern", 2, "2040-03-08", "2040-03-05")).toMatch(/^no: .*after you arrive/);
    expect(await stay("Lantern", 3, "2040-03-05", "2040-03-08")).toMatch(/^no: The Lantern sleeps 2.*somewhere bigger/);
    expect(await stay("Lantern", 2, "2040-03-05", "2040-03-08", ["dog"])).toMatch(/^no: Bring a dog: only in The Burrow/);
    await page.close();
  }, 60_000);

  it("offers_the_next_real_dates_for_classes_on_fixed_days_and_adds_up_places", async () => {
    const page = await open('<p>No classes in August.</p><form data-email="hi@x.example" data-each="£35"><label>Class <select name="class" required><option value="">Choose</option><option>Beginners, Mondays 7pm</option><option>Over 50s, Thu 11am</option></select></label><label>How many people <input type="number" name="people"></label><button class="btn">Send</button></form>');
    const got = await page.evaluate(() => {
      const [cls, date] = [...document.querySelectorAll("select")], people = document.querySelector<HTMLInputElement>("[name=people]")!;
      const before = date.disabled; cls.selectedIndex = 1; cls.dispatchEvent(new Event("change")); people.value = "3"; people.dispatchEvent(new Event("input"));
      return { before, dates: [...date.options].slice(1).map((o) => o.text), required: date.required, sum: document.querySelector(".sum")!.textContent };
    });
    expect(got.before).toBe(true);
    expect(got.required).toBe(true);
    expect(got.dates).toHaveLength(6);
    expect(got.dates.every((d) => /^Monday \d+ /.test(d) && !/August/.test(d))).toBe(true);
    expect(got.sum).toBe("3 at £35£105");
    await page.close();
  }, 60_000);

  it("takes_the_days_from_the_price_list_and_replaces_a_free_date_field", async () => {
    const page = await open('<ul class="prices"><li><b>Beginners</b><span>Mondays and Wednesdays, 7pm</span><strong>£9</strong></li><li><b>Over 50s</b><span>Thursdays, 11am</span><strong>£9</strong></li></ul><form data-email="hi@x.example"><label>Class <select name="class"><option value="">Choose</option><option>Beginners</option><option>Over 50s</option></select></label><label>Date <input type="date" name="when"></label><button class="btn">Send</button></form>');
    const got = await page.evaluate(() => { const [cls, date] = [...document.querySelectorAll("select")]; cls.selectedIndex = 1; cls.dispatchEvent(new Event("change")); return { typed: document.querySelectorAll("input[type=date]").length, name: date.name, days: [...new Set([...date.options].slice(1).map((o) => o.text.split(" ")[0]))].sort() }; });
    expect(got).toEqual({ typed: 0, name: "when", days: ["Monday", "Wednesday"] });
    await page.close();
  }, 60_000);

  it("keeps_dates_inside_the_season", async () => {
    const page = await open('<form data-email="hi@x.example" data-open="May to September"><label>Date <input type="date" name="date"></label><button class="btn">Send</button></form>');
    const ok = (d: string) => page.evaluate((v) => { const f = document.querySelector<HTMLInputElement>("input[type=date]")!; f.value = v; f.dispatchEvent(new Event("change")); return f.checkValidity(); }, d);
    expect([await ok("2040-04-30"), await ok("2040-05-01"), await ok("2040-09-30"), await ok("2040-10-01")]).toEqual([false, true, true, false]);
    await page.close();
  }, 60_000);

  it("reads_no_classes_in_august_as_closed", async () => {
    const page = await open('<p>No classes in August, I go home.</p><form data-email="hi@x.example"><label>Date <input type="date" name="date"></label><button class="btn">Send</button></form>');
    const ok = (d: string) => page.evaluate((v) => { const f = document.querySelector<HTMLInputElement>("input[type=date]")!; f.value = v; f.dispatchEvent(new Event("change")); return f.checkValidity(); }, d);
    expect([await ok("2040-08-09"), await ok("2040-09-06"), await ok("2040-01-10")]).toEqual([false, true, false]);
    await page.close();
  }, 60_000);

  it("filters_a_list_by_number_and_by_yes_or_no", async () => {
    const page = await open('<form data-filter="#l"><label>Guests <select name="sleeps"><option value="">Any</option><option>2</option><option>4</option></select></label><label><input type="checkbox" name="dogs"> Dog</label></form><div id="l"><article data-sleeps="2" data-dogs="no">A</article><article data-sleeps="4" data-dogs="yes">B</article></div>');
    const shown = () => page.evaluate(() => `${[...document.querySelectorAll<HTMLElement>("article")].filter((a) => a.getClientRects().length).map((a) => a.textContent).join("")} ${document.querySelector(".found")!.textContent}`);
    expect(await shown()).toBe("AB Showing 2 of 2");
    await page.selectOption("select", "3");
    expect(await shown()).toBe("B Showing 1 of 2");
    await page.selectOption("select", ""); await page.check("[name=dogs]");
    expect(await shown()).toBe("B Showing 1 of 2");
    expect(await page.locator(".note").count()).toBe(0);
    await page.close();
  }, 60_000);

  it("has_a_phone_menu_that_closes_with_escape", async () => {
    const page = await open("<p>Hello</p>", 390), menu = page.locator("header button");
    expect(await menu.getAttribute("aria-expanded")).toBe("false");
    expect(await page.locator("nav").isVisible()).toBe(false);
    await menu.click();
    expect([await menu.getAttribute("aria-expanded"), await page.locator("nav").isVisible()]).toEqual(["true", true]);
    await page.keyboard.press("Escape");
    expect([await menu.getAttribute("aria-expanded"), await page.locator("nav").isVisible()]).toEqual(["false", false]);
    await page.close();
  }, 60_000);
});
