# Finding a direction

## Where to look

Start with the subject's own world, not with other websites. Ask what its people handle every day: tickets, labels, ledgers, maps, tools, packaging, uniforms, signs, forms, timetables, materials. Such things already have colours, lettering, layouts and marks that belong to them. Take the *logic* of one of them (how a timetable aligns, how a seed packet stacks its information), not a fake texture of it.

Then test the idea:
- Say it in one phrase that rules things out. "Clean and modern" rules nothing out. "A tide table: narrow columns, tabular figures, one warning colour" does.
- Would it still make sense with a competitor's name on it? Fine for the same trade, a bad sign for a different one.
- Does it help the visitor do the one thing? A direction that hides the phone number is wrong.

How the reasoning goes (make your own; these are taken):
- Bike repair shop → the job ticket hung on a handlebar: form fields, tick boxes, a stamped price. Signature: the price list is a filled-in ticket.
- Language tutor → marked homework: wide margins and correction marks. Signature: the headline is corrected as you'd correct a pupil.
- Freight software → a loading plan: blocks to scale on a grid. Signature: a trailer that fills as you scroll the features.

## Colour

- Pick one colour from the subject and let it dominate, by area or by contrast. Add one accent for the main action, and near-neutrals tinted a little towards the main colour.
- Give each colour a job: background, second background, text, quieter text, lines, accent, text on accent.
- A strong background colour across a whole section often does more than any decoration.
- Contrast is measured, not guessed: 4.5:1 for text, 3:1 for large text and for the outlines of controls. `check_page` measures it.

**Looks that now signal "generated"**: purple-to-blue gradients, cream with a serif headline and terracotta, near-black with one neon accent, pale grey with rounded white cards. Use one only if the brief itself asks for it.

## Type

Two typefaces: one with character for headings, one quiet and readable for text. One family in clearly different weights also works. Match the voice:

| Voice | Headings | Text |
|---|---|---|
| Practical, workshop, transport | Barlow Condensed, Archivo Narrow, Oswald | Barlow, Archivo, Source Sans 3 |
| Warm, local, hand-made | Bricolage Grotesque, Gabarito, Rethink Sans | Figtree, Nunito Sans, Karla |
| Literary, historic, considered | Newsreader, Libre Caslon Text, Spectral | the same family, or Libre Franklin |
| Precise, technical, scientific | IBM Plex Sans, Space Grotesk, Chivo | IBM Plex Sans, Public Sans |
| Loud, young, cultural | Anton, Syne, Familjen Grotesk, Unbounded | Work Sans, Instrument Sans |
| Calm, medical, public service | Atkinson Hyperlegible, Public Sans | the same family |

These are on Google Fonts under open licences. Load only the weights you use, with real fallbacks: `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>` and the stylesheet link with `&display=swap`. Loading from Google sends each visitor's IP address to Google; if the user has European visitors or cares about privacy, tell them the files can be hosted in the site's folder instead. For a page that must work offline, use good system fonts: `Charter, "Iowan Old Style", Georgia, serif`, `"Avenir Next", Avenir, "Segoe UI", sans-serif`, `Rockwell, "Roboto Slab", serif`.

Make the size jump between heading and text decisive: large headings at 2.5 to 5 times the text size, tight line height (0.95 to 1.15) and slightly tighter letter spacing. Text at 16 to 20px, line height 1.5 to 1.65, lines of 45 to 75 characters. Use `font-variant-numeric: tabular-nums` where figures line up.

## Signature

One element, drawn from the subject, that carries information: an opening-hours strip showing whether it's open now, a price list set like the real thing, a to-scale diagram, a headline with an unexpected shape. If you removed it and nobody would miss anything, it's decoration; find a better one. Spend the effort there and leave the rest plain.
