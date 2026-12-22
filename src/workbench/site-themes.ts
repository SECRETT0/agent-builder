/**
 * Ready looks for the site kit, one word each. A light model often sets no colours or fonts at
 * all; then the look is picked from the words on the page, so it never falls back to defaults.
 * `edge` is a strip along the bottom of the hero that belongs to the trade.
 */
export interface Theme { words: RegExp; head: string; text: string; vars: string; /** Shown until the web font arrives. */ like?: string }

const EDGE = {
  stripes: "--edge: repeating-linear-gradient(-45deg, var(--accent) 0 1rem, var(--deep) 1rem 2rem); --edge-h: 0.9rem;",
  scallops: "--edge: radial-gradient(circle at 50% 0, var(--accent) 69%, #0000 71%) 50% 0 / 3rem 1.5rem repeat-x; --edge-h: 1.5rem;",
  checks: "--edge: conic-gradient(var(--deep) 25%, var(--paper) 0 50%, var(--deep) 0 75%, var(--paper) 0) 50% 0 / 2rem 2rem; --edge-h: 2rem;",
  keys: "--edge: linear-gradient(90deg, #0000 1.6rem, #15110f 0 2.8rem, #0000 0 3.8rem, #15110f 0 5rem, #0000 0 8.2rem, #15110f 0 9.4rem, #0000 0 10.4rem, #15110f 0 11.6rem, #0000 0 12.6rem, #15110f 0 13.8rem, #0000 0) 0 0 / 15.4rem 60% repeat-x, repeating-linear-gradient(90deg, #fffdf8 0 calc(2.2rem - 2px), #15110f 0 2.2rem); --edge-h: clamp(3.5rem, 7vw, 5.5rem);",
  hills: "--edge: radial-gradient(ellipse at 50% 100%, var(--accent) 69%, #0000 71%) 50% 100% / 9rem 2.4rem repeat-x; --edge-h: 1.7rem;",
  awning: "--edge: repeating-linear-gradient(90deg, var(--accent) 0 2.5rem, var(--paper) 2.5rem 5rem); --edge-h: 1.4rem;",
  bulbs: "--edge: radial-gradient(circle, var(--accent) 32%, #0000 36%) 50% 50% / 1.75rem 1.75rem repeat-x; --edge-h: 1.75rem;",
  pines: "--edge: conic-gradient(from 157deg at 50% 0, var(--accent) 46deg, #0000 0) 50% 100% / 1.5rem 1.6rem repeat-x; --edge-h: 1.6rem;",
  waves: "--edge: radial-gradient(circle at 50% 100%, #0000 0.9rem, var(--accent) 0.95rem 1.5rem, #0000 1.55rem) 0 0 / 3rem 1.6rem repeat-x; --edge-h: 1.6rem;",
  ruler: "--edge: repeating-linear-gradient(90deg, currentColor 0 2px, #0000 0 5rem) 0 100% / 100% 1.4rem no-repeat, repeating-linear-gradient(90deg, currentColor 0 1px, #0000 0 1rem) 0 100% / 100% 0.7rem no-repeat; --edge-h: 1.4rem;",
};

/** Faint wood grain for the coloured sections. */
const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='160' fill='none' stroke='%23fff' stroke-opacity='.055' stroke-width='2'%3E${[10, 34, 58, 82, 106, 130, 152].map((y, i) => `%3Cpath d='M0 ${y}C150 ${y - 14 + i * 3} 210 ${y + 16 - i * 2} 300 ${y}S450 ${y - 16 + i * 2} 600 ${y}'/%3E`).join("")}%3C/svg%3E")`;

const look = (paper: string, tint: string, deep: string, main: string, onMain: string, accent: string, onAccent: string, rest: string) =>
  `--paper: ${paper}; --tint: ${tint}; --deep: ${deep}; --on-deep: ${paper}; --main: ${main}; --on-main: ${onMain}; --accent: ${accent}; --on-accent: ${onAccent}; ${rest}`;

export const THEMES: Record<string, Theme> = {
  lodge: { words: /\b(cabins?|lodges?|retreats?|glamping|cottages?|hotels?|b&b|guesthouse|campsite|camping|woodland|treehouse|stays?|hikes?|hiking|outdoors?)\b/gi, head: "Rokkitt", text: "Karla", like: 'Rockwell, "Courier New"',
    vars: look("#f3f5ef", "#dde5d5", "#14231f", "#1f4a3b", "#f3f5ef", "#f0a23a", "#14231f", `--weight: 800; --caps: none; --tracking: -0.02em; --radius: 3px; --grain: ${GRAIN}; ${EDGE.pines}`) },
  workshop: { words: /\b(repairs?|garage|mechanics?|bikes?|cycles?|plumb\w*|electrician|builders?|roof\w*|joiner\w*|carpent\w*|mot|tyres?|locksmith|tools?|removals)\b/gi, head: "Barlow Condensed", text: "Barlow", like: '"Arial Narrow", Arial',
    vars: look("#f7f6f1", "#e6e4da", "#1b2226", "#f2b705", "#1b2226", "#a8320c", "#ffffff", `--weight: 700; --caps: uppercase; --radius: 2px; ${EDGE.stripes}`) },
  bakery: { words: /\b(baker\w*|bread|sourdough|loa(?:f|ves)|pastr\w*|cakes?|buns?|patisserie|dough)\b/gi, head: "Bricolage Grotesque", text: "Figtree",
    vars: look("#fffaf0", "#f6e7cb", "#3a2014", "#7a3417", "#fff6e6", "#f0ad2e", "#2a160c", `--weight: 800; --caps: none; --radius: 8px; ${EDGE.scallops}`) },
  cafe: { words: /\b(caf[eé]s?|coffee|restaurants?|bistro|pizz\w*|kitchen|menus?|brunch|lunch\w*|diner|espresso|takeaway|food|pasta|cook\w*)\b/gi, head: "Zilla Slab", text: "Work Sans", like: 'Rockwell, Georgia',
    vars: look("#fbf7f0", "#e9e0d0", "#1d2a26", "#1f5547", "#fdf8ee", "#f4a259", "#1d2a26", `--weight: 700; --caps: none; --radius: 3px; ${EDGE.checks}`) },
  music: { words: /\b(pianos?|music\w*|lessons?|violins?|guitars?|singing|choir|tuning|tuner|orchestra|pianist)\b/gi, head: "Newsreader", text: "Libre Franklin", like: 'Georgia',
    vars: look("#fbf8f2", "#ece5d8", "#1c1715", "#5b1a2b", "#fdf6ec", "#d9a441", "#1c1715", `--weight: 600; --caps: none; --radius: 2px; --rule: 1.5px; ${EDGE.keys}`) },
  garden: { words: /\b(garden\w*|plants?|florist\w*|flowers?|landscap\w*|farms?|trees?|nursery|allotments?|dogs?|cats?|pets?|groom\w*|kennels?|walk\w*)\b/gi, head: "Fraunces", text: "Nunito Sans", like: 'Georgia',
    vars: look("#fafbf3", "#e4ecd4", "#1e2d20", "#2f5d3a", "#fafbf3", "#f2c14e", "#1e2d20", `--weight: 600; --caps: none; --radius: 14px; ${EDGE.hills}`) },
  care: { words: /\b(clinic\w*|physio\w*|therap\w*|massage|dent\w*|doctors?|care|carers?|health\w*|yoga|counsell\w*|midwi\w*|osteopath\w*|childmind\w*|optician\w*|wellbeing)\b/gi, head: "Lexend", text: "Source Sans 3",
    vars: look("#f8fbfb", "#dcebea", "#12303a", "#14505c", "#f8fbfb", "#ffb59e", "#12303a", "--weight: 600; --caps: none; --radius: 18px; --edge: none; --edge-h: 0rem;") },
  shop: { words: /\b(shops?|stores?|boutique|gifts?|books?|bookshop|clothes|clothing|vintage|jewell\w*|toys?|ceramics?|pottery|studio|gallery|salon|hair\w*|barbers?|tattoos?)\b/gi, head: "Syne", text: "Instrument Sans",
    vars: look("#fdfbf7", "#e8e3f1", "#231a35", "#3b2a63", "#fdfbf7", "#ff7a59", "#231a35", `--weight: 700; --caps: none; --radius: 0px; ${EDGE.awning}`) },
  studio: { words: /\b(dance\w*|dancing|ballet|fitness|gym|pilates|classes|class|workshops?|art|painting|drawing|drama|acting|circus|climbing|makers?)\b/gi, head: "Unbounded", text: "Outfit", like: 'Verdana',
    vars: look("#fff8f4", "#ffe0d2", "#2a1026", "#b3204d", "#fff8f4", "#ffb62e", "#2a1026", `--weight: 700; --caps: none; --tracking: -0.03em; --radius: 12px; ${EDGE.waves}`) },
  venue: { words: /\b(festivals?|gigs?|concerts?|theatres?|cinema|events?|tickets?|nights?|club|bands?|venue|shows?|party|pub|bar)\b/gi, head: "Anton", text: "Work Sans", like: 'Impact, "Arial Narrow"',
    vars: look("#f6f3ff", "#dcd6f5", "#17122b", "#17122b", "#f6f3ff", "#ffd23f", "#17122b", `--weight: 400; --caps: uppercase; --tracking: 0.005em; --radius: 0px; ${EDGE.bulbs}`) },
  office: { words: /\b(account\w*|consult\w*|solicitors?|legal|architect\w*|survey\w*|software|apps?|invoic\w*|agency|tax|engineer\w*|finance|insurance|freelance\w*)\b/gi, head: "IBM Plex Sans", text: "IBM Plex Sans",
    vars: look("#f8f9fa", "#e2e8ee", "#131c29", "#16356b", "#f8f9fa", "#ffcf33", "#131c29", `--weight: 600; --caps: none; --radius: 3px; ${EDGE.ruler}`) },
};

/** Google Fonts we know the weights of, for adding a missing <link>. */
const FONTS: Record<string, string> = {
  "Barlow Condensed": "600;700", Barlow: "400;600;700", "Bricolage Grotesque": "600;800", Figtree: "400;600;700", "Zilla Slab": "600;700", "Work Sans": "400;600;700", Newsreader: "400;600", "Libre Franklin": "400;600;700",
  Fraunces: "400;600", "Nunito Sans": "400;600;700", Lexend: "400;600", "Source Sans 3": "400;600;700", Syne: "600;700", "Instrument Sans": "400;600;700", Anton: "", Rokkitt: "600;800", Karla: "400;600;700", Unbounded: "600;700", Outfit: "400;600;700", "IBM Plex Sans": "400;600;700", "Atkinson Hyperlegible": "400;700",
};

/** The look whose words turn up most often; for none at all, one that suits nearly anything. */
export function pickTheme(html: string): string {
  const text = html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  const score = Object.entries(THEMES).map(([name, t]) => ({ name, n: (text.match(t.words) ?? []).length })).sort((a, b) => b.n - a.n);
  return score[0].n ? score[0].name : "office";
}

export const themeCss = (name: string): string => {
  const t = THEMES[name];
  return `/* look: ${name} */\n:root { ${t.vars} --head: "${t.head}", ${t.like ? `${t.like}, ` : ""}sans-serif; --text: "${t.text}", sans-serif; }`;
};

/** Load the fonts the page ends up using, if it forgot to. */
export function linkFonts(html: string): string {
  const last = (name: string) => [...html.matchAll(new RegExp(`--${name}:\\s*["']?([^"',;}]+)`, "g"))].at(-1)?.[1].trim();
  const need = [...new Set([last("head"), last("text")])].filter((f): f is string => f !== undefined && f in FONTS && !html.includes(`family=${f.replace(/ /g, "+")}`) && !new RegExp(`@font-face[^}]*${f}`).test(html));
  if (!/<\/head>/i.test(html)) return html;
  // Connect to the font servers early, so the right letters show sooner.
  if (!/rel=["']preconnect/i.test(html) && (need.length || html.includes("fonts.googleapis.com"))) html = html.replace(/<head\b[^>]*>/i, (m) => `${m}\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`);
  if (!need.length) return html;
  const href = `https://fonts.googleapis.com/css2?${need.map((f) => `family=${f.replace(/ /g, "+")}${FONTS[f] ? `:wght@${FONTS[f]}` : ""}`).join("&amp;")}&amp;display=swap`;
  return html.replace(/<\/head>/i, () => `<link rel="stylesheet" href="${href}">\n</head>`);
}
