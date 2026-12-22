import { KIT_SCRIPT } from "./site-kit-script";
import { linkFonts, pickTheme, themeCss, THEMES } from "./site-themes";

/**
 * A starting stylesheet and form script that save_site puts into a page in place of a marker.
 * Light models design poorly from advice alone and are slow to write CSS; with this they only
 * choose colours, fonts and parts, and the page is still one self-contained file.
 */
const CSS = `/* site-kit: colours, fonts and shapes come from the :root rule below; change anything you like */
:root {
  --paper: #fff; --tint: #eef1f0; --deep: #1c2326; --on-deep: #fff; --main: #1f4e56; --on-main: #fff; --accent: #b8321a; --on-accent: #fff;
  --head: "Arial Narrow", Arial, sans-serif; --text: system-ui, sans-serif; --weight: 700; --caps: none; --tracking: -0.01em; --radius: 4px; --rule: 2px; --edge: none; --edge-h: 0rem; --side: clamp(1.25rem, 5vw, 4rem); --gap: clamp(3rem, 2rem + 4.5vw, 6.5rem);
  --t-l: clamp(1.25rem, 1.1rem + 0.7vw, 1.625rem); --t-xl: clamp(1.9rem, 1.4rem + 2.2vw, 3.1rem); --t-xxl: clamp(2.6rem, 1.6rem + 3.6vw, 4.75rem);
}
*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 1rem; -webkit-text-size-adjust: 100%; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body, .sheet { --bg: var(--paper); --ink: var(--deep); }
.tint { --bg: var(--tint); --ink: var(--deep); }
.deep, .foot { --bg: var(--deep); --ink: var(--on-deep); }
.main { --bg: var(--main); --ink: var(--on-main); }
body, .sheet, .board, .tint, .deep, .main, .foot { --muted: color-mix(in srgb, var(--ink) 80%, var(--bg)); --line: color-mix(in srgb, var(--ink) 24%, var(--bg)); background: var(--bg); color: var(--ink); }
body { margin: 0; font: 400 1.0625rem/1.6 var(--text); }
h1, h2, h3, p, ul, ol, dl, dd, figure { margin: 0; }
ul, ol { padding: 0; list-style: none; }
h1, h2, h3, .brand { font-family: var(--head); font-weight: var(--weight); } .btn { font-family: var(--text); font-weight: 700; } * + h3 { margin-top: 1.5rem; } .tiles h3:first-child, li h3:first-child { margin-top: 0; }
h1, h2, h3, .prices b { font-variant-numeric: lining-nums; } h1, h2, h3 { line-height: 1.06; letter-spacing: var(--tracking); text-transform: var(--caps); text-wrap: balance; overflow-wrap: break-word; }
h1 { font-size: var(--t-xxl); line-height: 1; } h2 { font-size: var(--t-xl); } h3 { font-size: var(--t-l); }
p { max-width: 62ch; text-wrap: pretty; } p + p:not([class]) { margin-top: 0.8rem; } img, svg { display: block; max-width: 100%; height: auto; } a { color: inherit; text-underline-offset: 0.2em; }
:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
.wrap { width: min(100% - 2 * var(--side), 74rem); margin-inline: auto; }
/* The next rules are deliberately stronger than a plain ".wrap { … }", which would otherwise undo the page's margins and spacing. */
div.wrap { max-width: 74rem; padding-inline: 0; }
section.wrap, header.wrap, footer.wrap, main > div.wrap { width: 100%; max-width: none; margin: 0; padding-inline: max(var(--side), (100% - 74rem) / 2); }
main > section.wrap, main > div.wrap { padding-block: var(--gap); }
div.wrap.narrow { max-width: 46rem; } section.narrow { max-width: none; padding-inline: max(var(--side), (100% - 46rem) / 2); }
main > section > .wrap > * + section { padding-block: var(--gap) 0; }
.skip { position: absolute; left: -999rem; } .skip:focus { left: 1rem; top: 1rem; z-index: 9; padding: 0.75rem 1rem; background: var(--deep); color: var(--on-deep); }
section { padding-block: var(--gap); }
section h2 + *, .lead { margin-top: 1.1rem; } .lead { font-size: var(--t-l); line-height: 1.45; } .small { font-size: 1rem; color: var(--muted); }
/* With no background chosen anywhere, give every other section a tint. */
main:not(:has(> section:is(.tint, .deep, .main):not(.hero))) > section:nth-of-type(odd):not(.hero) { --bg: var(--tint); background: var(--bg); }
.stack > * + * { margin-top: 1.25rem; }
.top { border-bottom: var(--rule) solid var(--ink); }
.top .wrap, .top.wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 1.5rem; padding-block: 0.7rem; }
.top.bare { border: 0; } .top.bare .brand { font-size: var(--t-l); }
.brand { flex: 1 1 8rem; min-width: 0; font-size: 1.4rem; line-height: 1.15; text-decoration: none; text-transform: var(--caps); padding-block: 0.6rem; }
.top nav { display: flex; flex-wrap: wrap; gap: 0 1.4rem; } .top nav a { display: inline-block; padding-block: 0.6rem; text-decoration: none; white-space: nowrap; } .top nav a:hover { text-decoration: underline; }
@media (max-width: 47.99rem) { .top nav { order: 3; flex-basis: 100%; } }
@media (max-width: 24rem) { .brand { font-size: 1.15rem; } }
@media (max-width: 30rem) { .brand { font-size: 1.2rem; } .top .btn { padding-inline: 0.85rem; font-size: 1rem; } }
.btn { display: inline-flex; align-items: center; justify-content: center; padding: 0.8rem 1.35rem; border: 2px solid transparent; border-radius: var(--radius); background: var(--accent) border-box; color: var(--on-accent); font-size: 1.0625rem; line-height: 1.2; text-align: center; text-decoration: none; cursor: pointer; }
.top .btn { white-space: nowrap; padding-block: 0.65rem; }
.btn:hover { background: color-mix(in srgb, var(--accent) 86%, #000); } .btn:active { transform: translateY(1px); }
.btn.quiet { background: transparent; border-color: currentColor; color: inherit; } .btn.quiet:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 1.75rem; } .actions + * { margin-top: 1rem; } p + .btn { margin-top: 1.5rem; }
.hero { position: relative; } .hero:not(.wrap) { padding-bottom: calc(var(--gap) + var(--edge-h)); } .hero::after { content: ""; position: absolute; inset: auto 0 0; height: var(--edge-h); background: var(--edge); }
.hero .wrap, .hero.wrap, .split { display: grid; gap: clamp(2rem, 5vw, 5rem); } .hero .wrap > *, .hero.wrap > *, .split > * { min-width: 0; }
.hero .lead { margin-top: 1.4rem; max-width: 40ch; }
@media (min-width: 60rem) { .hero .wrap, .hero.wrap { grid-template-columns: 1.25fr 0.75fr; align-items: center; } .hero.wide .wrap, .hero .wrap:has(> :only-child), .hero.wrap:has(> :only-child), .hero .wrap:has(> h1), .hero.wrap:has(> h1) { grid-template-columns: 1fr; } .hero.flip .wrap { grid-template-columns: 0.85fr 1.15fr; } .hero.flip .wrap > :first-child { order: 2; } .split { grid-template-columns: 0.8fr 1.2fr; align-items: start; } }
.hero.wide h1 { font-size: clamp(2.75rem, 1rem + 8vw, 7.5rem); line-height: 1.04; } .hero.wide .lead { max-width: 50ch; } .hero.wide h1 { max-width: 14ch; } .hero .wrap:has(> h1), .hero.wrap:has(> h1) { gap: 0; justify-items: start; } .hero .wrap > h1 { max-width: 16ch; }
@media (min-width: 60rem) { .hero.wide .wrap > :first-child:not(:only-child) { display: grid; grid-template-columns: 1.4fr 0.6fr; gap: 0 3rem; align-items: end; } .hero.wide .wrap > :first-child:not(:only-child) h1 { grid-column: 1 / -1; } }
.narrow { max-width: 46rem; } .narrow h2 { font-size: clamp(2.1rem, 1.5rem + 2.4vw, 3.6rem); }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: 1.5rem 2.5rem; }
.facts > * { min-width: 0; padding-top: 0.9rem; border-top: var(--rule) solid currentColor; } .facts b { display: block; font: var(--weight) var(--t-xl)/1.05 var(--head); }
.sheet { position: relative; padding: clamp(1.25rem, 3.5vw, 2.5rem); border: var(--rule) solid var(--ink); border-radius: var(--radius); } .sheet > h2, .sheet > h3 { margin-bottom: 0.75rem; }
.ticket { padding-top: 3.25rem; box-shadow: 0.5rem 0.5rem 0 var(--accent); } .ticket::before { content: ""; position: absolute; top: 1.1rem; left: 50%; width: 1.1rem; height: 1.1rem; margin-left: -0.55rem; border: var(--rule) solid var(--ink); border-radius: 50%; }
.ticket .prices li { border-bottom-style: dashed; }
.board { --bg: var(--deep); --ink: var(--on-deep); border: 0.6rem solid color-mix(in srgb, var(--deep) 60%, #8a8a8a); border-radius: calc(var(--radius) + 0.3rem); }
.label { border: 0; outline: var(--rule) solid var(--ink); outline-offset: -0.8rem; box-shadow: inset 0 0 0 0.55rem var(--accent); padding: clamp(2rem, 4.5vw, 3rem); border-radius: var(--radius); }
.receipt { --z: 0.7rem; border: 0; border-radius: 0; padding-block: 2.5rem; font-variant-numeric: tabular-nums; -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 1px / calc(2 * var(--z)) 100% repeat-x; mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 1px / calc(2 * var(--z)) 100% repeat-x; }
.plain { border: 0; border-top: calc(var(--rule) * 3) solid var(--accent); padding-inline: 0; background: none; color: inherit; --muted: inherit; border-radius: 0; }
.prices + *, table + *, .sheet + *, form + * { margin-top: 1.5rem; }
.prices li { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: 0 1.5rem; padding-block: 0.95rem; border-bottom: 1px solid var(--line); } .prices li:last-child { border-bottom: 0; }
.prices b { font: var(--weight) var(--t-l)/1.2 var(--head); text-transform: var(--caps); } .prices span { grid-column: 1; color: var(--muted); }
.prices strong { grid-column: 2; grid-row: 1 / span 2; align-self: center; font: var(--weight) var(--t-xl)/1 var(--head); font-variant-numeric: lining-nums tabular-nums; white-space: nowrap; } .prices li:not(:has(span)) { align-items: center; } .prices li:not(:has(span)) strong { grid-row: 1; }
.prices .has-pick { grid-template-columns: 1fr auto auto; column-gap: 1.1rem; } .prices .has-pick strong { font-size: clamp(1.6rem, 1.3rem + 1vw, 2.2rem); }
@media (min-width: 60rem) { .hero:not(.wide) .wrap:has(.has-pick) { grid-template-columns: 1.08fr 0.92fr; } }
.prices .pick { grid-column: 3; grid-row: 1 / span 2; align-self: center; padding: 0.6rem 1rem; border: 2px solid currentColor; border-radius: var(--radius); font-weight: 700; line-height: 1.2; text-decoration: none; } .prices .pick:hover { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
@media (max-width: 30rem) { .prices .has-pick { column-gap: 0.9rem; } .prices .pick { padding-inline: 0.8rem; } }
.steps { counter-reset: s; display: grid; gap: 1.5rem; } .steps li { counter-increment: s; position: relative; padding-left: 4rem; min-height: 3rem; } .steps li::before { content: counter(s); position: absolute; left: 0; top: 0; font: var(--weight) var(--t-xl)/1 var(--head); }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 2rem; } .tiles > * { min-width: 0; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; } th, td { padding: 0.65rem 0; border-bottom: 1px solid var(--line); text-align: left; font-weight: 400; vertical-align: top; } td:last-child { text-align: right; } .today > * { font-weight: 700; border-bottom: var(--rule) solid var(--ink); }
caption { text-align: left; } form { display: grid; gap: 1.1rem; align-items: start; } form > * { min-width: 0; } form label { display: grid; gap: 0.35rem; font-weight: 600; } form p { font-size: 1rem; } form .btn { justify-self: start; margin-top: 0; }
@media (min-width: 40rem) { form { grid-template-columns: 1fr 1fr; } form p, form .btn, form .full, form label:has(textarea) { grid-column: 1 / -1; } }
input, select, textarea { width: 100%; min-height: 3rem; padding: 0.6rem 0.75rem; border: 1.5px solid color-mix(in srgb, var(--deep) 65%, var(--paper)); border-radius: var(--radius); background: #fff; color: #161616; font: 400 1.0625rem/1.4 var(--text); } textarea { min-height: 8rem; }
input:user-invalid, select:user-invalid, textarea:user-invalid { border-color: #b3261e; box-shadow: 0 0 0 2px #b3261e; }
.hint { font-size: 1rem; font-weight: 400; } .hint.wrong { font-weight: 700; }
.ready { grid-column: 1 / -1; } .ready:empty { display: none; } .ready { padding: 1.25rem; border: var(--rule) solid currentColor; border-radius: var(--radius); } .ready-title { font: var(--weight) var(--t-l)/1.2 var(--head); } .ready dl { margin-block: 0.75rem; } .ready dl div { display: grid; grid-template-columns: minmax(7rem, 0.4fr) 1fr; gap: 0 1rem; padding-block: 0.35rem; border-bottom: 1px solid var(--line); } .ready dd { font-weight: 600; overflow-wrap: anywhere; }
a[href^="tel:"]:not(.btn), a[href^="sms:"]:not(.btn), a[href^="mailto:"]:not(.btn) { padding-block: 0.65rem; } a[href^="tel:"], a[href^="sms:"] { white-space: nowrap; }
.reach { display: none; }
@media (max-width: 47.99rem) { .reach { position: fixed; inset: auto 0 0; z-index: 8; display: flex; gap: 0.6rem; padding: 0.6rem var(--side) calc(0.6rem + env(safe-area-inset-bottom)); background: var(--paper); color: var(--deep); border-top: 1px solid var(--line); visibility: hidden; transform: translateY(100%); transition: transform 0.2s, visibility 0.2s; } .reach.on { visibility: visible; transform: none; } .reach .btn { flex: 1 1 auto; } body:has(.reach) .foot { padding-bottom: 6.5rem; } }
@media (prefers-reduced-motion: reduce) { .reach { transition: none; } }
.todo { padding: 0 0.3em; background: #ffe27a; color: #1c1c1c; border-radius: 2px; }
.foot { padding-block: 2.5rem; border-top: 1px solid var(--line); } .foot .wrap { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.75rem 2.5rem; } .foot a { display: inline-block; padding-block: 0.3rem; margin-right: 1.25rem; }
.prices strong .todo, h1 .todo, h2 .todo { font-size: 1.0625rem; font-weight: 600; letter-spacing: 0; }
/* end of site-kit */`;

const JS = KIT_SCRIPT;
const JS_START = JS.slice(0, 40);

/** The page's code without the kit's own script, to see what the page itself does. */
export const withoutKit = (source: string): string => source.split(JS).join("");
/** Does the page itself send its forms somewhere, or open an email with their contents? */
export const sendsForms = (source: string): boolean => /<form\b[^>]*\baction\s*=\s*["']?(?:https?:|mailto:)|mailto:[^"'`<>]*\$\{|["'`]mailto:[^"'`]*["'`]\s*\+|\b(?:location(?:\.href)?|window\.open)\s*[=(][^;\n]{0,80}mailto|\bfetch\s*\(|XMLHttpRequest|sendBeacon/i.test(withoutKit(source));

/**
 * Light models use the kit's styles but write their own form script, often one that sends
 * nothing and says it did. Unless the page really sends its forms, let the kit handle them.
 */
function connectForms(html: string): string {
  if (!/<form\b/i.test(html) || !html.includes(CSS.slice(0, 40)) || sendsForms(html)) return html;
  const email = html.match(/mailto:([^"'?\s<>]+@[^"'?\s<>]+)/i)?.[1] ?? html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? "";
  const done = html.replace(/<form\b(?![^>]*\b(?:data-email|action|role)\s*=)/gi, `<form data-email="${email}"`).replace(/(<form\b[^>]*\bdata-email\s*=\s*)(?:""|'')/gi, `$1"${email}"`);
  if (done.includes(JS_START)) return done;
  return /<\/body>/i.test(done) ? done.replace(/<\/body>/i, () => `<script>${JS}</script>\n</body>`) : `${done}\n<script>${JS}</script>`;
}

const MARK = /\/\*\s*site-kit(?:\s*:\s*([a-z]+))?\s*\*\//;
/** Is a marker still waiting to be replaced? */
export const hasMarker = (source: string): boolean => MARK.test(source);

/**
 * Swap the marker for the kit (the script inside <script>, the stylesheet anywhere else), connect
 * the forms and load the fonts. "site-kit: bakery" names a look; without one, and without the
 * page's own colours and fonts, the look is picked from what the page says.
 */
export function expandKit(content: string): string {
  const styles = content.replace(new RegExp(`(<script\\b[^>]*>\\s*)${MARK.source}`, "gi"), (_, open: string) => open + JS);
  const done = styles.replace(new RegExp(MARK.source, "g"), (_, named?: string) => {
    const own = /--paper\s*:/.test(content) && /--head\s*:/.test(content);
    const look = named && named in THEMES ? named : own ? null : pickTheme(content);
    return look ? CSS.replace("/* end of site-kit */", () => `${themeCss(look)}\n/* end of site-kit */`) : CSS;
  });
  return done.includes(CSS.slice(0, 40)) ? linkFonts(connectForms(done)) : connectForms(done);
}
