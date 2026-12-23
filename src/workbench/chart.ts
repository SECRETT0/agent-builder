/** Small, plain SVG charts: horizontal bars from zero (grouped, if there are several columns), or labelled lines. No chart junk to get wrong. */
type Cell = string | number | null;
export interface ChartInput { kind: "bar" | "line"; title: string; subtitle?: string; source?: string; highlight?: string; /** Line charts: moments or periods to point out. */ marks?: { from: string; to?: string; label: string }[]; columns: string[]; rows: Cell[][] }

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const INK = "#1f2933", MUTED = "#52606d", GRID = "#d9dee4", QUIET = "#9aa8b5";
// Okabe-Ito colours that keep 3:1 on white and stay apart for colour-blind readers; lines are also labelled directly.
const SERIES = ["#0072b2", "#b84a00", "#007a5a", "#8f3f71"];

export const compact = (n: number): string => {
  const a = Math.abs(n);
  const t = (x: number, s: string) => `${Number(x.toPrecision(3))}${s}`;
  return a >= 1e9 ? t(n / 1e9, "bn") : a >= 1e6 ? t(n / 1e6, "M") : a >= 1e4 ? t(n / 1e3, "k") : a >= 100 || Number.isInteger(n) ? Math.round(n).toLocaleString("en-US") : String(Number(n.toPrecision(3)));
};

function ticks(lo: number, hi: number, n = 5): number[] {
  const raw = (hi - lo || 1) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

/** 2026-07-06 becomes 6 Jul, and 2026-07 becomes Jul 26. */
const day = (s: string): string => {
  const m = s.match(/^(\d{2})(\d{2})-(0[1-9]|1[0-2])(?:-(\d{2}))?$/);
  if (!m) return s;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[3]) - 1];
  return m[4] ? `${Number(m[4])} ${month}` : `${month} ${m[2]}`;
};

const wrap = (s: string, max: number): string[] => {
  const lines = [""];
  for (const w of s.split(/\s+/)) { if (lines[lines.length - 1] && lines[lines.length - 1].length + w.length + 1 > max) lines.push(w); else lines[lines.length - 1] += (lines[lines.length - 1] ? " " : "") + w; }
  return lines;
};

/** The last month of the data, when it stops before that month does. Drawn plainly, it looks like a fall. */
export function partMonth(rows: Cell[][], lastDay: string | null): string | null {
  const last = String(rows.at(-1)?.[0] ?? "");
  if (!lastDay || !/^\d{4}-\d{2}$/.test(last) || !lastDay.startsWith(last)) return null;
  const [y, m, d] = lastDay.split("-").map(Number), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return days - d >= 4 ? `Only ${d} of ${days} days` : null;
}

export function chartSvg(c: ChartInput): string {
  if (!c.rows.length) throw new Error("The query returned no rows");
  if (c.columns.length < 2) throw new Error("The query must return a label column, then one or more number columns");
  const W = 760, titleLines = wrap(c.title, 62), sub = c.subtitle ? wrap(c.subtitle, 95) : [];
  const top = 24 + titleLines.length * 26 + sub.length * 19 + 14;
  const head = [
    ...titleLines.map((l, i) => `<text x="20" y="${38 + i * 26}" font-size="20" font-weight="700" fill="${INK}">${esc(l)}</text>`),
    ...sub.map((l, i) => `<text x="20" y="${36 + titleLines.length * 26 + i * 19}" font-size="14" fill="${MUTED}">${esc(l)}</text>`),
  ];
  const body: string[] = [];
  let H: number;

  if (c.kind === "bar") {
    if (c.rows.length > 25) throw new Error("More than 25 bars. Group the small ones as \"Other\"");
    const groups = c.columns.slice(1), n = groups.length;
    if (n > 3) throw new Error("A bar chart takes up to 3 number columns");
    const vals = c.rows.map((r) => r.slice(1).map((v) => { if (typeof v !== "number" && (v !== null || n === 1)) throw new Error(`The columns after the first must be numbers`); return v as number | null; }));
    const all = vals.flat().filter((v): v is number => v !== null);
    if (!all.length) throw new Error("The columns after the first must be numbers");
    const labels = c.rows.map((r) => { const s = String(r[0] ?? "(missing)"); return s.length > 30 ? `${s.slice(0, 29)}…` : s; });
    const left = 28 + Math.max(...labels.map((l) => l.length)) * 7.4, right = W - 74;
    const lo = Math.min(0, ...all), hi = Math.max(0, ...all), span = hi - lo || 1;
    // Leave room for the value label beside a negative bar.
    const x0 = lo < 0 ? left + 60 : left;
    const x = (v: number) => x0 + ((v - lo) / span) * (right - x0);
    const bar = n > 1 ? 18 : 22, row = n > 1 ? n * (bar + 2) + 14 : 32, first = top + (n > 1 ? 26 : 0);
    if (n > 1) { let at = 20; groups.forEach((g, s) => { body.push(`<rect x="${at}" y="${top - 8}" width="12" height="12" fill="${SERIES[s]}"/>`, `<text x="${at + 18}" y="${top + 3}" font-size="14" fill="${INK}">${esc(g.slice(0, 30))}</text>`); at += 42 + Math.min(30, g.length) * 7.6; }); }
    vals.forEach((set, i) => {
      const y0 = first + i * row;
      body.push(`<text x="${left - 10}" y="${y0 + (n > 1 ? (n * (bar + 2)) / 2 + 4 : 16)}" text-anchor="end" font-size="14" fill="${INK}">${esc(labels[i])}</text>`);
      set.forEach((v, s) => {
        if (v === null) return;
        const y = y0 + s * (bar + 2), a = Math.min(x(0), x(v)), w = Math.max(1, Math.abs(x(v) - x(0)));
        const on = n > 1 || !c.highlight || String(c.rows[i][0]) === c.highlight;
        body.push(`<rect x="${a.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${bar}" fill="${on ? SERIES[s] : QUIET}"/>`,
          `<text x="${(v < 0 ? a - 6 : a + w + 6).toFixed(1)}" y="${y + (n > 1 ? 14 : 16)}" ${v < 0 ? 'text-anchor="end" ' : ""}font-size="${n > 1 ? 13 : 14}" font-weight="600" fill="${INK}">${esc(compact(v))}</text>`);
      });
    });
    H = first + vals.length * row + 12;
    if (lo < 0) body.push(`<line x1="${x(0)}" x2="${x(0)}" y1="${first - 4}" y2="${H - 12}" stroke="${INK}"/>`);
  } else {
    const series = c.columns.slice(1);
    if (series.length > 4) throw new Error("More than 4 lines can't be told apart. Pick the ones that matter");
    if (c.rows.length < 2) throw new Error("A line needs at least 2 points");
    const all = c.rows.flatMap((r) => r.slice(1)).filter((v): v is number => typeof v === "number");
    if (!all.length) throw new Error("The columns after the first must be numbers");
    const ts = ticks(Math.min(0, ...all), Math.max(...all)), lo = ts[0], hi = ts[ts.length - 1];
    const marks = (c.marks ?? []).slice(0, 4);
    const left = 70, right = W - (series.length > 1 ? 30 + Math.max(...series.map((s) => Math.min(s.length, 32))) * 7.2 : 64), plot = top + marks.length * 18, bottom = plot + 280;
    const x = (i: number) => left + (i / (c.rows.length - 1)) * (right - left), y = (v: number) => bottom - ((v - lo) / (hi - lo || 1)) * (bottom - plot);
    marks.forEach((m, k) => {
      const label = (r: Cell[]) => String(r[0] ?? ""), dated = c.rows.every((r) => /^\d{4}-\d{2}/.test(label(r)));
      const find = (want: string, end: boolean) => { const exact = c.rows.findIndex((r) => label(r) === want); if (exact >= 0 || !dated) return exact; const later = c.rows.findIndex((r) => label(r) > want); return later < 0 ? c.rows.length - 1 : end ? Math.max(0, later - 1) : later; };
      const a = find(m.from, false), b = m.to ? find(m.to, true) : a;
      if (a < 0 || b < 0) throw new Error(`The mark "${m.label}" must start and end at labels in the first column, such as "${label(c.rows[0])}"`);
      const xa = x(a), xb = x(Math.max(a, b)), ty = top + k * 18 + 2, anchor = xa > (left + right) / 2 ? "end" : "start";
      if (xb > xa) body.push(`<rect x="${xa.toFixed(1)}" y="${ty + 6}" width="${(xb - xa).toFixed(1)}" height="${bottom - ty - 6}" fill="#e9edf1"/>`);
      else body.push(`<line x1="${xa.toFixed(1)}" x2="${xa.toFixed(1)}" y1="${ty + 6}" y2="${bottom}" stroke="${MUTED}" stroke-dasharray="4 3"/>`);
      body.push(`<text x="${(anchor === "end" ? xb : xa).toFixed(1)}" y="${ty}" text-anchor="${anchor}" font-size="13" fill="${INK}">${esc(m.label.slice(0, 60))}</text>`);
    });
    for (const t of ts) body.push(`<line x1="${left}" x2="${right}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="${t === 0 ? MUTED : GRID}"/>`, `<text x="${left - 8}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="${MUTED}">${esc(compact(t))}</text>`);
    const every = Math.ceil(c.rows.length / 8);
    c.rows.forEach((r, i) => { if (i % every === 0) body.push(`<text x="${x(i).toFixed(1)}" y="${bottom + 20}" text-anchor="middle" font-size="12" fill="${MUTED}">${esc(day(String(r[0] ?? "")).slice(0, 12))}</text>`); });
    const ends: { y: number; s: number; v: number }[] = [];
    series.forEach((_, s) => {
      let d = "", pen = false;
      c.rows.forEach((r, i) => { const v = r[s + 1]; if (typeof v !== "number") { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; });
      body.push(`<path d="${d.trim()}" fill="none" stroke="${SERIES[s]}" stroke-width="2.5" stroke-linejoin="round"/>`);
      const last = c.rows.findLastIndex((r) => typeof r[s + 1] === "number");
      if (last >= 0) { const v = c.rows[last][s + 1] as number; body.push(`<circle cx="${x(last).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" fill="${SERIES[s]}"/>`); ends.push({ y: y(v), s, v }); }
    });
    ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i && e.y - ends[i - 1].y < 17) e.y = ends[i - 1].y + 17; });
    for (const e of ends) body.push(`<text x="${right + 10}" y="${(e.y + 5).toFixed(1)}" font-size="13" font-weight="600" fill="${SERIES[e.s]}">${esc(series.length > 1 ? series[e.s].slice(0, 32) : compact(e.v))}</text>`);
    H = bottom + 34;
  }
  if (c.source) { body.push(`<text x="20" y="${H + 14}" font-size="12" fill="${MUTED}">${esc(c.source.slice(0, 110))}</text>`); H += 24; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.ceil(H)}" width="${W}" height="${Math.ceil(H)}" role="img" aria-label="${esc(c.title)}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif">
<rect width="100%" height="100%" fill="#ffffff"/>
${[...head, ...body].join("\n")}
</svg>
`;
}
