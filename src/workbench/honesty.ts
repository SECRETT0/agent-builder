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
  const forms = [...own.matchAll(/<form\b([^>]*)>([\s\S]*?)(?:<\/form>|$)/gi)].filter((m) => !(own !== source && /data-email\s*=/i.test(m[1])) && !/role\s*=\s*["']?search/i.test(m[1]));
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
  const parts = (t: string) => t.toLowerCase().replace(/[’']/g, "").split(/[^\p{L}\p{N}£$€]+/u).filter(Boolean);
  const page = parts(visible), text = page.join(" ");
  const has = (w: string) => (/\d/.test(w) ? page.includes(w) || text.includes(w.replace(/^[£$€]/, "")) : page.some((p) => p.startsWith(w.slice(0, Math.max(4, w.length - 3))) || (w.length <= 4 && p === w)));
  const gone: string[] = [], partly: string[] = [];
  for (const f of facts) {
    const words = parts(f).filter((w) => /\d/.test(w) || (w.length > 2 && !SMALL.has(w)));
    const absent = words.filter((w) => !has(w));
    const plain = words.filter((w) => !/\d/.test(w)), lost = absent.filter((w) => !/\d/.test(w));
    if (absent.length > lost.length || (lost.length && (plain.length <= 2 || lost.length > plain.length * 0.4))) gone.push(f);
    else if (lost.length) partly.push(`${f} (not found: ${lost.join(", ")})`);
  }
  return { gone, partly };
}
