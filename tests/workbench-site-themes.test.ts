import { describe, expect, it } from "vitest";
import { expandKit } from "@/workbench/site-kit";
import { linkFonts, pickTheme, themeCss, THEMES } from "@/workbench/site-themes";

const luminance = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const page = (css: string, body: string) => `<html><head><title>T</title><style>${css}</style></head><body>${body}</body></html>`;

describe("looks for the site kit", () => {
  it("all_have_readable_colours", () => {
    for (const [name, t] of Object.entries(THEMES)) {
      const v = Object.fromEntries([...t.vars.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
      for (const [text, bg] of [["deep", "paper"], ["deep", "tint"], ["on-deep", "deep"], ["on-main", "main"], ["on-accent", "accent"]]) expect(contrast(v[text], v[bg]), `${name}: ${text} on ${bg}`).toBeGreaterThan(5);
    }
  });
  it("are_picked_from_the_words_on_the_page", () => {
    for (const [text, name] of [["Piano lessons for adults", "music"], ["Bike repairs in Bristol", "workshop"], ["Dog grooming for nervous dogs", "garden"], ["Sourdough bread", "bakery"], ["Physiotherapy for runners", "care"], ["Hello", "office"]]) expect(pickTheme(`<style>.shop{}</style><h1>${text}</h1>`)).toBe(name);
  });
  it("fill_in_colours_and_fonts_a_light_model_left_out", () => {
    const html = expandKit(page("/* site-kit */ .wrap{max-width:800px;padding:0 1rem}", "<h1>Piano lessons</h1>"));
    expect(html).toContain("/* look: music */");
    expect(html).toMatch(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Newsreader[^"]*family=Libre\+Franklin/);
    expect(expandKit(page("/* site-kit: venue */", "<h1>Piano lessons</h1>"))).toContain("/* look: venue */");
    expect(expandKit(page("/* site-kit: nonsense */", "<h1>Piano lessons</h1>"))).toContain("/* look: music */");
  });
  it("leave_a_page_with_its_own_colours_and_fonts_alone", () => {
    const own = expandKit(page('/* site-kit */ :root{--paper:#fff;--head:"Figtree",sans-serif;--text:"My Own Font",serif}', "<h1>Piano lessons</h1>"));
    expect(own).not.toContain("/* look:");
    expect(own).toContain("family=Figtree");
    expect(own).not.toContain("My+Own");
    const linked = page(themeCss("office"), "").replace("<style>", '<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans"><style>');
    const done = linkFonts(linked);
    expect(done.match(/fonts\.googleapis\.com\/css2/g)).toHaveLength(1);
    expect(done).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
    expect(linkFonts(done)).toBe(done);
  });
});
