/**
 * Mechanical checks on a draft. They find what a careful reader would circle; they don't
 * decide whether the writing is good. English only for the readability parts.
 */
export interface Finding { line: number; text: string }

const FILLER: [RegExp, string][] = [
  [/\bin today's (?:fast-paced |digital |modern |ever-changing )*(?:world|age|landscape|era)\b/gi, "stock opening"],
  [/\b(?:it(?:'|’)s|it is) (?:important|worth|crucial) (?:to note|noting|to remember)\b/gi, "says a point is coming instead of making it"],
  [/\b(?:in conclusion|to sum up|in summary|at the end of the day|when it comes to|needless to say)\b/gi, "filler"],
  [/\b(?:in order to)\b/gi, "use \"to\""],
  [/\b(?:due to the fact that)\b/gi, "use \"because\""],
  [/\b(?:delve|delving|tapestry|testament to|ever-evolving|game-?changer|game-changing|unlock(?:ing)? (?:the|your)|unleash|elevate your|seamless(?:ly)?|robust|cutting-edge|state-of-the-art|revolutioni[sz]e|supercharge|empower(?:ing|s)?|leverag(?:e|es|ing)|utili[sz]e|best-in-class|world-class|next-level|take .{1,20} to the next level)\b/gi, "worn-out wording; say what it actually does"],
  [/\b(?:not (?:just|only|merely)|isn(?:'|’)t (?:just|only)|more than just)\b[^.!?\n]{1,80}?(?:\bbut\b|[—–;,] ?(?:it|they|this|we)(?:'|’)?(?:s|re)?\b)/gi, "\"not just X, but Y\" pattern; state Y"],
  [/\b(?:very|really|quite|basically|actually|simply|truly) (?=\w)/gi, "usually cuttable"],
  [/\bwhether you(?:'|’)re an? [^.\n]{3,60} or an? /gi, "\"whether you're X or Y\" pattern; pick the reader"],
  [/\bplay(?:s|ing)? an? (?:key|vital|crucial|pivotal|important) role\b/gi, "say what it does"],
];

const ABBREV = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|No|Inc|Ltd|approx|Fig)\.$/;

/** Blank out what isn't prose (code, URLs, tables, front matter), keeping line numbers. */
export function proseLines(source: string): string[] {
  let fence = false;
  const lines = source.replace(/^---\n[\s\S]*?\n---(?=\n|$)/, (m) => m.replace(/[^\n]/g, "")).split("\n");
  return lines.map((l) => {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return ""; }
    if (fence || /^\s*\|.*\|\s*$/.test(l) || /^\s*<!--.*-->\s*$/.test(l)) return "";
    return l
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/`[^`]*`/g, "code")
      .replace(/(\*\*|__)/g, "");
  });
}

export interface Sentence { line: number; text: string; words: number }

export function sentences(source: string): Sentence[] {
  const out: Sentence[] = [];
  let buf = "", start = 0;
  const flush = () => {
    const parts = buf.split(/(?<=[.!?]["'”’)]?)\s+(?=["'“‘(]?[A-Z0-9])/);
    let acc = "";
    for (const p of parts) {
      acc = acc ? `${acc} ${p}` : p;
      if (ABBREV.test(acc)) continue;
      push(acc); acc = "";
    }
    if (acc) push(acc);
    buf = "";
  };
  const push = (t: string) => {
    const text = t.trim();
    const words = countWords(text);
    if (words) out.push({ line: start, text, words });
  };
  proseLines(source).forEach((raw, i) => {
    const heading = /^\s*#{1,6}\s/.test(raw);
    const item = /^\s*(?:[-*+]|\d+[.)])\s+/.test(raw);
    if (!raw.trim() || heading || item) flush();
    if (!raw.trim() || heading) return;
    if (!buf) start = i + 1;
    buf += (buf ? " " : "") + raw.replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/, "").trim();
  });
  flush();
  return out;
}

export const countWords = (s: string) => (s.match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu) ?? []).length;

function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length <= 3) return w ? 1 : 0;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Numbers as written, normalised so "1,200", "$1,200" and "1200" match. List markers and [1] citations are ignored. */
export function numbersIn(text: string): { raw: string; value: string }[] {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, (m) => " ".repeat(m.length))
    .replace(/^\s*\d+[.)]\s/gm, " ");
  return [...cleaned.matchAll(/(?<![\w.])(?:[$€£¥]\s?)?\d+(?:,\d{3})*(?:\.\d+)?\s?%?/g)].map((m) => ({
    raw: m[0].trim(),
    value: normaliseNumber(m[0]),
  }));
}

export function normaliseNumber(raw: string): string {
  const n = Number(raw.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? String(n) : raw.trim();
}

/** Numbers and quotations in `draft` that appear nowhere in `source`: the usual shape of an invented fact. */
export function unsupported(draft: string, source: string): { numbers: Finding[]; quotes: Finding[] } {
  const known = new Set(numbersIn(source).map((n) => n.value));
  // "£95k" in the notes is £95,000 in the piece.
  for (const m of source.matchAll(/(\d+(?:\.\d+)?)\s?k\b/gi)) known.add(String(Math.round(Number(m[1]) * 1000)));
  // "4 in 10" style small counts are too noisy to report below 10 unless they carry a unit.
  const numbers: Finding[] = [];
  const quotes: Finding[] = [];
  const flat = squash(source);
  proseWithTables(draft).forEach((l, i) => {
    for (const n of numbersIn(l)) {
      const bare = /^\d$/.test(n.raw);
      if (!bare && !known.has(n.value)) numbers.push({ line: i + 1, text: n.raw });
    }
    for (const q of quotations(l, 12)) {
      if (!flat.includes(squash(q))) quotes.push({ line: i + 1, text: q });
    }
  });
  return { numbers, quotes };
}

/** Quoted passages of at least `min` characters. Pairs marks in order, so the text between two quotes isn't taken for one. */
export const quotations = (line: string, min: number) =>
  [...line.matchAll(/"([^"]*)"|“([^”]*)”/g)].map((m) => m[1] ?? m[2]).filter((q) => q.trim().length >= min);

const proseWithTables = (s: string) => {
  let fence = false;
  return s.split("\n").map((l) => {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return ""; }
    return fence ? "" : l;
  });
};

/** Lowercase, straight quotes, single spaces, no edge punctuation: for "is this quote in that text". */
export const squash = (s: string) =>
  s.toLowerCase().replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[\s\u00a0]+/g, " ").replace(/^[\s."',;:]+|[\s."',;:]+$/g, "");

export interface TextReport {
  words: number; sentences: number; averageSentence: number; readingEase: number;
  findings: string[];
}

const some = <T,>(items: T[], show: (t: T) => string, max = 8) =>
  items.slice(0, max).map(show).join("; ") + (items.length > max ? `; and ${items.length - max} more` : "");
const clip = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Thursday 26 February 2027" is a Friday. Only dates with a year can be checked. */
export function wrongWeekdays(text: string): string[] {
  const out = new Set<string>(), day = "(Sun|Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?)(?:day)?,?\\s+(?:the\\s+)?", month = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\\.?";
  const test = (whole: string, d: string, date: number, m: string, year: number) => {
    const at = new Date(Date.UTC(year, MONTHS.indexOf(m.slice(0, 3).toLowerCase()), date));
    if (at.getUTCDate() === date && !WEEKDAYS[at.getUTCDay()].toLowerCase().startsWith(d.slice(0, 3).toLowerCase())) out.add(`"${whole.trim()}" is a ${WEEKDAYS[at.getUTCDay()]}`);
  };
  for (const m of text.matchAll(new RegExp(`\\b${day}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month},?\\s+(20\\d\\d)\\b`, "gi"))) test(m[0], m[1], Number(m[2]), m[3], Number(m[4]));
  for (const m of text.matchAll(new RegExp(`\\b${day}${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, "gi"))) test(m[0], m[1], Number(m[3]), m[2], Number(m[4]));
  return [...out];
}

export const MONTH = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
export const DAY = "Mon|Tues?|Wed(?:nes)?|Thu(?:rs?)?|Fri|Sat(?:ur)?|Sun";
export const monthIndex = (m: string) => ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m.slice(0, 3).toLowerCase());
/** A date without a year means the nearest one: up to three months back, otherwise the next to come. */
export function yearOf(day: number, month: number, today: Date): number {
  const y = today.getUTCFullYear();
  for (const year of [y - 1, y, y + 1]) if (Date.UTC(year, month, day) >= today.getTime() - 92 * 864e5) return year;
  return y + 1;
}
export const spell = (d: Date) => `${d.getUTCDate()} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Weekday and date pairs that don't exist, with or without a year. */
export function weekdayFaults(text: string, today: string): string[] {
  const now = new Date(`${today}T00:00:00Z`), out = new Set<string>();
  for (const w of wrongWeekdays(text)) out.add(w);
  const test = (whole: string, d: string, date: number, m: string) => {
    const month = monthIndex(m), at = new Date(Date.UTC(yearOf(date, month, now), month, date));
    if (at.getUTCDate() !== date) { out.add(`"${whole.trim()}" doesn't exist`); return; }
    if (!WEEKDAYS[at.getUTCDay()].toLowerCase().startsWith(d.slice(0, 3).toLowerCase())) out.add(`"${whole.trim()}": ${spell(at)} is a ${WEEKDAYS[at.getUTCDay()]}`);
  };
  for (const m of text.matchAll(new RegExp(`\\b(${DAY})(?:day)?,?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\b(?!\\.?,?\\s+20\\d\\d)`, "gi"))) test(m[0], m[1], Number(m[2]), m[3]);
  for (const m of text.matchAll(new RegExp(`\\b(${DAY})(?:day)?,?\\s+(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s+20\\d\\d)`, "gi"))) test(m[0], m[1], Number(m[3]), m[2]);
  return [...out];
}

const DAY_OR_MONTH = /^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?$|^(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*$/i;
/** Figures and names that stand in the notes and nowhere in the draft: forgotten, or left out on purpose. */
export function notUsed(draft: string, notes: string): string[] {
  if (countWords(notes) > 1500) return [];
  const plainNumber = (n: string) => n.replace(/,/g, "").replace(/\.0+$/, "");
  const numbers = new Set((draft.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(plainNumber)), low = draft.toLowerCase();
  const small = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const out: string[] = [];
  for (const line of notes.split("\n")) {
    // Samples of earlier writing stand in quotes. They show a voice and aren't facts to use.
    const l = line.replace(/["“][^"“”]{25,}["”]/g, " ");
    const gone: string[] = [];
    for (const m of l.matchAll(/[£$€]?\d[\d,]*(?:\.\d+)?(?:k\b|%)?/g)) {
      const shown = m[0].replace(/[.,]$/, ""), n = plainNumber(m[0].replace(/[^\d.,]/g, "").replace(/[.,]$/, ""));
      if (numbers.has(n) || (Number(n) <= 12 && low.includes(small[Number(n)] ?? "\u0000")) || (/k$/.test(m[0]) && numbers.has(String(Number(n) * 1000)))) continue;
      gone.push(shown);
    }
    for (const m of l.matchAll(/(?<=[a-z,;:(]\s?|\bI\s)\b([A-Z][a-z’']{2,})\b/g)) if (!DAY_OR_MONTH.test(m[1]) && !low.includes(m[1].toLowerCase().replace(/[’']s$/, ""))) gone.push(m[1]);
    if (gone.length) out.push(`${[...new Set(gone)].join(", ")} ("${clip(l.replace(/^[\s*-]+/, "").trim(), 70)}")`);
  }
  return out;
}

export function checkText(source: string, opts: { maxWords?: number; minWords?: number; evidence?: string; /** ISO date, for dates without a year. */ today?: string } = {}): TextReport {
  const lines = proseLines(source);
  const sents = sentences(source);
  const words = countWords(lines.join("\n"));
  const inSentences = sents.reduce((n, s) => n + s.words, 0);
  const avg = sents.length ? inSentences / sents.length : 0;
  const allWords = sents.flatMap((s) => s.text.match(/[A-Za-z'’]+/g) ?? []);
  const syl = allWords.reduce((n, w) => n + syllables(w), 0);
  const ease = allWords.length ? 206.835 - 1.015 * avg - 84.6 * (syl / allWords.length) : 0;
  const findings: string[] = [];

  if (opts.maxWords && words > opts.maxWords) findings.push(`Too long: ${words} words, limit ${opts.maxWords}. Cut ${words - opts.maxWords}.`);
  if (opts.minWords && words < opts.minWords) findings.push(`Too short: ${words} words, minimum ${opts.minWords}.`);

  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const days = weekdayFaults(lines.join("\n"), today), noted = opts.evidence ? weekdayFaults(opts.evidence, today) : [];
  if (days.length) findings.push(`Dates that can't be right: ${some(days, String, 5)}. Find out which is meant, and tell the user`);
  else if (noted.length) findings.push(`The user's notes have a date that can't be right: ${some(noted, String, 5)}. Use the one that fits the rest, and tell the user`);

  const long = sents.filter((s) => s.words > 30);
  if (long.length) findings.push(`Sentences over 30 words (${long.length}): ${some(long, (s) => `line ${s.line} (${s.words}) "${clip(s.text)}"`, 5)}`);

  if (sents.length >= 8) {
    const variance = sents.reduce((n, s) => n + (s.words - avg) ** 2, 0) / sents.length;
    if (Math.sqrt(variance) < 4) findings.push(`Every sentence is about the same length (average ${avg.toFixed(0)} words). Vary the rhythm.`);
  }

  const filler: string[] = [];
  lines.forEach((l, i) => {
    for (const [re, why] of FILLER) for (const m of l.matchAll(re)) filler.push(`line ${i + 1} "${clip(m[0].trim(), 50)}" (${why})`);
  });
  if (filler.length) findings.push(`Stock phrases (${filler.length}): ${some(filler, String, 12)}`);

  const dashes = (lines.join("\n").match(/—| – /g) ?? []).length;
  if (dashes >= 3 && dashes / Math.max(words, 1) > 1 / 150) findings.push(`${dashes} dashes used as punctuation in ${words} words. Use full stops or commas for most.`);

  const runs: string[] = [];
  for (let i = 2; i < sents.length; i++) {
    const first = (s: Sentence) => s.text.match(/[A-Za-z'’]+/)?.[0].toLowerCase();
    if (first(sents[i]) && first(sents[i]) === first(sents[i - 1]) && first(sents[i]) === first(sents[i - 2])) runs.push(`line ${sents[i - 2].line} ("${first(sents[i])}…")`);
  }
  if (runs.length) findings.push(`Three sentences in a row start with the same word: ${some(runs, String, 5)}`);

  const seen = new Map<string, number>();
  for (const s of sents) {
    const w = s.text.toLowerCase().match(/[a-z'’]+/g) ?? [];
    for (let i = 0; i + 5 <= w.length; i++) { const k = w.slice(i, i + 5).join(" "); seen.set(k, (seen.get(k) ?? 0) + 1); }
  }
  const repeats = [...seen].filter(([, n]) => n >= 3);
  if (repeats.length) findings.push(`Repeated wording: ${some(repeats, ([k, n]) => `"${k}" ×${n}`, 4)}`);

  const levels = source.split("\n").map((l, i) => ({ n: /^(#{1,6})\s/.exec(l)?.[1].length ?? 0, line: i + 1 })).filter((h) => h.n);
  const skipped = levels.filter((h, i) => i > 0 && h.n > levels[i - 1].n + 1);
  if (skipped.length) findings.push(`Heading levels skipped at line ${skipped.map((h) => h.line).join(", ")}`);

  const left = source.split("\n").flatMap((l, i) => [...l.matchAll(/lorem ipsum|\b(?:tell|ask|remind) the user\b|\bTODO\b|\bTBD\b|\bXX+\b|\[(?!\d|x\]| \])[^\]\n]{3,80}\](?!\()/gi)].map((m) => `line ${i + 1} "${clip(m[0], 50)}"`));
  if (left.length) findings.push(`Unfinished or placeholder text (tell the user about any you leave in): ${some(left, String, 8)}`);

  if (opts.evidence !== undefined) {
    const u = unsupported(source, opts.evidence);
    if (u.numbers.length) findings.push(`Numbers that are not in the source material (invented, miscopied, or calculated: check each): ${some(u.numbers, (f) => `line ${f.line} ${f.text}`, 15)}`);
    const gone = notUsed(source, opts.evidence);
    if (gone.length) findings.push(`In the notes but not in the draft. Forgotten, or left out for a reason? ${some(gone, String, 12)}`);
    if (u.quotes.length) findings.push(`Quotations that are not in the source material word for word: ${some(u.quotes, (f) => `line ${f.line} "${clip(f.text)}"`, 6)}`);
  }
  return { words, sentences: sents.length, averageSentence: avg, readingEase: ease, findings };
}

export function formatTextReport(r: TextReport): string {
  const ease = r.readingEase >= 60 ? "plain" : r.readingEase >= 40 ? "fairly demanding" : "hard going";
  return [
    `${r.words} words, ${r.sentences} sentences, average ${r.averageSentence.toFixed(1)} words per sentence. Reading ease ${r.readingEase.toFixed(0)}/100 (${ease}; estimate, English only). Read aloud, about ${(r.words / 130).toFixed(1)} minutes.`,
    r.findings.length ? `\nTo look at:\n${r.findings.map((f) => `- ${f}`).join("\n")}` : "\nNothing flagged. This doesn't mean the draft is good, only that it has none of the common mechanical faults.",
  ].join("\n");
}
