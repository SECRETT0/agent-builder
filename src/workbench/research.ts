import dns from "node:dns/promises";
import net from "node:net";
import { numbersIn, squash } from "./text";

/**
 * The research skill keeps a source ledger: one "## [n] Title" block per source with
 * URL / Publisher / Date / Type lines and the exact passages relied on as "> quotes".
 */
export interface Source { id: number; title: string; url: string; publisher: string; date: string; type: string; quotes: string[] }

export function parseLedger(md: string): Source[] {
  return md.split(/^(?=#{2,4}\s*\[\d+\])/m).flatMap((block) => {
    const head = /^#{2,4}\s*\[(\d+)\]\s*(.*)$/m.exec(block);
    if (!head) return [];
    const field = (name: string) => new RegExp(`^\\s*(?:[-*]\\s*)?(?:\\*\\*)?${name}(?:\\*\\*)?\\s*:\\s*(?:\\*\\*)?\\s*(.+)$`, "im").exec(block)?.[1].trim() ?? "";
    const quotes: string[] = [];
    let open = false;
    for (const l of block.split("\n")) {
      const q = /^\s*>\s?(.*)$/.exec(l);
      if (!q) { open = false; continue; }
      if (!q[1].trim()) { open = false; continue; }
      if (open) quotes[quotes.length - 1] += ` ${q[1].trim()}`;
      else quotes.push(q[1].trim());
      open = true;
    }
    return [{ id: Number(head[1]), title: head[2].trim(), url: field("url").replace(/^<|>$/g, ""), publisher: field("publisher"), date: field("date"), type: field("type"), quotes }];
  });
}

export function citationsIn(text: string): number[] {
  return [...text.matchAll(/\[(\d+(?:\s*[,–-]\s*\d+)*)\](?!\()/g)].flatMap(([, g]) =>
    g.split(",").flatMap((p) => {
      const [a, b] = p.split(/[–-]/).map((x) => Number(x.trim()));
      return b && b >= a && b - a < 50 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
    }),
  );
}

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Split into lines-with-sentences, dropping headings, code and the closing source list. */
function claims(report: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let skip = false;
  report.split("\n").forEach((l, i) => {
    const h = /^#{1,6}\s+(.*)$/.exec(l);
    if (h) { skip = /^(sources|references|bibliography|method|how this was researched|search log)/i.test(h[1].trim()); return; }
    if (skip || !l.trim() || /^\s*\|?[\s|:-]+\|?\s*$/.test(l)) return;
    if (/^\s*\|/.test(l)) { out.push({ line: i + 1, text: l }); return; }
    // Keep a trailing [n] with the sentence before it.
    for (const s of l.split(/(?<=[.!?]["”)]?(?:\s?\[\d[^\]]*\])*)\s+(?=[A-Z"“(*])/)) if (s.trim()) out.push({ line: i + 1, text: s.trim() });
  });
  return out;
}

export function checkReport(report: string, ledger: string): { summary: string; findings: string[] } {
  const sources = parseLedger(ledger);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const findings: string[] = [];
  if (!sources.length) return { summary: "No sources found in the ledger.", findings: ['The ledger needs one block per source, starting with a line like "## [1] Title", then "URL:", "Publisher:", "Date:", "Type:" lines and "> exact passage" quotes.'] };

  const body = claims(report);
  const cited = new Set(body.flatMap((c) => citationsIn(c.text)));
  for (const id of [...cited].sort((a, b) => a - b)) if (!byId.has(id)) findings.push(`[${id}] is cited in the report but is not in the ledger.`);
  const unused = sources.filter((s) => !cited.has(s.id));
  if (unused.length) findings.push(`In the ledger but never cited: ${unused.map((s) => `[${s.id}]`).join(", ")}. Fine if you read and rejected them; say so in the ledger.`);

  for (const s of sources.filter((x) => cited.has(x.id))) {
    const missing = [!/^https?:\/\//.test(s.url) && "URL", !s.publisher && "Publisher", !s.date && "Date (write \"undated\" if the page has none)", !s.type && "Type (primary or secondary)", !s.quotes.length && "an exact passage"].filter(Boolean);
    if (missing.length) findings.push(`[${s.id}] ${clip(s.title, 50)} is missing: ${missing.join(", ")}.`);
  }

  for (const c of body) {
    const ids = citationsIn(c.text);
    const nums = numbersIn(c.text).filter((n) => !/^\d$/.test(n.raw));
    const calculated = /\b(?:my (?:calculation|estimate|judg)|calculated|I estimate|our estimate|not found|could not find|couldn't find)\b/i.test(c.text);
    if (nums.length && !ids.length && !calculated) findings.push(`Line ${c.line}: has a figure (${nums.map((n) => n.raw).slice(0, 3).join(", ")}) but no citation: "${clip(c.text)}"`);
    if (nums.length && ids.length) {
      const evidence = ids.flatMap((i) => byId.get(i)).filter((s): s is Source => !!s).map((s) => `${s.title} ${s.date} ${s.quotes.join(" ")}`).join(" ");
      const known = new Set(numbersIn(evidence).map((n) => n.value));
      const bad = nums.filter((n) => !known.has(n.value));
      if (bad.length && !calculated) findings.push(`Line ${c.line}: ${bad.map((n) => n.raw).slice(0, 4).join(", ")} not in the quoted passages of ${ids.map((i) => `[${i}]`).join("")}. Fix the figure, quote the passage that has it, or mark it as your calculation.`);
    }
    const flat = ids.length ? squash(ids.flatMap((i) => byId.get(i)?.quotes ?? []).join(" ")) : "";
    for (const [, q] of c.text.matchAll(/["“]([^"”]{15,})["”]/g)) if (ids.length && !flat.includes(squash(q))) findings.push(`Line ${c.line}: quotation isn't in the ledger passage word for word: "${clip(q)}"`);
  }

  const hosts = new Map<string, number>();
  for (const s of sources.filter((x) => cited.has(x.id))) { try { const h = new URL(s.url).hostname.replace(/^www\./, ""); hosts.set(h, (hosts.get(h) ?? 0) + 1); } catch { /* reported above */ } }
  const usedCount = [...hosts.values()].reduce((a, b) => a + b, 0);
  const top = [...hosts].sort((a, b) => b[1] - a[1])[0];
  if (top && usedCount >= 4 && top[1] / usedCount > 0.5) findings.push(`${top[1]} of ${usedCount} cited sources are from ${top[0]}. Look for an independent one.`);
  const primary = sources.filter((s) => cited.has(s.id) && /^primary/i.test(s.type)).length;
  if (usedCount >= 3 && !primary) findings.push("No cited source is marked primary. Trace at least the key figures to whoever produced them.");

  return { summary: `${sources.length} sources in the ledger, ${cited.size} cited, ${primary} of them primary, ${hosts.size} different sites.`, findings };
}

// ---------- does the quoted passage really appear on the page? ----------

function isPrivate(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    if (v4) return isPrivate(v4[1]);
    return l === "::" || l === "::1" || /^f[cde]/.test(l) || l.startsWith("::ffff:") || l.startsWith("64:ff9b:");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
}

/** Refuse addresses on this computer or the local network, so a ledger can't be used to probe them. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("only http and https links can be checked");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("unusual port refused");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) { if (isPrivate(host)) throw new Error("private address refused"); return u; }
  if (host === "localhost" || !host.includes(".") || /\.(?:local|internal|lan|home|arpa)$/i.test(host)) throw new Error("local address refused");
  // Behind an HTTPS proxy the proxy resolves names, so there may be no local answer to check.
  const ips = await dns.lookup(host, { all: true }).catch((e) => { if (process.env.HTTPS_PROXY) return []; throw e; });
  if (ips.some((i) => isPrivate(i.address))) throw new Error("private address refused");
  return u;
}

const MAX_BYTES = 5_000_000;

async function fetchText(url: string): Promise<string> {
  let next = url;
  for (let hop = 0; hop < 5; hop++) {
    const u = await assertPublicUrl(next);
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "Mozilla/5.0 (compatible; source-check)", accept: "text/html,text/plain;q=0.9,*/*;q=0.5" } });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) { await r.body?.cancel(); next = new URL(loc, u).href; continue; }
    if (!r.ok) { await r.body?.cancel(); throw new Error(`the site answered ${r.status}`); }
    const type = r.headers.get("content-type") ?? "";
    if (!/text|html|xml|json/.test(type)) { await r.body?.cancel(); throw new Error(`can't read ${type.split(";")[0] || "this file type"} here`); }
    let size = 0; const chunks: Uint8Array[] = [];
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > MAX_BYTES) break; chunks.push(c); }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new Error("too many redirects");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", pound: "£", euro: "€" };
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?(?:a|b|i|em|strong|span|sup|sub|code|mark|u|small|abbr|cite|q|time)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : " "; })
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

const letters = (s: string) => squash(s).replace(/[^\p{L}\p{N}%$€£.]+/gu, " ").replace(/\.(?=\s|$)/g, "").trim();

/** "a … b" quotes are checked piece by piece. */
export function quoteFound(quote: string, pageText: string): boolean {
  const page = ` ${letters(pageText)} `;
  const parts = quote.split(/\s*(?:\[?…\]?|\[?\.{3}\]?)\s*/).map(letters).filter((p) => p.length > 3);
  return parts.length > 0 && parts.every((p) => page.includes(p));
}

export async function checkSources(ledger: string, load: (url: string) => Promise<string> = fetchText): Promise<string> {
  const sources = parseLedger(ledger).slice(0, 40);
  if (!sources.length) return "No sources found in the ledger.";
  const lines = await Promise.all(sources.map(async (s) => {
    const label = `[${s.id}] ${clip(s.title, 50)}`;
    if (!s.quotes.length) return `? ${label}: no passage quoted, nothing to check`;
    try {
      const html = await load(s.url);
      const text = htmlToText(html);
      const missing = s.quotes.filter((q) => !quoteFound(q, text));
      if (!missing.length) return `✓ ${label}: ${s.quotes.length === 1 ? "the passage is" : `all ${s.quotes.length} passages are`} on the page`;
      const thin = text.replace(/\s+/g, " ").length < 800 ? " The page has almost no text without JavaScript, so this may be a false alarm." : "";
      return `✗ ${label}: NOT on the page: ${missing.map((q) => `"${clip(q)}"`).join("; ")}.${thin}`;
    } catch (e) {
      return `? ${label}: couldn't check (${(e as Error).name === "TimeoutError" ? "timed out" : (e as Error).message})`;
    }
  }));
  return `${lines.join("\n")}\n\n✗ means re-open the page, then fix the passage or drop the claim. ? means unverified: say so in the report if the claim matters.`;
}
