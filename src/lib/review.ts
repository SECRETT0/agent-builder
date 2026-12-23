/**
 * Looks over finished work the way the person who asked for it would, before they see it: is it
 * as long as they said, do the dates exist, were the sources opened, does every price come from
 * somewhere? Pure rules, no model. Each problem is a sentence the agent can act on, so the
 * caller can send the list back once or twice and show the person what is still open.
 *
 * The rules look for faults light models make often. They miss things, and now and then flag
 * something that is fine, which is why each one says what to do if it is.
 */
import { countWords, DAY, monthIndex, MONTH, proseLines, spell, squash, unsupported, weekdayFaults, WEEKDAYS as DAYS, yearOf } from "../workbench/text";

export interface ReviewCall { name: string; input: unknown; output: string; error?: boolean }
export interface ReviewFile { path: string; text: string }
export interface ReviewInput {
  /** Everything the person wrote in this conversation. */
  request: string;
  /** Tool calls, in order. */
  calls: ReviewCall[];
  /** Text files the agent wrote or changed, as they are now. */
  files: ReviewFile[];
  /** The agent's last message. */
  reply: string;
  /** ISO date, such as 2026-12-23. */
  today: string;
}

/** "campaign_check__check_text" is check_text. */
const bare = (name: string) => name.split("__").at(-1)!.split(".").at(-1)!.toLowerCase();
const inputText = (c: ReviewCall) => (typeof c.input === "string" ? c.input : JSON.stringify(c.input ?? "")) ?? "";
/** `kind` is stable, for logs and for counting repeats; `text` is for the agent and the person. */
export interface Problem { kind: ProblemKind; text: string }
export type ProblemKind = "not-delivered" | "ads-missing" | "gaps-untold" | "length" | "few-sources" | "made-up-links" | "unlinked-sources" | "no-running-cost" | "unqueried-share" | "unqueried-amount" | "unproved-trend" | "wrong-weekday" | "start-day" | "start-day-clash" | "made-up-price" | "made-up-promise" | "banned-phrase" | "number-not-in-notes" | "quote-not-in-notes" | "overclaim" | "too-few-places" | "refunds-unread";
const clip = (s: string, n = 90) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const list = (xs: string[], n = 6) => { const u = [...new Set(xs)]; return u.slice(0, n).join("; ") + (u.length > n ? `; and ${u.length - n} more` : ""); };
const quoted = (xs: string[], n = 6) => list(xs.map((x) => `"${clip(x)}"`), n);
const ext = (p: string) => p.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
const visible = (f: ReviewFile) => (/^html?$/.test(ext(f.path)) ? f.text.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ").replace(/<[^>]+>/g, " ").replace(/&pound;/g, "£").replace(/&amp;/g, "&").replace(/&(?:rsquo|#39|apos);/g, "'").replace(/&nbsp;/g, " ") : f.text);

// ---------- length ----------

export interface Wanted { min?: number; max?: number; said: string }

/** "a 700-word post", "about 300 words", "under 200 words", "150 to 200 words". */
export function wantedLength(request: string): Wanted | null {
  const n = (s: string) => Number(s.replace(/,/g, ""));
  const range = request.match(/(\d[\d,]*)\s*(?:-|–|to|and)\s*(\d[\d,]*)[\s-]*words?\b/i);
  if (range && n(range[2]) > n(range[1]) && n(range[2]) >= 20) return { min: n(range[1]), max: n(range[2]), said: range[0].trim() };
  const m = request.match(/(?:\b(under|below|up to|at most|no more than|max(?:imum)?(?: of)?|within|less than|at least|over|more than|min(?:imum)?(?: of)?)\s+)?(\d[\d,]*)[\s-]*words?\b(?:\s+(max(?:imum)?|or (?:less|fewer|more)|min(?:imum)?|at (?:most|least)|tops))?/i);
  if (!m || n(m[2]) < 20) return null;
  const limit = `${m[1] ?? ""} ${m[3] ?? ""}`.toLowerCase(), size = n(m[2]), said = m[0].trim();
  if (/under|below|up to|most|no more|max|within|less|fewer|tops/.test(limit)) return { max: size, said };
  if (/at least|over|more|min/.test(limit)) return { min: size, said };
  return { min: Math.round(size * 0.9), max: Math.round(size * 1.1), said };
}

/** The piece the length was meant for: the written file nearest to it, or the reply when nothing was saved. */
function lengthProblem(o: ReviewInput): Problem | null {
  const want = wantedLength(o.request);
  if (!want || new RegExp(`(?:each|every|per)[^.\\n]{0,30}${want.said.replace(/[^\w\s]/g, ".")}|${want.said.replace(/[^\w\s]/g, ".")}[^.\\n]{0,12}(?:each|every|per)\\b`, "i").test(o.request)) return null;
  const pieces = o.files.filter((f) => /^(?:md|txt|markdown)$/.test(ext(f.path)) && !/notes|source/i.test(f.path)).map((f) => ({ name: f.path, words: countWords(proseLines(f.text).join("\n")) }));
  if (!pieces.length) { const words = countWords(o.reply); if (words < 60) return null; pieces.push({ name: "your answer", words }); }
  const off = (w: number) => (want.min && w < want.min ? want.min - w : want.max && w > want.max ? w - want.max : 0);
  const p = pieces.sort((a, b) => off(a.words) - off(b.words))[0];
  if (!off(p.words)) return null;
  const short = !!want.min && p.words < want.min;
  return { kind: "length", text: `${p.name} has ${p.words} words, and the person asked for "${want.said}". ${short
    ? `Add about ${Math.max(20, off(p.words))} words of substance: facts from their notes that got one line or none, a step told in full, an example they gave. Don't pad, and don't invent.`
    : `Cut about ${Math.max(10, off(p.words))} words: whole points first, then sentences that repeat.`} Save it again, and count with a tool, not by feel.` };
}

// ---------- dates ----------

/** The day something starts, when the person or the text gives exactly one. */
function startDate(text: string, today: string): Date | null {
  const now = new Date(`${today}T00:00:00Z`), found = new Map<number, Date>();
  const add = (d: string, m: string) => { const month = monthIndex(m), at = new Date(Date.UTC(yearOf(Number(d), month, now), month, Number(d))); found.set(at.getTime(), at); };
  const lead = `\\b(?:starts?|starting|begins?|beginning|opens|opening)\\b(?:\\s+(?:on|from))?\\s+(?:(?:${DAY})(?:day)?,?\\s+)?(?:the\\s+)?`;
  for (const m of text.matchAll(new RegExp(`${lead}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\b`, "gi"))) add(m[1], m[2]);
  for (const m of text.matchAll(new RegExp(`${lead}(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi"))) add(m[2], m[1]);
  return found.size === 1 ? [...found.values()][0] : null;
}

function dateProblems(o: ReviewInput, written: string, given: string): Problem[] {
  const out: Problem[] = [], faults = weekdayFaults(`${written}\n${o.reply}`, o.today).filter((f) => !weekdayFaults(given, o.today).includes(f));
  if (faults.length) out.push({ kind: "wrong-weekday", text: `These days and dates don't go together: ${list(faults, 8)}. Correct each one in every file, and check that what goes out that day still makes sense.` });
  const told = startDate(given, o.today), start = told ?? startDate(written, o.today);
  if (!start) return out;
  const day = DAYS[start.getUTCDay()];
  const said = [...written.matchAll(new RegExp(`\\b(?:starts?|starting|begins?|beginning)\\s+(?:on\\s+|this\\s+|next\\s+)?((?:${DAY})(?:day)?)\\b(?!,?\\s+(?:the\\s+)?(?:\\d|${MONTH}))`, "gi"))].filter((m) => !day.toLowerCase().startsWith(m[1].slice(0, 3).toLowerCase()));
  if (said.length) out.push({ kind: "start-day", text: `The text says ${quoted(said.map((m) => m[0]))}, but it starts on ${day} ${spell(start)}.` });
  // Classes on Tuesdays and Thursdays can't start on a Wednesday. Only the person can say which is wrong.
  const held = [...given.matchAll(new RegExp(`\\b(?:class(?:es)?|sessions?|lessons?|courses?|workshops?|rehearsals?)\\b[^.\\n]{0,30}?((?:\\b(?:${DAY})(?:s?days?)?\\b[\\s,+&/]*(?:and\\s+)?)+)`, "gi"))].flatMap((m) => [...m[1].matchAll(new RegExp(`(?:${DAY})`, "gi"))].map((d) => d[0].slice(0, 3).toLowerCase()));
  if (told && held.length && !held.includes(day.slice(0, 3).toLowerCase()) && !new RegExp(`\\b${day}\\b`, "i").test(o.reply)) {
    out.push({ kind: "start-day-clash", text: `${spell(start)}, the start date, is a ${day}, but the person says it is held on ${[...new Set(held)].map((h) => DAYS.find((d) => d.toLowerCase().startsWith(h))).join(" and ")}. Don't choose for them: keep their date, and point this out near the top of your message so they can correct it.` });
  }
  return out;
}

/** Twenty places wanted, but two classes of six: the sum the person will be glad somebody did. */
function capacityProblem(o: ReviewInput, written: string, given: string): Problem | null {
  const wanted = Math.max(0, ...[...given.matchAll(/\b(\d{1,4})\s+(?:places|spaces|seats|spots|people|students)\b(?!\s*(?:max|each|per|a |at most))/gi)].map((m) => Number(m[1])));
  const size = Number(given.match(/\b(\d{1,3})\s+(?:people|places|students|per class|a class|in a class)\s*(?:max\w*|at most|each|per (?:class|session)|a (?:class|session))/i)?.[1] ?? given.match(/\b(?:max(?:imum)?(?: of)?|up to|only)\s+(\d{1,3})\s+(?:people\s+)?(?:per|in a|a|each)\s+(?:class|session|group)/i)?.[1] ?? 0);
  const days = new Set([...given.matchAll(new RegExp(`\\b(?:class(?:es)?|sessions?|lessons?|workshops?)\\b[^.\\n]{0,30}?((?:\\b(?:${DAY})(?:s?days?)?\\b[\\s,+&/]*(?:and\\s+)?)+)`, "gi"))].flatMap((m) => [...m[1].matchAll(new RegExp(DAY, "gi"))].map((d) => d[0].slice(0, 3).toLowerCase())));
  if (!size || !days.size || wanted <= size * days.size) return null;
  const holds = size * days.size;
  if (new RegExp(`\\b${holds}\\b`).test(`${o.reply}`)) return null;
  return { kind: "too-few-places", text: `The person wants to fill ${wanted} places, but ${days.size} ${days.size === 1 ? "class" : "classes"} a week of ${size} hold only ${holds}. Say this near the top of your message${written ? " and of the plan" : ""}, with what would solve it (more classes, or a goal of ${holds}), and ask which is right.` };
}

// ---------- research ----------

const SEARCH = /search/, OPEN = /fetch|crawl|contents|get_page|read_url|scrape|extract|browse|open_url|navigate/;
const LINK = /https?:\/\/[^\s"'<>\\)\]]+/g;
const place = (u: string) => u.replace(/^https?:\/\/(?:www\.)?/, "").replace(/[#?].*$/, "").replace(/[/.,;:]+$/, "").toLowerCase();

function researchProblems(o: ReviewInput, written: string): Problem[] {
  const out: Problem[] = [], good = o.calls.filter((c) => !c.error);
  const searches = good.filter((c) => SEARCH.test(bare(c.name)) && !/file|director|doc/.test(bare(c.name)));
  if (!searches.length) return out;
  const text = written || o.reply, links = [...new Set([...text.matchAll(LINK)].map((m) => m[0]))];
  const asked = /\b(?:research|sources?|report|cite|evidence|compare)\b/i.test(o.request);
  if (!asked && links.length < 3) return out;
  const opened = new Set(good.filter((c) => OPEN.test(bare(c.name)) && !SEARCH.test(bare(c.name))).flatMap((c) => [...inputText(c).matchAll(LINK)].map((m) => place(m[0]))));
  const found = [...new Set(good.filter((c) => SEARCH.test(bare(c.name))).flatMap((c) => [...c.output.matchAll(LINK)].map((m) => m[0])))];
  if (searches.length < 3 || opened.size < 3) {
    const next = found.filter((u) => !opened.has(place(u))).slice(0, 5);
    out.push({ kind: "few-sources", text: `This rests on ${searches.length} search${searches.length === 1 ? "" : "es"} and ${opened.size} opened page${opened.size === 1 ? "" : "s"}. ${searches.length < 3 ? "Search for what is still missing, several at once: what it costs to run or own, the rule or grant from whoever sets it, what goes wrong, and their exact case or place. " : ""}Open at least ${Math.max(1, 4 - opened.size)} more pages and read them${next.length ? `, such as ${next.join(" , ")}` : ""}. Then correct the report from what they say.` });
  }
  const seen = new Set(good.flatMap((c) => [...`${inputText(c)} ${c.output}`.matchAll(LINK)].map((m) => place(m[0]))));
  const own = new Set(good.filter((c) => /^(?:save_|write_|edit_|create_)/.test(bare(c.name))).flatMap((c) => [...inputText(c).matchAll(LINK)].map((m) => place(m[0]))));
  const real = new Set(good.filter((c) => !/^(?:save_|write_|edit_|create_)/.test(bare(c.name))).flatMap((c) => [...`${inputText(c)} ${c.output}`.matchAll(LINK)].map((m) => place(m[0]))));
  const madeUp = links.filter((u) => (own.has(place(u)) || !seen.has(place(u))) && !real.has(place(u)) && !o.request.includes(u));
  if (madeUp.length) out.push({ kind: "made-up-links", text: `These links never came up in a search or a page you opened: ${list(madeUp, 5)}. Replace each with the page the fact really comes from, or take the fact out.` });
  const loose = [...text.matchAll(/\[([A-Z][^\]\n]{2,40},? (?:19|20)\d\d)\](?!\()/g)].map((m) => m[0]);
  if (loose.length) out.push({ kind: "unlinked-sources", text: `These sources are named without a link: ${list(loose, 5)}. Put the link on the name, where the claim is: [Ofgem, 2026](https://…).` });
  if (/\b(?:should (?:we|i)|worth (?:it|replacing|buying)|replace|or (?:get|buy|switch))\b/i.test(o.request) && !/[£$€]\s?\d[\d,.]*[^.\n|]{0,40}\b(?:a|per|each|every)\s+(?:year|month)\b|\b(?:annual|yearly|monthly|running) (?:costs?|bills?|saving)[^.\n]{0,60}[£$€]\s?\d/i.test(text)) {
    out.push({ kind: "no-running-cost", text: "The answer has no yearly or monthly cost in money, which could turn it round. Find the prices, do the sum with this person's own numbers or a typical case, and say at which point the answer flips." });
  }
  return out;
}

// ---------- data ----------

const outputNumbers = (texts: string[]) => texts.flatMap((t) => (t.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Math.abs(Number(n.replace(/,/g, ""))))).filter(Number.isFinite);

function dataProblems(o: ReviewInput, written: string): Problem[] {
  const out: Problem[] = [], good = o.calls.filter((c) => !c.error);
  const queries = good.filter((c) => /^(?:query_data|run_query|sql|query)$/.test(bare(c.name)));
  if (!queries.length) return out;
  const text = (written || o.reply).split("\n").filter((l) => !/`\s*SELECT/i.test(l)).join("\n");
  const known = outputNumbers([...good.filter((c) => !/^(?:save_|write_|edit_|check_)/.test(bare(c.name))).map((c) => c.output), o.request]);
  const shares: string[] = [], sums: string[] = [];
  for (const m of text.matchAll(/([£$€]\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%|\s?per ?cent\b|k\b)?/g)) {
    if (!m[1] && !/%|cent/.test(m[3] ?? "")) continue;
    const places = (m[2].split(".")[1] ?? "").length, thousand = m[3] === "k", v = Number(m[2].replace(/,/g, "")) * (thousand ? 1000 : 1);
    const before = text.slice(Math.max(0, m.index - 14), m.index), rough = /\b(?:about|around|roughly|nearly|almost|over|some)\s*$/i.test(before);
    const zeros = !places && !m[3]?.includes("%") ? (m[2].replace(/,/g, "").match(/0+$/)?.[0].length ?? 0) : 0;
    const near = Math.max((0.5 * 10 ** -places + 1e-9) * (thousand ? 1000 : 1), rough && !m[3]?.includes("%") ? 0.5 * 10 ** zeros + 1e-9 : 0) * (rough ? 1.5 : 1);
    if (/%|cent/.test(m[3] ?? "")) { if (!known.some((k) => Math.abs(k - v) <= near || Math.abs(k * 100 - v) <= near)) shares.push(m[0].trim()); }
    else if (!known.some((k) => Math.abs(k - v) <= near)) sums.push(m[0].trim());
  }
  if (shares.length) out.push({ kind: "unqueried-share", text: `No query gave these percentages: ${list(shares, 8)}. Don't work a share out yourself. Ask query_data for each one, such as SELECT 100.0 * sum(…) / (SELECT sum(…) …), and correct the report.` });
  if (sums.length) out.push({ kind: "unqueried-amount", text: `No query gave these amounts: ${list(sums, 8)}. Get each from query_data and correct it. If one is a target or a what-if, say so beside it.` });
  const back = good.map((c) => c.output.match(/\b(?:refunded|refunds?|returned|cancelled)\b/i)?.[0]).find(Boolean);
  if (back && !queries.some((c) => new RegExp(`(?:sum|count|avg|total)\\s*\\([^;]*${back.slice(0, 6)}|group by[^;]*${back.slice(0, 6)}`, "i").test(inputText(c))) && !/refund|return|cancel/i.test(text)) out.push({ kind: "refunds-unread", text: `The data has a "${back}" column that the report never uses. Query how many and how much, for each group you compare: it can change which one is best. Say whether your totals include them.` });
  const praise = [...text.matchAll(/[^.\n]*\b(?:most (?:consistent|reliable|stable|volatile)|consistent(?:ly)? (?:growth|grow\w*)|steady growth|steadily|more volatil\w+|clear momentum|strong growth)\b[^.\n]*/gi)].map((m) => m[0].replace(/^[\s*#\-\d.]+/, ""));
  if (praise.length) out.push({ kind: "unproved-trend", text: `Read the month-by-month figures again before you keep this: ${quoted(praise, 3)}. If any month fell, say which and by how much instead.` });
  return out;
}

// ---------- invented facts ----------

const MONEY = /[£$€]\s?\d[\d,]*(?:\.\d+)?/g;
const amount = (s: string) => Number(s.replace(/[^\d.]/g, ""));
/** Things a business has to answer for, which light models add to sound complete. */
const PROMISES: [RegExp, string][] = [
  [/\b(?:only |just )?(?:a )?(?:few|last|limited|handful of)(?: \w+){0,2} (?:spots?|places?|seats?|spaces?|tickets?|slots?)\b(?: (?:left|remaining|available))?|\b(?:spots?|places?|seats?|spaces?|tickets?) (?:are )?(?:going|selling|filling) (?:fast|quickly|up)\b|\b(?:nearly|almost) (?:full|sold out)\b/gi, "nobody knows yet how many are left"],
  [/\b(?:designed|suitable|perfect|ideal|made) for (?:complete |total |absolute )?(?:beginners?|all (?:levels|ages|abilities)|everyone)\b|\bno (?:previous |prior )?experience (?:is )?(?:needed|necessary|required)\b/gi, "who it suits"],
  [/\bwe can (?:usually|always|often|normally)\b[^.!?\n]{4,70}|\b(?:catch[- ]up|make[- ]up) (?:class|session|lesson)e?s?\b|\b(?:full |money[- ]back )?(?:refunds?|refundable)\b(?! orders| rate| rows)|\bcancel(?:lation)? (?:any time|free|policy)\b|\bfree (?:parking|delivery|cancellation|returns)\b/gi, "a policy"],
  [/\b(?:through|on|via|from) (?:our|the|my) (?:website|app|online shop|booking page)\b/gi, "a way to book or buy"],
  [/\b(?:award[- ]winning|best[- ]selling|most popular|loved by|trusted by|join (?:hundreds|thousands|dozens)|\d+\+? (?:happy|satisfied) \w+)\b/gi, "a reputation"],
];

function inventedProblems(o: ReviewInput, given: string): Problem[] {
  const out: Problem[] = [], known = squash(given), research = o.calls.some((c) => SEARCH.test(bare(c.name)) && !/file/.test(bare(c.name))), queried = o.calls.some((c) => /query_data/.test(bare(c.name)));
  if (research || queried) return out;
  // A plan holds sums and assumptions of its own. What customers will read may not.
  const read = o.files.filter((f) => /^(?:html?|md|txt|markdown)$/.test(ext(f.path)) && !/(?:^|[\\/])(?:plan|notes|facts|brief)[^\\/]*$/i.test(f.path));
  const text = read.map(visible).join("\n");
  if (!text.trim()) return out;
  const amounts = new Set([...given.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => amount(m[0])));
  for (const m of given.matchAll(/(\d+(?:\.\d+)?)\s?k\b/gi)) amounts.add(Number(m[1]) * 1000);
  // A total or a share of what they gave is theirs too. With many numbers, anything can be made from two of them.
  const base = [...amounts].filter((n) => n > 0), derived = (v: number) => base.length <= 25 && base.some((a) => base.some((b) => [a * b, a + b, a - b, a / b, (a * b) / 100, a - (a * b) / 100].some((x) => Math.abs(x - v) < 0.006)));
  const prices = [...new Set([...text.matchAll(MONEY)].filter((m) => {
    const line = text.slice(text.lastIndexOf("\n", m.index) + 1, m.index);
    return !/\b(?:for example|e\.g\.|such as|say|if you)\b/i.test(line);
  }).map((m) => m[0].replace(/[.,]$/, "")))].filter((p) => !amounts.has(amount(p)) && !derived(amount(p)));
  const told = /\b(?:example|placeholder|made[- ]up|invented|sample|guess(?:ed)?|assumed|your (?:real|own|actual)|replace|change|check|confirm)\b[^.\n]{0,80}\bprices?\b|\bprices?\b[^.\n]{0,80}\b(?:example|placeholders?|made[- ]up|invented|sample|guess(?:es|ed)?|assumed|yours|replace|change|check|confirm)\b/i.test(o.reply);
  if (prices.length && !told) out.push({ kind: "made-up-price", text: `The person never gave these prices: ${list(prices, 8)}. Take them out (say what is sold, without a price), or leave a gap such as [price] for them to fill and tell them in your message.` });
  const promises: string[] = [];
  for (const [re, what] of PROMISES) for (const m of text.matchAll(re)) {
    const at = text.lastIndexOf("\n", m.index) + 1, line = text.slice(at, text.indexOf("\n", m.index) < 0 ? undefined : text.indexOf("\n", m.index)), before = text.slice(Math.max(0, m.index - 250), m.index);
    if (known.includes(squash(m[0])) || /\[[^\]\n]*$/.test(line.slice(0, m.index - at))) continue;
    if (what.startsWith("nobody") && (/^\s*(?:#|\*\*)/.test(line) || /\b(?:if|when|once|nearly|almost|last|slow\w*|full)\b/i.test(text.slice(0, m.index).match(/^#{1,6} .*$/gm)?.at(-1) ?? ""))) continue;
    if (what.startsWith("nobody") && /\b(?:only (?:send|post|use)|send (?:this )?(?:only )?if|if (?:there are|places|spaces|it(?:'s| is)))\b/i.test(`${before} ${line}`)) continue;
    if (what.startsWith("a way") && /\b(?:website|online|web ?site|app|link)\b/i.test(given)) continue;
    promises.push(`"${clip(m[0], 80)}" (${what})`);
  }
  if (promises.length) out.push({ kind: "made-up-promise", text: `The person never told you this, and would have to answer for it: ${list(promises, 8)}. Take each one out, or put it as a question to them in your message. A line about places left may stay only under "Send only if places are left", with the number as a gap to fill.` });
  // Phrases the notes say to keep away from.
  const banned = [...given.matchAll(/\b(?:no|not|avoid|never|don'?t (?:say|use|want|write)|without)\s+(?:any\s+|the\s+(?:word|phrase)s?\s+)?["“']([^"”'\n]{4,60})["”']/gi)].map((m) => m[1]).filter((p) => squash(text).includes(squash(p)));
  if (banned.length) out.push({ kind: "banned-phrase", text: `The person asked to keep away from ${quoted(banned)}, and the text uses it. Take it out, also where it is only mentioned.` });
  return out;
}

/** Quotations and larger numbers in a rewrite that its notes don't have. */
function sourceProblems(o: ReviewInput, given: string): Problem[] {
  if (!/\b(?:notes?|transcript|interview|draft|rewrite|turn (?:my|this|these))\b/i.test(o.request) || given.length < o.request.length + 80) return [];
  const text = o.files.filter((f) => /^(?:md|txt|markdown)$/.test(ext(f.path)) && !/notes|plan/i.test(f.path)).map((f) => f.text).join("\n");
  if (!text) return [];
  const u = unsupported(text, given), odd = u.numbers.filter((n) => /\d{2}/.test(n.text) && !/^20\d\d$/.test(n.text) && !new RegExp(`\\b${n.text.replace(/\D/g, "")}(?:st|nd|rd|th)?\\s+(?:${MONTH})\\b|(?:${MONTH})\\s+${n.text.replace(/\D/g, "")}\\b`, "i").test(text) && !/[£$€]/.test(n.text)).map((n) => n.text);
  return [
    ...(odd.length ? [{ kind: "number-not-in-notes" as const, text: `These numbers aren't in the person's notes: ${list(odd)}. Correct or remove them.` }] : []),
    ...(u.quotes.length ? [{ kind: "quote-not-in-notes" as const, text: `These quotations aren't in the person's notes word for word: ${quoted(u.quotes.map((q) => q.text), 3)}.` }] : []),
  ];
}

// ---------- what was asked for ----------

function deliveryProblems(o: ReviewInput): Problem[] {
  const out: Problem[] = [], saved = o.calls.filter((c) => !c.error && /^(?:save|write|create|edit|make|export)/.test(bare(c.name)));
  const paths = [...o.files.map((f) => f.path), ...saved.flatMap((c) => [...`${inputText(c)} ${c.output.slice(0, 2000)}`.matchAll(/[\w./\\-]+\.(?:xlsx|csv|pdf|docx|html?|md|txt|png|svg)\b/gi)].map((m) => m[0]))];
  const has = (re: RegExp) => paths.some((p) => re.test(p));
  const asks = countWords(o.reply) < 150 && /\?\s*$/m.test(o.reply) && !saved.length;
  if (asks) return out; // a question before starting is fine
  const wants: [RegExp, RegExp, string][] = [
    [/\b(?:excel|xlsx|spreadsheet|workbook)\b(?! (?:is|has|i (?:sent|have)|attached))/i, /\.(?:xlsx|csv)$/i, "an Excel file"],
    [/\b(?:a|as|in|the) (?:pdf|word document|docx)\b/i, /\.(?:pdf|docx|html?)$/i, "a document file"],
    [/\breport\b/i, /\.(?:pdf|docx|html?|md)$/i, "a report file"],
    [/\b(?:make|build|create|design|need|want)\b[^.\n]{0,40}\b(?:web ?site|web ?page|one-page site|landing page|site for)\b(?! (?:text|copy|words))/i, /\.html?$/i, "a web page"],
  ];
  const lost = wants.filter(([ask, file]) => ask.test(o.request) && !has(file)).map(([, , what]) => what);
  if (lost.length) out.push({ kind: "not-delivered", text: `The person asked for ${lost.join(" and ")}, and none was saved. Make and save it now. Settle small open points yourself and name them in your message.` });
  const all = o.files.map((f) => f.text).join("\n");
  const plan = o.files.find((f) => /plan/i.test(f.path) && /[£$€]\s?\d[^\n]{0,60}\b(?:ads?|adverts?|advertising)\b|\b(?:ads?|adverts?|advertising)\b[^\n]{0,60}[£$€]\s?\d/i.test(f.text));
  if (plan && !/^(?:#{1,6}|\*\*|[-*])[^\n]{0,60}\b(?:ads?|adverts?)\b|\b(?:primary text|headline)s?\b\**\s*:/im.test(o.files.filter((f) => f !== plan).map((f) => f.text).join("\n"))) out.push({ kind: "ads-missing", text: `${plan.path} spends money on ads, but no ad is written. Write the ads ready to paste (text, headline, picture idea), or take the money out of the plan.` });
  const gaps = [...new Set([...all.replace(/<!--[\s\S]*?-->/g, "").matchAll(/\[(?!\d|x\]|\s\])([A-Z][^\]\n]{2,50})\](?!\()/g)].map((m) => m[0]))].filter((g) => !/, (?:19|20)\d\d\]$/.test(g));
  const words = (g: string) => g.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const untold = gaps.filter((g) => !o.reply.toLowerCase().includes(g.toLowerCase()) && !words(g).some((w) => o.reply.toLowerCase().includes(w)));
  if (untold.length) out.push({ kind: "gaps-untold", text: `Gaps are left in the files and your message doesn't mention them: ${list(untold)}. Tell the person what to fill in.` });
  return out;
}

/**
 * Everything found wrong with the work, most serious first. Empty when nothing was found, which
 * doesn't mean the work is good.
 */
export function reviewWork(o: ReviewInput): Problem[] {
  const good = o.calls.filter((c) => !c.error);
  // What the person gave: their words, and files that were read but not written by the agent.
  const wrote = new Set(o.files.map((f) => f.path.replace(/\\/g, "/").split("/").at(-1)!.toLowerCase()));
  const reads = good.filter((c) => /^(?:read_|get_file|open_file|view_file|load_file)/.test(bare(c.name)) && ![...inputText(c).matchAll(/[\w.-]+\.\w{2,5}/g)].some((m) => wrote.has(m[0].toLowerCase())));
  const given = [o.request, ...reads.map((c) => c.output)].join("\n");
  const written = o.files.filter((f) => /^(?:html?|md|txt|markdown)$/.test(ext(f.path))).map(visible).join("\n\n");
  const length = lengthProblem(o), room = capacityProblem(o, written, given);
  const problems = [
    ...deliveryProblems(o), ...(length ? [length] : []), ...researchProblems(o, written), ...dataProblems(o, written),
    ...dateProblems(o, written, given), ...(room ? [room] : []), ...inventedProblems(o, given), ...sourceProblems(o, given),
  ];
  if (problems.length && /\b(?:meets?|adheres? to|satisf(?:y|ies)|fulfil?s?|follows?|matches)\b[^.\n]{0,40}\b(?:requirements?|request|brief|word count|guidelines|criteria)\b/i.test(o.reply)) problems.push({ kind: "overclaim", text: "Your message says the work meets the request. Say that only of what you have checked, and name what still falls short." });
  return problems;
}

/** The message the agent gets back. */
export const reviewMessage = (problems: Problem[]) =>
  `A check of your work before the person sees it found ${problems.length === 1 ? "one problem" : `${problems.length} problems`}. Correct the files themselves, all in as few steps as you can, then write your final message again in full, for somebody who hasn't seen this check.\n\n${problems.map((p, i) => `${i + 1}. ${p.text}`).join("\n")}\n\nIf one of these is wrong, leave that part as it is. If you can't correct something, tell the person plainly.`;
