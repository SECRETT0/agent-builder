/**
 * Pictures drawn by code. A light model's own drawings come out as boxes and lines, so it names
 * a scene ("woods night cabin") and save_site draws it: layers of land that fade with distance,
 * a sky, and one or two things standing in it, all in the page's own colours. Text left, thing
 * right of the middle, so a headline fits over it. The same words always give the same picture.
 */
type Rand = () => number;
const random = (seed: string): Rand => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9 | 0; const t = Math.imul(h ^ (h >>> 13), 3266489917); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
};
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Sky top, sky bottom, haze (what far things fade into), nearest land, light, how light the sky is. */
interface Light { top: string; low: string; haze: string; near: string; glow: string; pale: boolean }
const mix = (a: string, n: number, b: string) => `color-mix(in oklab, ${a} ${n}%, ${b})`;
const LIGHTS: Record<string, Light> = {
  night: { top: mix("var(--deep)", 78, "#060b1c"), low: mix("var(--main)", 62, "#3a5470"), haze: mix("var(--main)", 58, "#48627a"), near: mix("var(--deep)", 82, "#05080a"), glow: "#ffd48a", pale: false },
  dusk: { top: mix("var(--deep)", 62, "#352a55"), low: mix("var(--accent)", 62, "#e9a184"), haze: mix("var(--main)", 45, "#a8707a"), near: mix("var(--deep)", 88, "#120c18"), glow: "#ffd9a0", pale: false },
  dawn: { top: mix("var(--tint)", 60, "#b9d3dc"), low: mix("var(--accent)", 22, "#fff1dd"), haze: mix("var(--main)", 28, "#dfe6e2"), near: mix("var(--main)", 72, "var(--deep)"), glow: "#fff6d8", pale: true },
  day: { top: mix("var(--tint)", 45, "#a9cfe0"), low: "#f4f8f5", haze: mix("var(--main)", 34, "#dcebec"), near: mix("var(--main)", 84, "var(--deep)"), glow: "#ffffff", pale: true },
};
const PLACES = ["woods", "trees", "hills", "fields", "sea", "lake", "town"] as const;
const THINGS = ["cabin", "longhouse", "stilts", "house", "tent", "tub", "bath", "fire", "boat", "lighthouse", "pots", "bench", "logs", "shop", "barn", "sheep"] as const;
/** In the air, in front of the land. */
const WEATHER = ["mist", "rain", "snow"] as const;
type Place = typeof PLACES[number];
type Thing = typeof THINGS[number];
export const SCENE_WORDS = { place: PLACES, time: Object.keys(LIGHTS), thing: THINGS, weather: WEATHER };

/** A rolling skyline as points, made of a few waves. */
function ridge(rand: Rand, base: number, rise: number): (x: number) => number {
  const w = [1, 2.3, 4.7].map((f) => ({ f: f * (0.8 + rand() * 0.5), p: rand() * 6.28, a: rise / f }));
  return (x) => base - w.reduce((s, k) => s + k.a * Math.sin((x / 1600) * 6.28 * k.f + k.p), 0);
}
const land = (at: (x: number) => number, fill: string) => { let d = "M0 900"; for (let x = 0; x <= 1600; x += 40) d += `L${x} ${r1(at(x))}`; return `<path d="${d}L1600 900Z" fill="${fill}"/>`; };

/** A pine 100 wide and 200 high, standing on 0,0: drooping, uneven branches rather than triangles. */
function pine(rand: Rand): string {
  const left: string[] = [], right: string[] = [], tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const y = -196 + (i + 1) * (180 / tiers), half = 5 + (i + 1) * (42 / tiers), a = half * (0.82 + rand() * 0.36), b = half * (0.82 + rand() * 0.36);
    left.push(`Q${r1(-a * 0.35)} ${r1(y - 7)} ${r1(-a)} ${r1(y + rand() * 6)}L${r1(-a * 0.42)} ${r1(y - 3)}`);
    right.unshift(`L${r1(b * 0.42)} ${r1(y - 3)}L${r1(b)} ${r1(y + rand() * 6)}Q${r1(b * 0.35)} ${r1(y - 7)} ${r1(b * 0.12)} ${r1(y - 20)}`);
  }
  return `<path d="M0 -200${left.join("")}L-3 -14L-3 4L3 4L3 -14${right.join("")}Z"/>`;
}
/** A round tree: a trunk with overlapping leaf clouds. */
function oak(rand: Rand): string {
  let s = '<path d="M-5 6L-3 -70L3 -70L6 6Z"/>';
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28; s += `<circle cx="${r1(Math.cos(a) * 30)}" cy="${r1(-112 + Math.sin(a) * 34)}" r="${r1(22 + rand() * 10)}"/>`; }
  return `${s}<circle cy="-112" r="38"/>`;
}
function roofs(rand: Rand, base: number, fill: string, lit: string, size: number, chance: number): string {
  let s = "", x = -40;
  while (x < 1640) {
    const w = size * (0.75 + rand() * 0.6), h = size * (0.9 + rand() * 0.9), top = base - h, peak = rand() < 0.7 ? size * 0.42 : 0;
    s += `<path d="M${r1(x)} 900V${r1(top)}${peak ? `l${r1(w / 2)} ${r1(-peak)}l${r1(w / 2)} ${r1(peak)}` : `h${r1(w)}`}V900Z" fill="${fill}"/>`;
    if (rand() < 0.6) s += `<path d="M${r1(x + w * 0.72)} ${r1(top)}v${r1(-size * 0.5)}h${r1(size * 0.13)}v${r1(size * 0.5)}Z" fill="${fill}"/>`;
    for (let k = 0; k < 4; k++) if (rand() < chance) s += `<rect x="${r1(x + w * (k % 2 ? 0.58 : 0.2))}" y="${r1(top + size * (k < 2 ? 0.18 : 0.62))}" width="${r1(size * 0.16)}" height="${r1(size * 0.24)}" fill="${lit}"/>`;
    x += w + (rand() < 0.2 ? size * 0.25 : 0);
  }
  return s;
}

interface Ink { wood: string; dark: string; roof: string; lit: string; pale: string; metal: string; smoke: string }
const planks = (x: number, y: number, w: number, h: number, ink: Ink, across = false) => {
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ink.wood}"/>`, d = "";
  if (across) for (let k = 14; k < h; k += 14) d += `M${x} ${y + k}h${w}`; else for (let k = 15; k < w; k += 15) d += `M${x + k} ${y}v${h}`;
  return `${s}<path d="${d}" stroke="${ink.dark}" stroke-opacity=".38" stroke-width="2"/><rect x="${x}" y="${y}" width="${w}" height="16" fill="${ink.dark}" opacity=".3"/>`;
};
const pane = (x: number, y: number, w: number, h: number, ink: Ink) => `<rect x="${x - 4}" y="${y - 4}" width="${w + 8}" height="${h + 8}" fill="${ink.dark}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ink.lit}"/><path d="M${x + w / 2} ${y}v${h}M${x} ${y + h * 0.45}h${w}" stroke="${ink.dark}" stroke-width="4"/>`;
const door = (x: number, y: number, w: number, h: number, ink: Ink) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ink.dark}"/><circle cx="${x + w - 9}" cy="${y + h / 2}" r="3" fill="${ink.lit}"/>`;
const smoke = (x: number, y: number, ink: Ink) => `<path d="M${x} ${y}c-14 -26 20 -38 4 -66c-12 -22 18 -34 10 -62" fill="none" stroke="${ink.smoke}" stroke-width="13" stroke-linecap="round" opacity=".32"/>`;
const flue = (x: number, y: number, h: number, ink: Ink) => `<rect x="${x}" y="${y - h}" width="15" height="${h}" fill="${ink.dark}"/><rect x="${x - 4}" y="${y - h - 5}" width="23" height="8" fill="${ink.dark}"/>${smoke(x + 7, y - h - 14, ink)}`;

/** Each stands on 0,0 and is drawn about 300 wide. */
const DRAW: Record<Thing, (ink: Ink) => string> = {
  cabin: (k) => `${flue(62, -196, 44, k)}${planks(-120, -138, 240, 138, k)}<path d="M-150 -132L0 -238L150 -132L138 -118L0 -214L-138 -118Z" fill="${k.roof}"/><path d="M-120 -132L0 -214L120 -132Z" fill="${k.wood}"/><path d="M-120 -132L0 -214L120 -132Z" fill="${k.dark}" opacity=".22"/>${pane(-90, -102, 72, 58, k)}${door(26, -104, 54, 104, k)}<path d="M8 0h92v9H8Z" fill="${k.dark}"/>`,
  longhouse: (k) => `${flue(118, -176, 50, k)}${planks(-210, -112, 420, 112, k, true)}<path d="M-240 -106L-196 -196H196L240 -106Z" fill="${k.roof}"/><path d="M-226 -134H226M-212 -162H212" stroke="${k.dark}" stroke-opacity=".45" stroke-width="3"/>${pane(-180, -84, 54, 46, k)}${pane(-98, -84, 54, 46, k)}${pane(112, -84, 70, 46, k)}${door(4, -90, 54, 90, k)}<path d="M-14 0h92v9H-14Z" fill="${k.dark}"/>`,
  stilts: (k) => `<path d="M-128 -120V6M-44 -120V6M44 -120V6M150 -120V6" stroke="${k.dark}" stroke-width="13"/><path d="M-128 -112L-44 -10M-44 -112L-128 -10M44 -112L150 -10M150 -112L44 -10" stroke="${k.dark}" stroke-width="5"/><rect x="-164" y="-132" width="344" height="16" fill="${k.wood}"/><path d="M190 -124L228 6M212 -124L250 6M194 -100h24M200 -76h25M207 -52h25M214 -28h25" stroke="${k.wood}" stroke-width="6"/><g transform="translate(-34 -132) scale(.86)">${DRAW.cabin(k)}</g><path d="M84 -132v-40H180v40M84 -152H180M116 -172v40M148 -172v40" fill="none" stroke="${k.wood}" stroke-width="6"/>`,
  house: (k) => `<rect x="-96" y="-250" width="32" height="70" fill="${k.dark}"/>${smoke(-80, -262, k)}<rect x="-140" y="-170" width="280" height="170" fill="${k.pale}"/><path d="M-160 -164L-112 -244H112L160 -164Z" fill="${k.roof}"/>${pane(-112, -146, 48, 50, k)}${pane(64, -146, 48, 50, k)}${pane(-112, -66, 48, 48, k)}${pane(64, -66, 48, 48, k)}${door(-26, -92, 52, 92, k)}`,
  tent: (k) => `<path d="M-150 0Q-60 -60 0 -200Q60 -60 150 0Z" fill="${k.pale}"/><path d="M0 -200Q60 -60 150 0H40Q24 -90 0 -200Z" fill="${k.dark}" opacity=".22"/><path d="M-36 0Q-10 -70 0 -150Q12 -70 40 0Z" fill="${k.lit}"/><path d="M0 -200V-222M-150 0L-196 12M150 0L196 12" stroke="${k.dark}" stroke-width="5"/>`,
  tub: (k) => `<path d="M-84 -78H84L72 0H-72Z" fill="${k.wood}"/><path d="M-60 -76L-52 0M-36 -76L-31 0M-12 -76V0M12 -76V0M36 -76L31 0M60 -76L52 0" stroke="${k.dark}" stroke-opacity=".5" stroke-width="3"/><path d="M-82 -58H82M-76 -20H76" stroke="${k.metal}" stroke-width="6"/><ellipse cy="-79" rx="84" ry="15" fill="${k.dark}"/><ellipse cy="-77" rx="74" ry="10" fill="${k.lit}" opacity=".55"/>${smoke(-26, -96, k)}${smoke(24, -98, k)}`,
  bath: (k) => `<path d="M-92 -66Q-86 -12 -48 -10H48Q88 -12 96 -66Z" fill="${k.pale}"/><path d="M-102 -68H108" stroke="${k.pale}" stroke-width="10" stroke-linecap="round"/><path d="M-50 -10l-9 12M50 -10l9 12" stroke="${k.metal}" stroke-width="8" stroke-linecap="round"/><path d="M78 -72v-34q0 -14 -14 -14h-8v12" fill="none" stroke="${k.metal}" stroke-width="7"/>${smoke(-30, -84, k)}${smoke(12, -86, k)}`,
  fire: (k) => `<circle cy="-24" r="120" fill="${k.lit}" opacity=".13"/><circle cy="-24" r="70" fill="${k.lit}" opacity=".16"/><path d="M-52 2L44 -20M52 2L-44 -20" stroke="${k.wood}" stroke-width="15" stroke-linecap="round"/><path d="M0 -112Q8 -76 32 -54Q46 -20 0 -14Q-46 -20 -30 -56Q-22 -48 -16 -46Q-20 -82 0 -112Z" fill="var(--accent)"/><path d="M2 -70Q6 -50 18 -40Q22 -20 0 -18Q-22 -20 -14 -42Q-4 -48 2 -70Z" fill="${k.lit}"/>`,
  boat: (k) => `<path d="M-120 -34H128Q112 6 78 8H-78Q-110 6 -120 -34Z" fill="${k.wood}"/><path d="M-118 -24H122" stroke="${k.pale}" stroke-width="7"/><path d="M0 -36V-236" stroke="${k.dark}" stroke-width="8"/><path d="M10 -228Q96 -130 104 -54H10Z" fill="${k.pale}"/><path d="M-10 -206Q-66 -120 -82 -54H-10Z" fill="var(--accent)"/>`,
  lighthouse: (k) => `<path d="M-46 0L-30 -250H30L46 0Z" fill="${k.pale}"/><path d="M-42 -62H42L38 -122H-38ZM-35 -178H35L31 -232H-31Z" fill="var(--accent)"/><rect x="-42" y="-262" width="84" height="12" fill="${k.dark}"/><rect x="-22" y="-302" width="44" height="40" fill="${k.lit}"/><path d="M-30 -300L0 -330L30 -300Z" fill="${k.dark}"/><path d="M22 -290L760 -390V-190L22 -274Z" fill="${k.lit}" opacity=".16"/>${door(-14, -40, 28, 40, k)}`,
  pots: (k) => `<rect x="-230" y="0" width="460" height="16" fill="${k.wood}"/><path d="M-190 16V130M190 16V130" stroke="${k.wood}" stroke-width="16"/><path d="M-172 0Q-214 -60 -166 -104Q-152 -118 -158 -134H-102Q-108 -118 -94 -104Q-46 -60 -88 0Z" fill="var(--accent)"/><path d="M-188 -58H-72" stroke="${k.dark}" stroke-opacity=".4" stroke-width="7"/><path d="M-34 0Q-50 -46 -58 -78H66Q58 -46 42 0Z" fill="${k.pale}"/><path d="M-55 -62H63" stroke="var(--main)" stroke-width="9"/><path d="M108 0Q84 -80 118 -146Q126 -170 120 -196H164Q158 -170 166 -146Q200 -80 176 0Z" fill="${k.roof}"/><path d="M104 -92H180M108 -76H178" stroke="${k.pale}" stroke-opacity=".7" stroke-width="4"/>`,
  bench: (k) => `<path d="M-110 0V-50M110 0V-50M-98 -50V-112M98 -50V-112" stroke="${k.dark}" stroke-width="11"/><path d="M-134 -52H134M-122 -82H122M-122 -106H122" stroke="${k.wood}" stroke-width="14"/>`,
  logs: (k) => [[-88, -28], [-30, -28], [28, -28], [86, -28], [-59, -78], [-1, -78], [57, -78], [-30, -128], [28, -128]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="28" fill="${k.dark}"/><circle cx="${x}" cy="${y}" r="23" fill="${k.wood}"/><circle cx="${x}" cy="${y}" r="14" fill="none" stroke="${k.dark}" stroke-opacity=".45" stroke-width="3"/><circle cx="${x}" cy="${y}" r="5" fill="${k.dark}" opacity=".5"/>`).join(""),
  barn: (k) => `<path d="M-170 0V-150L-130 -226L0 -282L130 -226L170 -150V0Z" fill="var(--accent)"/><path d="M-186 -142L-140 -234L0 -296L140 -234L186 -142L166 -146L128 -220L0 -276L-128 -220L-166 -146Z" fill="${k.roof}"/><path d="M-62 0V-132H62V0Z" fill="${k.dark}" opacity=".85"/><path d="M-62 -132H62V0M-62 0V-132L62 0M-62 0L62 -132M0 -132V0" fill="none" stroke="${k.pale}" stroke-width="7"/>${pane(-26, -224, 52, 46, k)}<path d="M-170 -50H-62M-170 -100H-62M62 -50H170M62 -100H170" stroke="${k.dark}" stroke-opacity=".25" stroke-width="3"/>`,
  sheep: (k) => [[-96, 0, 1], [18, 16, -1], [118, -8, 1]].map(([x, y, d]) => `<g transform="translate(${x} ${y}) scale(${d} 1)"><path d="M-22 -14V4M-10 -12V4M14 -12V4M24 -14V4" stroke="${k.dark}" stroke-width="6"/>${[[-26, -36, 17], [-10, -46, 19], [10, -46, 19], [26, -36, 17], [0, -30, 24], [-16, -24, 16], [18, -24, 16]].map(([a, b, r]) => `<circle cx="${a}" cy="${b}" r="${r}" fill="${k.pale}"/>`).join("")}<ellipse cx="46" cy="-42" rx="15" ry="11" transform="rotate(28 46 -42)" fill="${k.dark}"/><path d="M34 -52l-12 -2l8 9Z" fill="${k.dark}"/></g>`).join(""),
  shop: (k) => `<rect x="-170" y="-230" width="340" height="230" fill="${k.pale}"/><rect x="-184" y="-246" width="368" height="20" fill="${k.dark}"/><rect x="-150" y="-128" width="180" height="104" fill="${k.dark}"/><rect x="-142" y="-120" width="164" height="88" fill="${k.lit}"/><path d="M-60 -120v88" stroke="${k.dark}" stroke-width="6"/>${door(66, -140, 78, 140, k)}<rect x="78" y="-126" width="54" height="66" fill="${k.lit}"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${-180 + i * 40} -186h40v44q-20 18 -40 0Z" fill="${i % 2 ? k.pale : "var(--accent)"}"/>`).join("")}`,
};
const SIZE: Partial<Record<Thing, number>> = { tub: 0.8, bath: 0.8, fire: 0.85, bench: 0.85, logs: 1.1, pots: 1.35, sheep: 1 };
const SMALL: Thing[] = ["tub", "bath", "fire", "bench", "logs", "sheep"];

/** Bold geometric tiles in the site's colours, for a business where no landscape fits. */
function pattern(rand: Rand): string {
  const size = 200, colours = ["var(--main)", "var(--accent)", "var(--deep)", "var(--tint)", mix("var(--main)", 55, "var(--paper)")];
  let s = "", before = -1;
  for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) {
    let a = Math.floor(rand() * colours.length); if (a === before) a = (a + 1) % colours.length; before = a;
    const b = (a + 1 + Math.floor(rand() * (colours.length - 1))) % colours.length, turn = Math.floor(rand() * 4) * 90, shapes = [
      '<path d="M0 0H200A200 200 0 0 1 0 200Z"/>', '<circle cx="100" cy="100" r="76"/>', '<path d="M0 0H200A100 100 0 0 1 0 0Z"/><path d="M0 100H200A100 100 0 0 1 0 100Z"/>',
      '<path d="M0 20H200V60H0ZM0 100H200V140H0ZM0 180H200V200H0Z"/>', '<path d="M0 0L200 200H0Z"/>', '<path d="M0 0H200A200 200 0 0 1 0 200V150A150 150 0 0 0 150 0H100A100 100 0 0 1 0 100Z"/>', '<path d="M100 0A100 100 0 0 1 100 200A100 100 0 0 0 100 0ZM0 0A100 100 0 0 1 0 200Z"/>'];
    s += `<g transform="translate(${x * size} ${y * size - 50})"><rect width="201" height="201" style="fill:${colours[a]}"/><g transform="rotate(${turn} 100 100)" style="fill:${colours[b]}">${shapes[Math.floor(rand() * shapes.length)]}</g></g>`;
  }
  return `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" data-art>${s}</svg>`;
}

let count = 0;
export function drawScene(words: string, seed = words, hero = true): { svg: string; pale: boolean; unknown: string[] } {
  const given = words.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const places = PLACES.filter((p) => given.includes(p)), things = THINGS.filter((t) => given.includes(t)).slice(0, 2);
  if (given.includes("pattern") || given.includes("tiles")) return { svg: pattern(random(seed)), pale: true, unknown: [] };
  const time = Object.keys(LIGHTS).find((t) => given.includes(t)) ?? "day";
  const unknown = given.filter((g) => !(PLACES as readonly string[]).includes(g) && !(THINGS as readonly string[]).includes(g) && !(g in LIGHTS) && !(WEATHER as readonly string[]).includes(g));
  const has = (p: Place) => places.includes(p) || (p === "hills" && !places.length);
  const L = LIGHTS[time], rand = random(seed + time), id = `sc${(count = (count + 1) % 1e6).toString(36)}${Math.floor(rand() * 1e5).toString(36)}`;
  // Beside a headline the thing stands right of the middle. Elsewhere its place, its size and
  // the sun's height differ from one picture to the next, so that a page of them doesn't repeat.
  const vary = random(`${seed}#`), shift = hero ? 0 : Math.round((vary() - 0.35) * 700), drop = hero ? 0 : Math.round(vary() * 60), grow = hero ? 1 : 1 + vary() * 0.45, lone = !hero && things.length === 1 && (SMALL.includes(things[0]) || things[0] === "pots") ? 1.5 : 1;
  const far = (n: number) => mix(L.near, n, L.haze);
  const ink: Ink = { wood: L.pale ? "#a8744a" : "#8a5a38", dark: mix("var(--deep)", 85, "#000"), roof: mix("var(--deep)", L.pale ? 70 : 92, "#4a4038"), lit: L.glow === "#ffffff" || L.pale ? "#fbe6b0" : L.glow, pale: L.pale ? "#fbf8f0" : "#d9d6cc", metal: "#9a8f80", smoke: L.pale ? "#ffffff" : "#c9d3d6" };
  let s = `<defs><linearGradient id="${id}s" x2="0" y2="1"><stop style="stop-color:${L.top}"/><stop offset=".8" style="stop-color:${L.low}"/></linearGradient><linearGradient id="${id}m" x2="0" y2="1"><stop style="stop-color:${L.haze}" stop-opacity="0"/><stop offset="1" style="stop-color:${L.haze}" stop-opacity=".75"/></linearGradient>`;
  if (has("woods")) for (let i = 0; i < 3; i++) s += `<g id="${id}t${i}">${pine(rand)}</g>`;
  if (has("trees")) for (let i = 0; i < 2; i++) s += `<g id="${id}o${i}">${oak(rand)}</g>`;
  s += `</defs><rect width="1600" height="900" fill="url(#${id}s)"/>`;

  // Sky
  if (time === "night") {
    for (let i = 0; i < 90; i++) { const y = rand() * rand() * 520; s += `<circle cx="${r1(rand() * 1600)}" cy="${r1(y)}" r="${r1(0.8 + rand() * rand() * 2.4)}" fill="#fff" opacity="${r1(0.35 + rand() * 0.6)}"/>`; }
    s += `<circle cx="1290" cy="150" r="130" fill="${L.glow}" opacity=".07"/><path d="M1312 96a58 58 0 1 0 34 92a50 50 0 1 1 -34 -92Z" fill="#fff3d6"/>`;
  } else {
    const [x, y, r] = time === "day" ? [1300 - shift * 0.8, 170 + drop, 62] : [1240 + shift * 0.5, 470 - drop, hero ? 92 : 70 + drop];
    s += `<circle cx="${x}" cy="${y}" r="${r * 2.6}" fill="${L.glow}" opacity=".25"/><circle cx="${x}" cy="${y}" r="${r * 1.6}" fill="${L.glow}" opacity=".35"/><circle cx="${x}" cy="${y}" r="${r}" fill="${time === "dusk" ? "#ffe2b0" : time === "dawn" ? mix("var(--accent)", 45, "#fff0c8") : "#fffdf2"}"/>`;
    for (let i = 0; i < 5; i++) { const w = 130 + rand() * 260, cx = rand() * 1500, cy = 90 + rand() * 280; s += `<path d="M${r1(cx)} ${r1(cy)}h${r1(w)}m${r1(-w * 0.8)} 16h${r1(w * 1.1)}" stroke="${L.pale ? "#fff" : L.low}" stroke-width="13" stroke-linecap="round" opacity="${L.pale ? 0.6 : 0.3}"/>`; }
  }

  // Land, from far to near, each layer hazier than the one before it
  const mist = (y: number, h: number) => `<rect y="${y}" width="1600" height="${h}" fill="url(#${id}m)"/>`;
  const stand = (base: (x: number) => number, n: number, size: number, fill: string, gap?: [number, number]) => {
    let t = "";
    for (let i = 0; i < n; i++) {
      const x = ((i + rand() * 0.9) / n) * 1660 - 30, z = size * (0.65 + rand() * 0.7);
      if (gap && x > gap[0] && x < gap[1]) continue;
      const round = has("trees") && (!has("woods") || rand() < 0.4);
      t += `<use href="#${id}${round ? `o${Math.floor(rand() * 2)}` : `t${Math.floor(rand() * 3)}`}" transform="translate(${r1(x)} ${r1(base(x) + 8)}) scale(${r1(z * (rand() < 0.5 ? -1 : 1) * 100) / 100} ${r1(z * 100) / 100})"/>`;
    }
    return `<g fill="${fill}">${t}</g>`;
  };
  const wooded = has("woods") || has("trees"), wet = has("sea") || has("lake");
  const back = ridge(rand, wet ? 560 : 500, wet && !has("lake") ? 18 : 60), mid = ridge(rand, 610, 44), close = ridge(rand, 700, 22);
  let ground = close;
  if (!has("sea") || has("lake")) s += land(back, far(12)) + (wooded ? stand(back, 44, 0.42, far(17)) : "") + mist(430, 200);
  if (has("town")) s += roofs(rand, 600, far(30), L.glow, 62, L.pale ? 0 : 0.2) + mist(500, 180) + roofs(rand, 740, far(62), L.pale ? L.haze : L.glow, 92, L.pale ? 0.5 : 0.34);
  if (wet) {
    const y0 = 590;
    s += `<rect y="${y0}" width="1600" height="310" fill="${far(L.pale ? 26 : 30)}"/>`;
    for (let i = 0; i < 46; i++) { const y = y0 + 8 + (i / 46) ** 1.4 * 230, w = 24 + rand() * 60 + (y - y0) * 0.5, near = rand() < 0.45; s += `<path d="M${r1(near ? 1300 - w / 2 + (rand() - 0.5) * 120 : rand() * 1600)} ${r1(y)}h${r1(w)}" stroke="${near ? L.glow : L.haze}" stroke-width="${r1(2 + (y - y0) / 70)}" stroke-linecap="round" opacity="${near ? 0.55 : 0.5}"/>`; }
    ground = ridge(rand, 835, 16);
  } else if (!has("town")) {
    s += land(mid, far(34));
    if (wooded) s += stand(mid, 30, 0.85, far(44)) + mist(470, 260);
  } else ground = ridge(rand, 830, 6);
  // A bath beside a cabin on stilts belongs up on its deck.
  const deck = things.includes("stilts") ? things.find((t) => t === "bath" || t === "tub") : undefined;
  if (deck) things.splice(things.indexOf(deck), 1);
  const cx = hero ? 1000 : Math.min(1040, Math.max(620, 800 + shift * 0.6)), boat = things.includes("boat") && wet;
  if (has("fields") && !wet) {
    let rows = "";
    for (let i = -14; i <= 14; i++) rows += `M${800 + i * 26} ${r1(close(800 + i * 26) + 4)}Q${800 + i * 70} 790 ${800 + i * 190} 900`;
    s += land(close, far(62)) + `<path d="${rows}" fill="none" stroke="${far(84)}" stroke-width="7" opacity=".75"/>`;
  } else {
    const flat = ground;
    if (things.length && !boat) ground = (x) => { const k = Math.min(1, Math.max(0, (Math.abs(x - cx) - 260) / 200)); return flat(cx) * (1 - k) + flat(x) * k; };
    s += land(ground, far(L.pale ? 72 : 78));
  }

  // Trees that frame the thing, then the thing, then what is right in front of us
  if (wooded && !wet) s += stand(ground, 15, 1.5, far(L.pale ? 82 : 88), things.length ? [cx - 330, cx + 330] : [560, 1180]);
  things.forEach((t, i) => {
    const beside = things.length > 1 && (SMALL.includes(t) && SMALL.includes(things[0]) ? i === 1 : SMALL.includes(t) || (i === 1 && !SMALL.includes(things[0])));
    const x = t === "boat" && wet ? cx + (things.length > 1 ? -260 : 0) : beside ? cx + 275 * grow : things.length > 1 ? cx - 50 : cx, y = t === "boat" && wet ? 742 : ground(x) + (beside ? 34 : 14);
    if (!L.pale && ["cabin", "longhouse", "house", "tent", "shop"].includes(t)) s += `<ellipse cx="${x}" cy="${r1(y + 8)}" rx="250" ry="26" fill="${L.glow}" opacity=".16"/>`;
    s += `<g transform="translate(${r1(x)} ${r1(y)}) scale(${r1((SIZE[t] ?? 1.2) * (things.length > 1 && !beside ? 0.94 : 1) * grow * lone * 10) / 10})">${DRAW[t](ink)}${deck && t === "stilts" ? `<g transform="translate(134 -132) scale(.46)">${DRAW[deck](ink)}</g>` : ""}</g>`;
  });
  const front = ridge(rand, wet ? 885 : 846, 14);
  s += land(front, L.near);
  if (!has("town")) { let g = ""; for (let i = 0; i < 120; i++) { const x = rand() * 1600, h = 16 + rand() * 40, lean = (rand() - 0.5) * 30, y = front(x) + 6; g += `M${r1(x - 3)} ${r1(y)}q${r1(lean * 0.2)} ${r1(-h * 0.6)} ${r1(lean)} ${r1(-h)}q${r1(-lean * 0.4 + 3)} ${r1(h * 0.5)} ${r1(6 - lean)} ${r1(h)}`; } s += `<path d="${g}" fill="${L.near}"/>`; }
  if (given.includes("mist")) s += mist(420, 330) + mist(560, 340);
  if (given.includes("rain")) { let d = ""; for (let i = 0; i < 150; i++) d += `M${r1(rand() * 1650)} ${r1(rand() * 880)}l${r1(-8 - rand() * 6)} ${r1(34 + rand() * 26)}`; s += `<path d="${d}" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".32"/>`; }
  if (given.includes("snow")) for (let i = 0; i < 130; i++) s += `<circle cx="${r1(rand() * 1600)}" cy="${r1(rand() * 890)}" r="${r1(2 + rand() * 5)}" fill="#fff" opacity="${r1(0.5 + rand() * 0.5)}"/>`;
  return { svg: `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true" data-art>${s}</svg>`, pale: L.pale, unknown };
}

/** The page as the model wrote it, so that its edits still match. */
export const bareScenes = (html: string): string => html.replace(/<svg\b[^>]*\bdata-art\b[^>]*>[\s\S]*?<\/svg>/g, "").replace(/(?: role="img")? data-sky="\w+"/g, "");

/** Draw every <div data-scene="…"> on a page, replacing what was drawn there before. */
export function expandScenes(html: string): string {
  return bareScenes(html).replace(/<(\w+)\b([^>]*\bdata-scene\s*=\s*(["'])(.*?)\3[^>]*)>/g, (_, tag: string, attrs: string, __, words: string, at: number, page: string) => {
    const label = attrs.match(/\baria-label\s*=\s*(["'])(.*?)\1/)?.[2] ?? "";
    const { svg, pale } = drawScene(words, words + label, /<section\b[^>]*\bover\b[^>]*>\s*$/i.test(page.slice(Math.max(0, at - 200), at)));
    let a = attrs;
    a = /\bclass\s*=/.test(a) ? (/\bclass\s*=\s*["'][^"']*\bscene\b/.test(a) ? a : a.replace(/\bclass\s*=\s*(["'])/, "class=$1scene ")) : `${a} class="scene"`;
    if (label && !/\brole\s*=/.test(a)) a += ' role="img"';
    return `<${tag}${a} data-sky="${pale ? "pale" : "dark"}">${svg}`;
  });
}
