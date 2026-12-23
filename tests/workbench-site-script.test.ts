import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expandKit } from "@/workbench/site-kit";

const executablePath = [process.env.WORKBENCH_BROWSER, "/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));
const site = (o: { hours: string; prices: string; form: string; contact: string }) => expandKit(`<!doctype html><html lang="en-GB"><head><meta name="viewport" content="width=device-width"><title>T</title><style>/* site-kit */</style></head><body><header class="top"><div class="wrap"><a class="brand" href="#">T</a></div></header><main><section class="hero main"><div class="wrap"><div><h1>Hello</h1><p class="actions"><a class="btn" href="#book">Book a visit</a></p></div></div></section><section><div class="wrap"><ul class="prices">${o.prices}</ul></div></section><section><div class="wrap">${o.hours}</div></section><section id="book"><div class="wrap">${o.form}</div></section></main><footer class="foot"><div class="wrap">${o.contact}</div></footer></body></html>`);
const CONTACT = '<a href="tel:01134960142">0113 496 0142</a> <a href="mailto:hi@x.example">hi@x.example</a>';
const FORM = '<form data-email="" data-subject="Booking"><label>Name <input name="name" required></label><label>Service <select name="service" required><option value="">Choose</option><option>Small dog, £38</option><option>Large dog, £62</option></select></label><label>Preferred date <input type="date" name="date" required></label><button class="btn">Request a booking</button></form>';
const PRICES = "<li><b>Small dog</b><strong>£38</strong></li><li><b>Large dog</b><strong>£62</strong></li><li><b>Nail clip</b><strong>£10</strong></li>";

describe.skipIf(!executablePath)("the site kit's script", () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ executablePath, chromiumSandbox: process.getuid?.() !== 0 }); });
  afterAll(async () => { await browser?.close(); });
  const open = async (html: string, width = 1280): Promise<{ page: Page; mails: string[]; errors: string[] }> => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    await page.route("**/*", (r) => r.abort());
    const mails: string[] = [], errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => { mails.push(decodeURIComponent(e.url)); });
    await page.setContent(html);
    return { page, mails, errors };
  };
  /** The message a date field gives for each weekday, Monday first. */
  const refused = (page: Page) => page.evaluate(() => {
    const f = document.querySelector<HTMLInputElement>("input[type=date]")!;
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].filter((_, i) => { f.value = `2040-01-0${i + 2}`; f.dispatchEvent(new Event("change")); return !f.checkValidity(); }).join(" ");
  });

  it("finds_the_closed_days_however_the_hours_are_written", async () => {
    const cases: [string, string][] = [
      ["<table><tr><td>Monday to Friday</td><td>9am to 5pm</td></tr><tr><td>Sunday</td><td>Closed</td></tr></table>", "Sun"],
      ["<table><tr><td>Tuesday to Saturday</td><td>10am to 8pm</td></tr><tr><td>Sunday &amp; Monday</td><td>Closed</td></tr></table>", "Mon Sun"],
      ["<p>Open Monday to Thursday, 8.30 to 5. Closed Friday to Sunday.</p>", "Fri Sat Sun"],
      ["<p>Mon-Fri 8am-5pm, closed weekends</p>", "Sat Sun"],
      ["<p>Closed Sundays and Mondays.</p>", "Mon Sun"],
      ["<p>Open every day, 9am to 5pm</p>", ""],
      ["<p>Closed Monday mornings. Closed for lunch.</p>", ""],
    ];
    for (const [hours, days] of cases) {
      const { page, errors } = await open(site({ hours, prices: PRICES, form: FORM, contact: CONTACT }));
      expect(await refused(page), hours).toBe(days);
      expect(errors).toEqual([]);
      await page.close();
    }
  }, 60_000);

  it("chooses_the_service_sends_the_details_and_says_what_to_do_next", async () => {
    const { page, mails } = await open(site({ hours: "<p>Closed Sunday</p>", prices: PRICES, form: FORM, contact: CONTACT }));
    expect(await page.locator(".pick").allTextContents()).toEqual(["Book", "Book"]); // no option for a nail clip, so no button
    await page.getByRole("link", { name: "Book Large dog" }).click();
    expect(await page.locator("select").inputValue()).toBe("Large dog, £62");
    await page.fill("[name=name]", "Ann");
    await page.fill("[name=date]", "2040-01-08");
    await page.click("form button");
    expect(mails.filter((m) => m.startsWith("mailto:"))).toEqual([]); // a Sunday
    await page.fill("[name=date]", "2040-01-09");
    await page.click("form button");
    await expect.poll(() => mails.find((m) => m.startsWith("mailto:"))).toMatch(/^mailto:hi@x\.example\?subject=Booking&body=Name: Ann\r\nService: Large dog, £62\r\nPreferred date: Monday,? 9 January 2040$/);
    expect(await page.locator(".ready").innerText()).toMatch(/Nothing has been sent yet[^]*call 0113 496 0142 or email hi@x\.example/);
    await page.close();
  }, 60_000);

  it("asks_for_a_full_phone_number", async () => {
    const { page } = await open(site({ hours: "", prices: PRICES, form: '<form data-email=""><label>Phone <input type="tel" name="phone"></label><button class="btn">Send</button></form>', contact: CONTACT }));
    const valid = async (v: string) => { await page.fill("[name=phone]", v); return page.locator("[name=phone]").evaluate((f: HTMLInputElement) => f.checkValidity()); };
    expect([await valid("Ann"), await valid("123"), await valid("+44 113 496 0142"), await valid("")]).toEqual([false, false, true, true]);
    await page.close();
  }, 60_000);

  it("gives_the_phone_number_when_there_is_no_email_address", async () => {
    const { page, mails } = await open(site({ hours: "", prices: PRICES, form: FORM.replace(/<label>Pref.*?<\/label>/, ""), contact: '<a href="sms:01134960142">0113 496 0142</a>' }));
    expect(await page.locator(".note").innerText()).toBe("This form isn't connected yet. Please text 0113 496 0142.");
    await page.fill("[name=name]", "Ann");
    await page.selectOption("select", { index: 1 });
    await page.click("form button");
    expect(await page.locator(".ready").innerText()).toMatch(/isn't connected yet[^]*Ann[^]*text 0113 496 0142/);
    expect(mails.filter((m) => m.startsWith("mailto:"))).toEqual([]);
    await page.close();
  }, 60_000);

  it("keeps_contact_buttons_in_reach_on_phones_but_not_over_the_form", async () => {
    const { page } = await open(site({ hours: '<div style="height:1500px"><p>Closed Sunday</p></div>', prices: PRICES, form: FORM, contact: CONTACT }), 390);
    const shown = () => page.locator(".kit-reach").isVisible();
    expect(await shown()).toBe(false);
    await page.evaluate(() => scrollTo({ top: 1000, behavior: "instant" }));
    await expect.poll(shown).toBe(true);
    expect(await page.locator(".kit-reach a").allTextContents()).toEqual(["Call", "Book a visit"]);
    await page.evaluate(() => document.querySelector("form")!.scrollIntoView({ behavior: "instant" }));
    await expect.poll(shown).toBe(false);
    await page.close();
  }, 60_000);

  it("sets_a_price_made_of_words_small_enough_to_fit_a_phone", async () => {
    const { page } = await open(site({ hours: "<p>Closed Sunday</p>", prices: "<li><b>Each Tuesday</b><span>7.30 to 9pm</span><strong>£5 or what you can manage</strong></li><li><b>First time</b><strong>Free</strong></li>", form: FORM, contact: CONTACT }), 320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await page.locator(".prices b").first().evaluate((e) => e.getClientRects()[0].height)).toBeLessThan(80);
    await page.close();
  }, 60_000);
});
