---
name: build-website
description: Design and build a complete, distinctive website or landing page as HTML and CSS, then check it in a real browser and fix it. Use whenever the user wants a website, landing page, homepage, portfolio, event page or shop front made, redesigned or improved, even if they only say "make me a page for my business".
metadata:
  kind: main
---

# Build a website

**Get a finished page in front of the user in your first step.** Everything you need is on this page. Decide what's below quickly and without writing it out, then send the complete site in one `save_site` call: `{"page": "crumb/index.html", "files": [{"path": "crumb/index.html", "content": "…"}]}` (the tool may have a prefix, such as `site_check__save_site`). It saves the files, checks the page in a real browser and returns faults and pictures. Then make **one round of fixes**, all in one `save_site` call with `edits`, and hand over. Go on for another round only if something is under MUST FIX. Every extra step makes the user wait.

Ask first only if you can't tell what the site is for. Otherwise assume, and say what you assumed at the end. If the user gave you files, read them first, all at once.

## Decide

**The one thing** a visitor should do. The way customers really get in touch wins: if they ring, it's the phone number. It's on the first screen, also on a phone.

**The words**, before the look, in the order a visitor needs them:
- Local business: do you do what I need, where, when, for how much, can I trust you, how do I reach you now? Café or shop: what kind of place, the menu or goods with prices, address and hours. Product: what it does in one plain sentence, what it looks like in use, the price, the catch, how to start. Portfolio: the work first. Event: what, when, where and how much beside the headline.
- The headline says what this is and for whom, or its strongest true claim. If it would fit a competitor, rewrite it. Concrete beats grand: "Sourdough from 7am, sold out by noon most Saturdays".
- Buttons say what happens: "Book a repair". Four or five full sections beat nine thin ones.
- **Only the user's facts.** People act on what the page says, and the user answers for it. If they gave a service's name, price and time, the page says the name, price and time, and not what's included. No reviews, badges ("certified", "most popular"), statistics, extra services, promises ("we'll call you first") or years in business of your own. Short and true beats full and invented. Design around what's missing, or leave a clearly highlighted `[phone number]`.
- Nothing that goes out of date: no copyright year, no "Open today" unless JavaScript works it out.

**The look**, from the subject's own world, not from other websites. What do its people handle every day: tickets, labels, maps, tools, forms, timetables? Take the *logic* of one of those. Skip the first idea, which everybody would have.
- **Signature**: one memorable element that carries information, such as a price list set like the real thing or a to-scale diagram. Put the effort there and keep the rest calm.
- **Colour**: one from the subject that dominates, one accent for the main action, near-neutrals tinted towards the main colour. A strong colour across a whole section does more than decoration.
- **Type**: a heading face with character and a quiet one for text, from Google Fonts, only the weights you use. For example Barlow Condensed with Barlow (practical), Bricolage Grotesque with Figtree (warm), Newsreader with Libre Franklin (considered), IBM Plex Sans (precise), Anton with Work Sans (loud), Atkinson Hyperlegible (calm). Headings 2.5 to 5 times the text size.
- These look generated, so avoid them unless asked: purple-to-blue gradients, cream with a serif and terracotta, near-black with one neon colour, rows of identical rounded cards, emoji as icons, small capitals above every heading, everything centred.

**The layout**: give each section the shape its content has. Prices are a table, a process is a sequence, one strong point fills a band. Vary width and density between sections, and keep one left edge. Decide what the phone shows first.

## Build

One folder named after the site, with one file, `crumb/index.html`, its CSS in a `<style>` block. Use separate files only for several pages. Plain HTML and CSS; JavaScript only where something must respond.

Start the CSS from this, with your own values:

```css
:root { --bg:; --bg-2:; --ink:; --ink-2:; --line:; --accent:; --on-accent:; --head:; --text:;
  --t-xl: clamp(1.75rem, 1.3rem + 2vw, 2.75rem); --t-xxl: clamp(2.5rem, 1.5rem + 5vw, 5rem); }
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 1.0625rem/1.6 var(--text); }
h1, h2, h3, p, ul, ol, dl, dd, figure { margin: 0; }
h1, h2, h3 { font-family: var(--head); line-height: 1.08; text-wrap: balance; overflow-wrap: break-word; }
p { max-width: 65ch; } img, svg { display: block; max-width: 100%; height: auto; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.wrap { width: min(100% - 2 * clamp(1.25rem, 5vw, 4rem), 75rem); margin-inline: auto; }
```

- `lang`, viewport, a `<title>` with the name and place or purpose, a meta description, an inline SVG favicon. One `h1`, headings in order, `header`, `main`, `footer`.
- Contrast at least 4.5:1. Text 16px or more. Things to tap at least 44px high. Every input has a visible label.
- Grid children get `min-width: 0`. Use `repeat(auto-fit, minmax(min(100%, 18rem), 1fr))`. No fixed heights around text and no `100vw`.
- Without photos, use type, drawn SVG shapes, patterns and real data. No grey boxes, no stock-photo links. A crude drawing of a person, animal or product is worse than none.
- Everything works: no dead links, and no address starting with `/`, because the page is opened as a file (the logo links to `#`). A form's button opens an email with the details filled in (`mailto:`). If the user wants no sending at all, it answers "This form isn't connected yet, please call or email". Never "Request received" or "Thank you": nobody received anything.
- Hover, focus and error states. Text is visible without JavaScript. Movement only inside `@media (prefers-reduced-motion: no-preference)`.

## Fix, once

From the report: everything under MUST FIX, CLAIMS and SHOULD FIX, and COMMON HABITS unless the user asked for them. From the pictures, if you can see them, the **two or three weakest things**: is it clear in five seconds what this is and what to do? Does the most important thing stand out? Could it be any other business? Is anything cramped, misaligned or floating in empty space? Does the phone version look designed? Rework a weak section instead of nudging its margins.

If you had to save with another tool, run `check_page` afterwards; it finds the same faults. If the page couldn't be checked, or you only have a file tool, reread the code against this page and tell the user it hasn't been checked in a browser.

## Hand over

Four to six lines: the full path (double-clicking it opens it), the idea in a sentence, what you assumed, placeholders to replace, what the form really does, any statement on the page they didn't give you, and anything still wrong. Then offer **two specific changes** they might want next, so they can answer in a word. For later changes, send only `edits`.
