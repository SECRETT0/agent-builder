import { sendsForms, withoutKit } from "./site-kit";

/**
 * Things a generated page says that nobody told it: badges, popularity, live opening status,
 * a form that claims to have sent something. The tool can't see what the user said, so claims
 * are listed for the model to compare with the request; the rest is wrong whatever they said.
 */
const CLAIMS: RegExp[] = [
  /\b(?:\w+[ -]){0,2}(?:certified|accredited|licensed|insured|award[- ]winning|qualified)\b(?: \w+)?/gi,
  /\b(?:most popular|best[- ]?sell(?:er|ing)|customer favou?rite|top[- ]rated|highly rated|number one|recommended by)\b/gi,
  /(?<!\w)#1(?!\w)/g,
  /\b(?:trusted|loved|used|chosen) by [\w,+ ]{2,40}/gi,
  /\b(?:\d(?:\.\d)?\s?(?:\/\s?5|stars?|★)|[★⭐]{3,})/gi,
  /\b\d[\d,.]*\+?\s?(?:happy|satisfied)?\s?(?:customers|clients|reviews|projects|years(?: of)? experience|bikes|repairs) ?(?:served|completed|fixed)?\b/gi,
  /\b(?:fully|100%) (?:insured|guaranteed|satisfaction)\b|\bsatisfaction guaranteed\b|\bmoney[- ]back\b|\bno hidden (?:fees|costs|charges)\b|\bfree (?:quotes?|estimates?|consultations?|delivery|parking|cancellation)\b/gi,
  /\b(?:we(?:'|’)ll|we will|we|\w+ will|\w+(?:'|’)ll) (?:always )?(?:call|ring|text|email|contact|reply|respond|confirm|get back|be in touch)\b[^.!?\n]{0,50}/gi,
];
const SENT = /(?:thank(?:s| you)[^.!?"'`<\n]{0,40}(?:request|booking|message|enquiry|inquiry|submission|contact|touch)|(?:request|booking|message|enquiry|inquiry|form|appointment)[^.!?"'`<\n]{0,25}\b(?:received|sent|submitted|confirmed|booked)\b(?! (?:by|to|from|with)\b)|we(?:'|’)?(?:ll| will|'ve|’ve| have) (?:received|got|review)[^.!?"'`<\n]{0,30})/gi;
const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.trim().toLowerCase(), x.trim()])).values()];

/** `source` is the HTML, CSS and JavaScript; `visible` is the text a visitor can read. */
export function checkHonesty(source: string, visible: string, today = new Date()): { broken: string[]; claims: string[] } {
  const broken: string[] = [];
  const own = withoutKit(source).replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, "");
  // Contact and booking forms, not a search box or a filter. The kit handles those marked data-email.
  const forms = [...own.matchAll(/<form\b([^>]*)>([\s\S]*?)(?:<\/form>|$)/gi)].filter((m) => !(own !== source && /data-email\s*=/i.test(m[1])) && !/role\s*=\s*["']?search|data-filter/i.test(m[1]));
  if (forms.length && !sendsForms(source)) {
    const fake = uniq([...own.matchAll(SENT)].map((m) => m[0])).filter((t) => !/\b(?:not|isn(?:'|’)t|hasn(?:'|’)t|nothing|yet)\b/i.test(t));
    const admits = /\b(?:not|isn(?:'|’|\\')t|hasn(?:'|’|\\')t|nothing)\b[^.<\n]{0,30}\b(?:connected|sent|working|live|set up)\b/i.test(own);
    const how = 'Put data-email="their address" on the <form>, delete your own script for it, and end the page with <script>/* site-kit */</script>, which opens an email with the details filled in. Without an address, say "This form isn\'t connected yet. Please call or email."';
    if (fake.length) broken.push(`The form sends nothing, but tells visitors it did: "${fake.slice(0, 3).join('", "')}". They would wait for an answer that never comes. ${how}`);
    else if (!admits && forms.some((m) => /<textarea|type\s*=\s*["']?(?:email|tel|date)|name\s*=\s*["']?(?:e-?mail|phone|message|name)/i.test(m[2]))) broken.push(`The form sends nothing and doesn't say so. Visitors would think they had been in touch. ${how}`);
  }
  const year = today.getFullYear();
  const old = [...visible.matchAll(/(?:©|\(c\)|copyright)[^\n]{0,20}?((?:19|20)\d\d)(?:\s*[-–—]\s*((?:19|20)\d\d))?/gi)].find((m) => Number(m[2] ?? m[1]) !== year) ?? [...visible.matchAll(/\b((?:19|20)\d\d)\s*[-–—]\s*(20\d\d)\b(?=[^\n]{0,60}(?:all rights|©))/gi)].find((m) => Number(m[2]) !== year);
  if (old) broken.push(`"${old[0]}" is out of date: it is ${year}. Use ${year}, or leave the year out.`);
  if (/\b(?:we(?:'|’)?re |we are )?open (?:today|now)\b/i.test(visible) && !/new Date\s*\(/.test(source)) broken.push(`"${visible.match(/\bopen (?:today|now)\b[^\n]{0,30}/i)![0]}" never changes, so it's wrong whenever they're closed. Show the opening hours, or work it out with JavaScript.`);
  const claims = uniq(CLAIMS.flatMap((re) => [...visible.matchAll(re)].map((m) => m[0])));
  return { broken, claims };
}

const SMALL = new Set("the and for with from that this their your our are was were has have had who which each every all any very its into about than then they them you per".split(" "));

/** Facts from the request that aren't on the page: `gone` clearly, `partly` with some words missing. */
export function missingFacts(facts: string[], visible: string): { gone: string[]; partly: string[] } {
  const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const parts = (t: string) => t.toLowerCase().replace(/[’']/g, "").replace(/\b[a-z]+\b/g, (w) => (NUMBERS.indexOf(w) > 1 ? String(NUMBERS.indexOf(w)) : w)).split(/[^\p{L}\p{N}£$€]+/u).filter(Boolean);
  const page = parts(visible), text = page.join(" ");
  const has = (w: string) => (/\d/.test(w) ? page.includes(w) || text.includes(w.replace(/^[£$€]/, "")) : page.some((p) => p.startsWith(w.slice(0, Math.max(4, w.length - 3))) || (w.length <= 4 && p === w)));
  const gone: string[] = [], partly: string[] = [];
  for (const f of facts) {
    if (/\b(?:colou?rs?|fonts?|logo|pages?|menu|filter|form|accessible|javascript|html)\b/i.test(f)) continue; // about the site, not for its text
    const words = parts(f).filter((w) => /\d/.test(w) || (w.length > 2 && !SMALL.has(w)));
    const absent = words.filter((w) => !has(w));
    const soft = (w: string) => !/\d/.test(w) || !f.includes(w.replace(/\D/g, "")); // words, and numbers written as words
    const plain = words.filter(soft), lost = absent.filter(soft);
    if (absent.length > lost.length || (lost.length && (words.length > plain.length ? lost.length === plain.length : plain.length <= 2 || lost.length > plain.length * 0.4))) gone.push(f);
    else if (lost.length) partly.push(`${f} (not found: ${lost.map((w) => (/^\d+$/.test(w) ? NUMBERS[Number(w)] : w)).join(", ")})`);
  }
  return { gone, partly };
}

/** Prices on the page that the list of facts doesn't have. A customer will ask to pay them. */
export function inventedPrices(visible: string, facts: string[]): string[] {
  const value = (p: string) => Number(p.replace(/[^\d.]/g, "").replace(/\.$/, "")), known = facts.join("\n");
  const given = new Set((known.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(value)), base = [...given].filter((n) => n > 0).slice(0, 40);
  const worked = (v: number) => base.some((a) => base.some((b) => [a * b, a + b, a - b, a / b].some((x) => Math.abs(x - v) < 0.006)));
  return uniq([...visible.matchAll(/[£$€]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d{2})?\s?(?:€|euros?\b|pounds\b|dollars\b)/g)].map((m) => m[0])).filter((p) => value(p) > 0 && !given.has(value(p)) && !worked(value(p)));
}

/**
 * Concrete things a page says that the list of facts doesn't cover: relatives, quotations,
 * measurements, and what is provided. Invented detail is what light models add most, and the
 * owner is the one who has to answer for it. Only meant as a list to compare, so it is short.
 */
const DETAILS: RegExp[] = [
  /\b(?:grand(?:father|mother|dad|ma|pa|parents?)|great[- ]grand\w+|uncles?|aunts?|godfather|ancestors?)\b/gi,
  /[“"][^“”"\n]{25,160}[”"]/g,
  /\b(?:\d+(?:\.\d+)?|two|three|four|five|six|seven|eight|ten|twelve|twenty|thirty)[ -](?:metres?|meters?|feet|foot|ft|miles?|km|acres?|minutes?|mins|hours?|generations?|decades?|years?)\b/gi,
  /\b(?:king|queen|double)[- ]?size(?:d)?\b|\b(?:champagne|prosecco|cider|hampers?|breakfast|binoculars|telescopes?|saunas?|log burners?|wood[- ]burn(?:er|ing stoves?)|copper|roll[- ]top|underfloor|skylights?|kitchenettes?|guides?|guided|wi-?fi|parking|towels|robes|linen|toiletries|marshmallows|blankets?|hot chocolate|locally sourced|organic|vegan|gluten[- ]free|eco[- ]friendly|sustainabl[ey]|solar)\b/gi,
  /\b(?:includes?|including|comes? with|complete with|equipped with|stocked with|we provide|provided)\b[^.!?\n]{4,60}/gi,
];
export function inventedDetails(visible: string, facts: string[]): string[] {
  const known = facts.join("\n"), missing = (t: string) => { const m = missingFacts([t], known); return m.gone.length + m.partly.length > 0; };
  return uniq(DETAILS.flatMap((re) => [...visible.matchAll(re)].map((m) => m[0]))).filter(missing).slice(0, 12);
}
