import { checkText, unsupported } from "./text";

/**
 * Length limits per channel and field, checked December 2026 against Google's and secondary
 * sources (see docs/main-skills.md). `max` is refused by the platform, `best` is where text is
 * usually cut off on screen. Platforms change these: re-check before a big spend.
 */
export const LIMITS: Record<string, Record<string, { max?: number; best?: number }>> = {
  "google-search": { headline: { max: 30 }, description: { max: 90 }, path: { max: 15 } },
  "google-pmax": { headline: { max: 30 }, "long-headline": { max: 90 }, description: { max: 90 } },
  meta: { primary: { max: 2200, best: 125 }, headline: { max: 255, best: 40 }, description: { max: 255, best: 30 } },
  linkedin: { intro: { max: 600, best: 150 }, headline: { max: 200, best: 70 }, description: { max: 300, best: 100 } },
  tiktok: { text: { max: 100, best: 80 } },
  x: { text: { max: 280 } },
  email: { subject: { best: 50 }, preheader: { best: 90 }, body: {} },
  sms: { text: { max: 160 } },
  landing: { title: { best: 60 }, "meta-description": { best: 155 }, headline: {}, body: {} },
  other: {},
};

export interface Asset { id: string; channel: string; field: string; text: string; url: string; audience: string; message: string }

/** Google counts CJK characters as two. */
const width = (s: string, channel: string) =>
  [...s].reduce((n, c) => n + (channel.startsWith("google") && /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(c) ? 2 : 1), 0);
const GSM = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z£¥§¿¡ÄÖÑÜäöñüàèéùìòÇØøÅåÆæßÉ€^{}\\[\]~|]*$/;

export function toAssets(rows: Record<string, unknown>[]): Asset[] {
  return rows.map((r) => {
    const get = (k: string) => String(Object.entries(r).find(([n]) => n.trim().toLowerCase() === k)?.[1] ?? "").trim();
    return { id: get("id"), channel: get("channel").toLowerCase(), field: get("field").toLowerCase(), text: get("text"), url: get("url"), audience: get("audience"), message: get("message") };
  });
}

export function checkCampaign(assets: Asset[], brief?: string): { summary: string; findings: string[] } {
  const findings: string[] = [];
  const seenText = new Map<string, string>();
  const seenId = new Set<string>();
  if (!assets.length) return { summary: "No assets.", findings: ["The file needs a header row: id,channel,field,text,url,audience,message"] };

  for (const a of assets) {
    const name = a.id || `${a.channel} ${a.field}`;
    if (!a.id) findings.push(`A ${a.channel} ${a.field} row has no id.`);
    else if (seenId.has(a.id)) findings.push(`${a.id}: id used twice.`);
    seenId.add(a.id);
    const fields = LIMITS[a.channel];
    if (!fields) { findings.push(`${name}: unknown channel "${a.channel}". Use one of: ${Object.keys(LIMITS).join(", ")}.`); continue; }
    const limit = fields[a.field];
    if (!limit && a.channel !== "other") findings.push(`${name}: unknown field "${a.field}" for ${a.channel}. Use: ${Object.keys(fields).join(", ")}.`);
    if (!a.text) { findings.push(`${name}: empty text.`); continue; }
    const len = width(a.text, a.channel);
    const max = a.channel === "sms" && !GSM.test(a.text) ? 70 : limit?.max;
    if (max && len > max) findings.push(`${name}: ${len} characters, limit ${max}. Cut ${len - max}: "${a.text.slice(0, 80)}"${max === 70 ? " (an emoji or special character cuts an SMS to 70)" : ""}`);
    else if (limit?.best && len > limit.best) findings.push(`${name}: ${len} characters, usually cut off after about ${limit.best}. Put the point before that.`);
    const key = `${a.channel}|${a.field}|${a.text.toLowerCase()}`;
    if (seenText.has(key)) findings.push(`${name}: same text as ${seenText.get(key)}.`);
    seenText.set(key, name);
    for (const f of checkText(a.text).findings) if (/^(Stock phrases|Unfinished)/.test(f)) findings.push(`${name}: ${f}`);
    if (a.channel === "google-search" && a.field === "headline" && a.text.includes("!")) findings.push(`${name}: Google rejects exclamation marks in headlines.`);
    if (brief !== undefined) {
      const u = unsupported(a.text, brief);
      if (u.numbers.length || u.quotes.length) findings.push(`${name}: not in the brief: ${[...u.numbers, ...u.quotes].map((x) => x.text).join(", ")}. Remove it or get proof.`);
    }
    if (a.url) findings.push(...checkUtm(name, a.url));
  }

  const g = assets.filter((a) => a.channel === "google-search");
  if (g.length) {
    const h = g.filter((a) => a.field === "headline").length, d = g.filter((a) => a.field === "description").length;
    if (h < 3 || d < 2) findings.push(`Google search ads need at least 3 headlines and 2 descriptions per ad; there are ${h} and ${d}.`);
  }
  // One campaign should mean one spelling of each tag, or reports split it in two.
  for (const tag of ["utm_campaign", "utm_source", "utm_medium"]) {
    const vals = new Set(assets.flatMap((a) => { try { return a.url ? [new URL(a.url).searchParams.get(tag) ?? ""] : []; } catch { return []; } }).filter(Boolean));
    const loose = new Map<string, string>();
    for (const v of vals) {
      const k = v.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (loose.has(k)) findings.push(`${tag} is spelled two ways: "${loose.get(k)}" and "${v}".`);
      loose.set(k, v);
    }
  }
  const channels = [...new Set(assets.map((a) => a.channel))];
  return { summary: `${assets.length} assets across ${channels.length} channel${channels.length === 1 ? "" : "s"} (${channels.join(", ")}).`, findings };
}

function checkUtm(name: string, raw: string): string[] {
  let u: URL;
  try { u = new URL(raw); } catch { return /^\[.*\]/.test(raw) ? [] : [`${name}: "${raw}" is not a full URL.`]; }
  const missing = ["utm_source", "utm_medium", "utm_campaign"].filter((t) => !u.searchParams.get(t));
  const out: string[] = [];
  if (missing.length) out.push(`${name}: link has no ${missing.join(", ")}.`);
  for (const [k, v] of u.searchParams) if (k.startsWith("utm_") && /[A-Z\s]/.test(v)) out.push(`${name}: ${k}="${v}" should be lowercase with no spaces.`);
  return out;
}

/** The same copy as a document a person can read, approve and paste from. */
export function copyDocument(assets: Asset[], title: string): string {
  const out = [`# ${title}`, "", `${assets.length} pieces. Characters are counted for you; "/ 30" is the platform's limit.`];
  for (const channel of [...new Set(assets.map((a) => a.channel))]) {
    out.push("", `## ${channel}`);
    const rows = assets.filter((a) => a.channel === channel);
    for (const message of [...new Set(rows.map((a) => a.message))]) {
      const group = rows.filter((a) => a.message === message);
      if (message) out.push("", `### Angle: ${message}${group[0].audience ? ` (for: ${group[0].audience})` : ""}`);
      for (const a of group) {
        const limit = LIMITS[a.channel]?.[a.field]?.max;
        out.push("", `**${a.id} · ${a.field}** (${width(a.text, a.channel)}${limit ? ` / ${limit}` : ""})`, "", ...a.text.split(/\r?\n/).map((l) => `> ${l}`));
      }
      const links = [...new Set(group.map((a) => a.url).filter(Boolean))];
      if (links.length) out.push("", ...links.map((l) => `Link: ${l}`));
    }
  }
  return `${out.join("\n")}\n`;
}
