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
  email: { subject: { best: 50 }, preheader: { best: 90 } },
  sms: { text: { max: 160 } },
  landing: { title: { best: 60 }, "meta-description": { best: 155 } },
};

/** One piece of copy with a length limit. `id` is whatever the copy document calls it, such as "Ad B". */
export interface AdText { id: string; channel: string; field: string; text: string }

/** Google counts CJK characters as two. */
const width = (s: string, channel: string) =>
  [...s].reduce((n, c) => n + (channel.startsWith("google") && /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(c) ? 2 : 1), 0);
const GSM = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z£¥§¿¡ÄÖÑÜäöñüàèéùìòÇØøÅåÆæßÉ€^{}\\[\]~|]*$/;

/** Lengths and platform rules for ad copy, which language models can't count reliably. */
export function checkAds(ads: AdText[]): { summary: string; findings: string[] } {
  const findings: string[] = [];
  const seen = new Map<string, string>();
  for (const a of ads) {
    const channel = a.channel.trim().toLowerCase(), field = a.field.trim().toLowerCase();
    const name = `${a.id}, ${field}`;
    const fields = LIMITS[channel];
    if (!fields) { findings.push(`${name}: unknown channel "${a.channel}". Use one of: ${Object.keys(LIMITS).join(", ")}.`); continue; }
    const limit = fields[field];
    if (!limit) { findings.push(`${name}: unknown field "${a.field}" for ${channel}. Use: ${Object.keys(fields).join(", ")}.`); continue; }
    const len = width(a.text, channel);
    const unicodeSms = channel === "sms" && !GSM.test(a.text);
    const max = unicodeSms ? 70 : limit.max;
    if (max && len > max) findings.push(`${name}: ${len} characters, limit ${max}. Cut ${len - max}: "${a.text.slice(0, 80)}"${unicodeSms ? " (an emoji or special character cuts an SMS to 70)" : ""}`);
    else if (limit.best && len > limit.best) findings.push(`${name}: ${len} characters, usually cut off after about ${limit.best}. Put the point before that.`);
    const key = `${channel}|${field}|${a.text.toLowerCase()}`;
    if (seen.has(key)) findings.push(`${name}: same text as ${seen.get(key)}.`);
    seen.set(key, name);
    if (channel === "google-search" && field === "headline" && a.text.includes("!")) findings.push(`${name}: Google rejects exclamation marks in headlines.`);
  }
  const google = ads.filter((a) => a.channel.trim().toLowerCase() === "google-search");
  for (const id of new Set(google.map((a) => a.id))) {
    const count = (f: string) => google.filter((a) => a.id === id && a.field.trim().toLowerCase() === f).length;
    if (count("headline") < 3 || count("description") < 2) findings.push(`${id}: a Google search ad needs at least 3 headlines and 2 descriptions; it has ${count("headline")} and ${count("description")}.`);
  }
  return { summary: `${ads.length} texts measured.`, findings };
}
