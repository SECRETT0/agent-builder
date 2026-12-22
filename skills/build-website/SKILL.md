---
name: build-website
description: Design and build a complete, distinctive website or landing page as HTML and CSS, then check it in a real browser and fix it. Use whenever the user wants a website, landing page, homepage, portfolio, event page or shop front made, redesigned or improved, even if they only say "make me a page for my business".
metadata:
  kind: main
---

# Build a website

Good sites come from decisions made before the code: who it is for, what it must say, and how it should feel. Generated sites look alike because those decisions were skipped and every choice fell back to the usual one. Work through the steps in order, and don't skip step 6: the first version always has faults you can't see from the code.

Tools may appear with a prefix, for example `site_check__save_site`. Read this skill's extra files with `read_skill_file`.

**Use few turns.** Every round of tool calls costs the user a model request, and free accounts get only about 20 a day. A site should take 6 to 9:

1. Read all four files together, in one turn: `templates/brief.md`, `references/pages.md`, `references/direction.md`, `references/build.md`.
2. Do steps 1 to 4 in your head or in a few short lines, without tool calls, then send the whole site in **one** `save_site` call: the brief, the HTML and the CSS. It saves, checks and photographs the page.
3. Fix everything you found in one `save_site` call with `edits`, not one call per fault.

## 1. Brief

Fill in `templates/brief.md` from what the user told you. Look at any files or text they gave you first.

- Decide the **one thing** a visitor should do or understand. Everything else on the page is there to help that.
- List the **facts you have**: names, prices, dates, places, quotes, photos. This list is all you may state as fact.
- If the business or its purpose is unclear, ask, once, with at most 3 questions. For anything smaller, assume and tell the user what you assumed.

**Never invent** testimonials, client logos, statistics, prices, awards, addresses, phone numbers or years in business. A visitor would be misled and the user would be blamed. Where one is needed, either design the page so it works without it, or put a visible placeholder such as `[phone number]`. Few placeholders, marked so clearly that nobody publishes them by accident, and listed when you hand over.

## 2. Words first

Write the real text before any layout, in the order a visitor needs it. Read `references/pages.md` for what each kind of site has to answer.

- The headline says what this is and for whom, or makes the strongest true claim. If it would fit a competitor, rewrite it.
- Concrete beats grand: "Sourdough from 7am, sold out by noon most Saturdays" beats "Artisan baking, reimagined".
- Buttons say what happens next: "Book a table", "See the 12 routes".
- The way customers really get in touch comes first. If they ring, the phone number is the main action, even while it's still a placeholder.
- Cut any section with nothing specific in it. Five full sections beat nine thin ones.

## 3. Direction

Read `references/direction.md`. Sketch **three different directions** in two lines each: a phrase from the subject's own world, its colours, its type, its one memorable element. The first is usually the one everybody would make. Choose the one that fits this subject best and couldn't be swapped onto another business.

Write down the choice as tokens: 5 to 7 colours with roles, two typefaces, 6 to 8 text sizes, one spacing scale, corners, and the **signature**: the one element people will remember, made from the subject itself. Keep everything around it calm.

## 4. Layout

Give each section the shape its content has. A price list is a table, a process is a sequence, a comparison sits side by side, one strong point gets a whole band. Don't pour everything into rows of cards.

- Vary density and width between sections, so the page has rhythm.
- The first screen shows what it is, the main action, and something from the signature.
- Decide the phone layout deliberately: what stacks, what shrinks, what goes first.

## 5. Build

Read `references/build.md` and start from its foundation. Write plain HTML and CSS in one folder named after the site, such as `crumb/index.html` and `crumb/styles.css` (with the brief as `crumb/brief.md`), with JavaScript only where something must respond. Use a framework only if the user's project already has one.

- Without photos, make the visuals from the subject: type, drawn SVG, patterns, diagrams, real data. Not grey boxes, not stock-photo links, not emoji. A crude drawing of a person, animal or product looks worse than none: keep SVG to shapes you can draw well.
- Everything on the page works. No dead links, and no form that pretends to send: use `mailto:` or `tel:`, or tell the user what it needs.

## 6. Check, look, fix

`save_site` returns the faults it measured and pictures of the page on desktop and phone. Do at least one round of fixes, and go on until nothing under MUST FIX remains (stop after 4 rounds and report what's left).

1. Fix everything under MUST FIX and SHOULD FIX. For each item under COMMON HABITS, change it unless the brief gives a reason to keep it.
2. If you can see the pictures, look as a stranger would, and find the **three weakest things** before you fix any. If the page is longer than the pictures, `view_page` shows the rest.
   - In five seconds, is it clear what this is and what to do?
   - Squint: does the most important thing stand out, or does it all weigh the same?
   - Cover the name: could this be any other business? If so, the direction is too weak.
   - Is anything cramped, floating in empty space, misaligned, or repeated?
   - Does everything line up on the same left edge, and does each section fill its space as well as the first screen does?
   - Does the phone version look designed, or only squeezed?
3. Fix the faults and those three weak things together, in one `save_site` call. Rework a weak section instead of nudging its margins.

If you only have separate tools, save with the file tool and use `check_page` and `view_page`. If you have none of them, or no browser is installed, reread the code against the list and tell the user the page hasn't been checked in a browser.

## 7. Hand over

In a few lines: the full path of the page, and that double-clicking it opens it in their browser, the direction in one sentence, what you assumed, and every placeholder to replace. Say what you checked and anything still wrong. Don't praise the design.
