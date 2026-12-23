/**
 * A small mark beside the business's name and in the browser tab. Light models leave both out.
 * Each is a bold shape on a 32 by 32 grid; `a` is drawn in the text colour, `b` in the accent.
 */
interface Mark { words: RegExp; a: string; b: string }
const MARKS: Record<string, Mark> = {
  cabin: { words: /\b(cabins?|lodges?|huts?|cottages?|glamping|retreats?|treehouse)\b/gi, a: "M16 3L31 17H26V29H20V20H12V29H6V17H1Z", b: "M12 20h8v9h-8Z" },
  house: { words: /\b(hotels?|guesthouse|b&b|rooms?|homes?|estate|lettings?|builders?|roof\w*|joiner\w*|carpent\w*)\b/gi, a: "M3 29V12L16 3L29 12V29H3ZM8 24h6v-7H8Z", b: "M18 29V17h6v12Z" },
  boat: { words: /\b(boats?|sail\w*|harbours?|skipper|fishing|ferry|yachts?|marina)\b/gi, a: "M2 22H30L26 29H6Z", b: "M15 2V20H4Q12 12 15 2ZM18 6Q25 13 27 20H18Z" },
  tree: { words: /\b(woods?|woodland|forest|trees?|outdoors?|hik\w*|camp\w*)\b/gi, a: "M16 2L25 14H20L28 25H4L12 14H7Z", b: "M14 25h4v6h-4Z" },
  leaf: { words: /\b(garden\w*|plants?|florist\w*|flowers?|landscap\w*|organic|nursery)\b/gi, a: "M4 28Q0 4 29 3Q30 30 8 25L4 30Z", b: "M6 27Q12 16 22 10Q13 20 9 28Z" },
  barn: { words: /\b(farms?|barns?|sheep|goats?|donkeys?|hens?|orchard)\b/gi, a: "M2 13L7 6L16 2L25 6L30 13V30H2Z", b: "M10 30V17H22V30ZM13 9h6v4h-6Z" },
  loaf: { words: /\b(baker\w*|bread|sourdough|loa(?:f|ves)|buns?|cakes?|pastr\w*)\b/gi, a: "M2 15Q2 6 16 6T30 15Q30 19 27 19V28H5V19Q2 19 2 15Z", b: "M9 11l3-2v6l-3 2ZM15 10l3-2v6l-3 2ZM21 11l3-2v6l-3 2Z" },
  cup: { words: /\b(caf[eé]s?|coffee|espresso|tea|brunch|bistro|restaurants?|kitchen|pasta|cook\w*|bak(?:e|es|ing) class\w*)\b/gi, a: "M3 11H23V20Q23 28 15 28H11Q3 28 3 20ZM23 13H26Q30 13 30 17T26 22H23V19H26Q27 19 27 17T26 16H23Z", b: "M8 8Q6 5 8 2h2Q8 5 10 8ZM15 8Q13 5 15 2h2Q15 5 17 8Z" },
  keys: { words: /\b(pianos?|music\w*|tuning|tuner|orchestra|singing|choir|violins?|guitars?)\b/gi, a: "M2 4H30V28H2ZM5 7V25H11V17H9V7ZM13 7V17H12V25H19V17H18V7H13ZM22 7V17H20V25H27V7Z", b: "M9 7h4v10H9ZM18 7h4v10h-4Z" },
  wheel: { words: /\b(bikes?|cycles?|cycling|garage|mechanics?|tyres?|mot)\b/gi, a: "M16 2A14 14 0 1 0 16 30A14 14 0 1 0 16 2ZM16 6A10 10 0 1 1 16 26A10 10 0 1 1 16 6Z", b: "M15 7h2v18h-2ZM7 15h18v2H7ZM12 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0Z" },
  paw: { words: /\b(dogs?|cats?|pets?|groom\w*|kennels?|vets?)\b/gi, a: "M16 15Q24 17 24 24Q24 29 16 27Q8 29 8 24Q8 17 16 15Z", b: "M3 13a3 4 0 1 0 6 0a3 4 0 1 0-6 0ZM10 6a3 4.5 0 1 0 6 0a3 4.5 0 1 0-6 0ZM17 6a3 4.5 0 1 0 6 0a3 4.5 0 1 0-6 0ZM24 13a3 4 0 1 0 6 0a3 4 0 1 0-6 0Z" },
  comb: { words: /\b(barbers?|barbershop|hair\w*|salon|fades?)\b/gi, a: "M3 4H29V13H27V28H24V13H22V28H19V13H17V28H14V13H12V28H9V13H7V28H4V13H3Z", b: "M3 4h26v4H3Z" },
  pot: { words: /\b(potter\w*|ceramics?|clay|studio|craft\w*|makers?|gallery)\b/gi, a: "M10 3H22L20 9Q29 14 27 22Q25 29 20 30H12Q7 29 5 22Q3 14 12 9Z", b: "M5 17H27L26.5 21H5.5Z" },
  steps: { words: /\b(danc\w*|ballet|fitness|gym|pilates|yoga|classes)\b/gi, a: "M2 30A14 14 0 0 1 16 16V30Z", b: "M16 16V2A14 14 0 0 1 30 16Z" },
  drop: { words: /\b(plumb\w*|water|clean\w*|swim\w*|pool|laundry)\b/gi, a: "M16 2Q27 15 27 21A11 10 0 0 1 5 21Q5 15 16 2Z", b: "M10 21a6 5.5 0 0 0 6 5.5v-3a3 2.5 0 0 1-3-2.5Z" },
  heart: { words: /\b(clinic\w*|physio\w*|therap\w*|care|carers?|health\w*|charit\w*|massage|dent\w*)\b/gi, a: "M16 29L4 17Q-1 9 6 5Q12 2 16 9Q20 2 26 5Q33 9 28 17Z", b: "M14 11h4v4h4v4h-4v4h-4v-4h-4v-4h4Z" },
  book: { words: /\b(books?hop|books|library|tutor\w*|teach\w*|school|lessons?|courses?)\b/gi, a: "M2 5Q10 3 15 7V28Q10 24 2 26ZM30 5Q22 3 17 7V28Q22 24 30 26Z", b: "M21 4V15L24 12L27 15V4Z" },
};
export const MARK_WORDS = Object.keys(MARKS);

const draw = (m: Mark, a: string, b: string) => `<path fill="${a}" fill-rule="evenodd" d="${m.a}"/><path fill="${b}" d="${m.b}"/>`;

/** `about` is any text that says what the business is. No match, no mark: a wrong one is worse. */
export function pickMark(about: string): string | null {
  const best = Object.entries(MARKS).map(([name, m]) => ({ name, n: (about.match(m.words) ?? []).length })).sort((x, y) => y.n - x.n)[0];
  return best.n ? best.name : null;
}

/** Put the mark in the header's name and the tab, unless the page has its own. */
export function addMark(html: string, about: string): string {
  const brand = html.match(/<a\b[^>]*\bclass\s*=\s*["'][^"']*\bbrand\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
  if (!brand) return html;
  const asked = brand[0].match(/\bdata-mark\s*=\s*["']([a-z]*)["']/i)?.[1], name = asked && asked in MARKS ? asked : asked === "none" ? null : pickMark(about);
  if (!name) return html;
  const mark = MARKS[name];
  let done = html;
  if (!/<(?:svg|img)\b/i.test(brand[1])) done = done.replace(brand[0], () => brand[0].replace(/^<a\b[^>]*>/i, (open) => `${open}<svg class="mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" data-art>${draw(mark, "currentColor", "var(--accent)")}</svg>`));
  if (!/<link\b[^>]*rel=["'][^"']*icon/i.test(done)) {
    const colour = (v: string, or: string) => [...html.matchAll(new RegExp(`--${v}:\\s*(#[0-9a-f]{3,8})\\b`, "gi"))].at(-1)?.[1] ?? or;
    const icon = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>${draw(mark, colour("main", "#1f4e56"), colour("accent", "#d9822b")).replace(/"/g, "'")}</svg>`;
    done = done.replace(/<\/head>/i, (m) => `<link rel="icon" href="data:image/svg+xml,${icon.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}">\n${m}`);
  }
  return done;
}
