# Building it soundly

## Foundation

Start `styles.css` from this and set the tokens from your direction. It fixes the mechanical things and has no look of its own.

```css
:root {
  /* colours by role, from your direction */
  --bg: ; --bg-2: ; --ink: ; --ink-2: ; --line: ; --accent: ; --on-accent: ;
  /* type: one scale, headings fluid between phone and desktop */
  --font-head: ; --font-text: ;
  --t-s: 0.875rem; --t-m: 1.0625rem; --t-l: 1.375rem;
  --t-xl: clamp(1.75rem, 1.3rem + 2vw, 2.75rem);
  --t-xxl: clamp(2.5rem, 1.5rem + 5vw, 5rem);
  /* one spacing scale */
  --s1: 0.5rem; --s2: 1rem; --s3: 1.5rem; --s4: 2.5rem; --s5: 4rem; --s6: clamp(4rem, 9vw, 8rem);
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-padding-top: 5rem; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 var(--t-m)/1.6 var(--font-text); }
h1, h2, h3, p, ul, ol, dl, dd, figure { margin: 0; }
h1, h2, h3 { font-family: var(--font-head); line-height: 1.08; text-wrap: balance; overflow-wrap: break-word; }
p { max-width: 65ch; text-wrap: pretty; }
img, svg, video { display: block; max-width: 100%; height: auto; }
a { color: inherit; text-underline-offset: 0.18em; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.wrap { width: min(100% - 2 * clamp(1.25rem, 5vw, 4rem), 75rem); margin-inline: auto; }
.skip { position: absolute; left: -999px; } .skip:focus { left: 1rem; top: 1rem; z-index: 9; }
@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
```

## Head

`<html lang="…">`, charset, viewport, a `<title>` that names the thing and the place or purpose, a meta description of about 150 characters written for a person, and a favicon as an inline SVG data link.

## Structure

- `header`, `nav`, `main`, `section`, `footer`. One `h1`. Heading levels in order.
- `<a>` goes somewhere, `<button>` does something. Every input has a visible `<label>`.
- `alt` says what the picture shows and why it matters; `alt=""` if it is only decoration. An SVG that carries meaning gets `role="img"` and an `aria-label`; others get `aria-hidden="true"`.
- Meaning never rests on colour alone.

## Layout that doesn't break

- Grid children that hold text or wide things need `min-width: 0`. Prefer `repeat(auto-fit, minmax(min(100%, 18rem), 1fr))` to fixed column counts.
- Wide tables go in a wrapper with `overflow-x: auto` and `tabindex="0"`, or become stacked rows on a phone.
- No fixed heights around text. No `100vw` widths; they cause sideways scrolling.
- Things to tap are at least 44px high. On a phone, the main action stays reachable without a menu; keep navigation visible if there are four links or fewer.
- Space inside a group is clearly smaller than space between groups. That shows structure better than borders do.

## Images and speed

- Files in the site's folder, `width` and `height` set, `loading="lazy"` on everything except the first screen's picture, which gets `fetchpriority="high"`.
- Under 500 KB per image and under about 1 MB for the first load.

## Motion

Only to explain a change or to serve the signature. 150 to 250ms for hover and open or close. Animate `transform` and `opacity` only, and inside `@media (prefers-reduced-motion: no-preference)`. Content must be visible without JavaScript: never start text at `opacity: 0` and rely on a script to show it. No fade-up on every section.

## States

Hover, keyboard focus and pressed for everything you can click. For forms: a message by the field that says how to fix it, and what success looks like. Test with a long name and a long word.

Set up dark mode only if asked or if the setting calls for it, with its own chosen colours.
