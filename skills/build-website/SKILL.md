---
name: build-website
description: Design and build a complete, distinctive website or landing page as HTML and CSS, then check it in a real browser and fix it. Use whenever the user wants a website, landing page, homepage, portfolio, event page or shop front made, redesigned or improved, even if they only say "make me a page for my business".
metadata:
  kind: main
---

# Build a website

**Get a finished page in front of the user in your first step.** Everything you need is on this page. Decide what's below quickly and without writing it out, then send the complete site in one `save_site` call: `{"page": "crumb/index.html", "files": [{"path": "crumb/index.html", "content": "…"}], "facts": ["closed Sunday", "opened in 2019", "Full Service £140"]}` (the tool may have a prefix, such as `site_check__save_site`). In `facts`, list **every** fact from the user's message in a few words each: names, prices, times, hours, closed days, dates, places, guarantees. The report names any you left off the page. It saves the files, checks the page in a real browser and returns faults and pictures. Then make **one round of fixes**, all in one `save_site` call with `"edits": [{"path": "crumb/index.html", "find": "exact text that appears once", "replace": "new text"}]`, and hand over. Go on for another round only if something is under MUST FIX. Every extra step makes the user wait.

Ask first only if you can't tell what the site is for. Otherwise assume, and say what you assumed at the end. If the user gave you files, read them first, all at once.

## Decide

**The one thing** a visitor should do. The way customers really get in touch wins: if they ring, it's the phone number. It's on the first screen, also on a phone.

**The words**, before the look, in the order a visitor needs them:
- Local business: do you do what I need, where, when, for how much, can I trust you, how do I reach you now? Café or shop: what kind of place, the menu or goods with prices, address and hours. Product: what it does in one plain sentence, what it looks like in use, the price, the catch, how to start. Portfolio: the work first. Event: what, when, where and how much beside the headline.
- The headline says what this is and for whom, or its strongest true claim. If it would fit a competitor, rewrite it. Concrete beats grand: "Sourdough from 7am, sold out by noon most Saturdays".
- **Sound like the owner talking to one customer**, not like a list of facts. Start from the visitor's situation, use "you" and "we", and put facts into sentences. Don't copy the user's phrases over. Not "Independent bike repair workshop serving commuters who need their bike back quickly", but "For people who ride to work and can't be without a bike for long". Not a heading "Prices", but "What it costs, and when it's ready". One short paragraph on the home page says who runs the place, by name, with the most human fact they gave you. No dashes as punctuation, and no slogans. If one person runs it and wrote to you as "I", the page says "I", keeps their jokes ("yes really") and their strongest words ("I specialise in nervous drivers", not "nervous drivers welcome").
- **Character comes from the facts, not from adjectives.** Under every thing that is sold go one or two sentences that answer "so what?". Never a line that repeats the heading ("A pottery class at our studio"). Four moves that invent nothing:
  - *What follows from the fact.* Opens at 7 → "You can be at your desk by eight with a warm one in your bag." No parking → "Leave the car. There's nowhere to put it."
  - *What they can stop doing.* No mirrors in the gym → "Nobody checks how you look, including you."
  - *The small honest catch.* Night swim → "It's cold. That's rather the point." Early tour → "You'll hate the alarm and forgive it by the first gate."
  - *What is true of any such thing* (clay gets under your nails, dawn is early, bread smells) is fair to say. What *this* business has, provides or did is not, unless the user said it.
  Let one dry, human sentence stand per section; more is a comedy act. Write headlines the same way: "Bring a coat and an appetite", not "Our food tours". Don't describe the website ("filter by guests", "the total updates"): the controls explain themselves.
- Buttons say what happens: "Book a repair". Four or five full sections beat nine thin ones.
- **Only the user's facts.** People act on what the page says, and the user answers for it. If they gave a service's name, price and time, the page says the name, price and time, and not what's included. **No prices they didn't give**: a bakery's list then has the breads and a line about each, without amounts. No reviews, badges ("certified", "most popular"), statistics, extra services, promises ("we'll call you first") or years in business of your own. Short and true beats full and invented. Write around what's missing and ask for it at the end, so that the page can go up as it is. A highlighted `[phone number]` is only for a page with no other way to get in touch. Otherwise leave out what they didn't mention (a phone, a street) and ask at the end.
- Nothing that goes out of date: no copyright year, no "Open today" unless JavaScript works it out.

**The look**, from the subject's own world, not from other websites. What do its people handle every day: keys, dough, maps, tools, ledgers, timetables? Take the *logic* of one of those. Skip the first idea, which everybody would have.
- **Signature**: one memorable element that carries information, such as a price list set like the real thing or a to-scale diagram. Put the effort there and keep the rest calm.
- **Colour**: one from the subject that dominates, one accent for the main action, near-neutrals tinted towards the main colour. A strong colour across a whole section does more than decoration.
- **Type**: a heading face with character and a quiet one for text. The kit's looks bring both; choose others from Google Fonts only for a reason, and then link them. Headings 2.5 to 5 times the text size.
- These look generated, so avoid them unless asked: purple-to-blue gradients, cream with a serif and terracotta, near-black with one neon colour, rows of identical rounded cards, emoji as icons, small capitals above every heading, everything centred.

**The layout**: give each section the shape its content has. Prices are a table, a process is a sequence, one strong point fills a band. Vary width and density between sections, and keep one left edge. Decide what the phone shows first.

## Build

One folder named after the site, with one file, `crumb/index.html`, its CSS in a `<style>` block. For several pages, see [Several pages](#several-pages). Plain HTML and CSS; JavaScript only where something must respond.

**Start from the site kit.** `save_site` replaces the marker `/* site-kit: look */` with a finished stylesheet: colours, fonts (it adds the font link too), type sizes, spacing, header, buttons, price lists, forms, phone layout. You choose the look and the parts, then add your own CSS for the signature. Only `save_site` fills in the marker, so with any other tool write the CSS yourself.

**Looks**, one word: `workshop`, `bakery`, `cafe`, `music`, `garden` (also pets and farms), `care` (health, therapy), `shop` (also studios and salons), `venue` (events, bars), `lodge` (places to stay, outdoors), `studio` (dance, art, fitness classes), `office` (professional services, software). Each has its own palette, fonts, corners and a strip under the hero that belongs to the trade, such as piano keys. Change what doesn't fit the business in `:root`, always a colour together with its `--on-…` partner. If they gave brand colours or fonts, use those. Every name and word below is a stand-in:

```html
<style>
/* site-kit: workshop */
:root { --main: #…; --on-main: #…; --accent: #…; --on-accent: #…; } /* only what differs. Also: --paper --tint --deep --on-deep --head --text --weight --caps --radius --rule; --edge: none removes the strip */
/* your own CSS: the signature element. Don't restyle .wrap, .btn, section or .prices */
</style>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="#">Name</a><nav><a href="#prices">Prices</a></nav><a class="btn" href="tel:…">Call …</a></div></header>
<main id="main">
<section class="hero main"><div class="wrap"><div><h1>…</h1><p class="lead">…</p><p class="actions"><a class="btn" href="#book">…</a><a class="btn quiet" href="#prices">…</a></p></div><div>…</div></div></section>
<section id="prices"><div class="wrap split"><div><h2>…</h2><p>…</p></div><ul class="prices sheet"><li><b>Service</b><span>Same day</span><strong>£…</strong></li></ul></div></section>
</main>
<footer class="foot"><div class="wrap"><p>Name, address</p><p><a href="tel:…">…</a> <a href="mailto:…">the address itself</a></p></div></footer>
<script>/* site-kit */</script>
```

- **Page shape**: the markup above only shows how the parts are written. Pick the shape by trade, so that two sites don't come out alike:
  - *Workshop, garage, urgent trade*: `hero main`, prices or the phone number beside the headline, the form second.
  - *Café, bakery, shop*: `top bare`, `hero wide` on `tint` or paper, hours and address straight under the headline, then the goods, one strong `main` band.
  - *One person: tuner, teacher, therapist, studio*: `top bare`, `hero wide` or `hero flip` on paper, the signature drawing or diagram across the full width under the headline, prices as `plain`, one `narrow` section that speaks to the visitor's worry.
  - *Product or event*: `hero deep`, the thing itself or the date very large, then `facts` or `steps`.
- Every `hero` has its main button. No section made only of placeholders: if they gave no goods or prices, leave that section out and offer it at the end.
- **Who can't come, and what must be known first** (allergies, ages, no parking) stands in normal text or bold beside the booking form, never in `small`.
- **Say each fact once** in the page body. `facts` is for figures that appear nowhere else. Use `split` for two sections at most; let the others be full width or `narrow`. The page's main goal comes straight after the hero or the prices, with at most a short part on who runs the place before it; nothing follows the hours and address but the footer. In `strong` goes a price or two words; longer wording goes in the `span`. A condition that belongs to one service, such as free collection, goes in that service's `span` too.
- **A frame** holds the main offer in a shape from the place itself, drawn for you: `<div class="frame arch"><p>Fridays from 5</p><b>£12</b><p>for four halves</p></div>`, beside the headline. `arch` (railway arches, cellars, chapels), `jar` (anything in jars; `style="--fill: …"` is the colour of what's inside), `window` (a shop with an awning), `sign` (pubs, inns, farm gates), `tag` (makers, clothes, second-hand), `plate` (food), `app` (software). It says at a glance where or what this is. One per page, and only if it's true of them.
- **The signature is yours to draw**, and says at a glance what the trade is: a row of piano keys with one marked, a year with two dates on it, a map of the area covered. Draw it only if it carries facts and has labels, and build anything with labels from HTML and CSS grid, because SVG text shrinks on phones. Don't draw objects yourself, such as a bicycle, a cabin or a loaf: they come out as boxes and lines. A few bars or lines are not a drawing. With no diagram worth drawing, put the price list or the hours beside the headline; that is the signature.
- **Backgrounds** for a `section`: none (paper), `tint`, `deep` (dark), `main` (your dominant colour). Use at least one of the last two, and never the same one twice in a row. Text colour follows.
- **Parts**: `hero` (text beside something worth seeing: a price list, hours, a drawing; `hero wide`: a huge headline across the page, with a second child such as hours or a drawing under it; `hero flip`: text on the right), `split` (heading beside content), `facts` (`<div><b>90 days</b> guarantee…</div>`), `prices`, `sheet` (a framed panel, on any background), `steps` (an `ol`), `scene`, `tiles`, `lead`, `small`, `todo` (a highlighted placeholder).
- **Panel styles**, added to `sheet`; one per page, and only if the trade really uses such a thing: `plain` (one thick rule, no box: music, advice, care, studios), `label` (coloured double border: bakeries, jars, wine, shops), `board` (dark and framed: cafés, pubs, venues), `receipt` (zigzag foot, on a coloured section: counters, takeaways), `ticket` (punched hole: only repair shops and garages).
- Keep the kit's markup inside `prices` (`b`, `span`, `strong` in each `li`) and don't restyle it: the time sits under the name so that everything lines up. No "|" between items anywhere.
- **Hours** are a `<table>`; with `data-day="1"` on a `tr` (0 is Sunday, `"1 2 3 4 5"` for a range), today's row stands out.
- **Forms**: `<form data-email="their address" data-subject="Booking request">`, each field inside its `<label>`, with `name` and `required`. The kit's script opens an email with the details filled in, says so, and shows the details back. If the form has a service `<select>`, use the same names as in `prices`: each price then gets its own Book button. Closed days written in the hours are refused in date fields. On phones, Call and the main button stay in reach. Give classes on fixed days a `<select>` with the day in each option ("Wheel throwing, Mondays 7pm", one option per day): the next real dates are then offered. `data-each="£35"` on the form adds up the price for the number of people, and `data-open="May to September"` keeps dates inside a season. If the first one is free, say so in the list too. Put the form in a `split`, with the heading, hours and address beside it, so that half the page isn't empty. Don't build any of this yourself, and don't explain the email again beside the form. No email address, no form: use the phone number as the main button. Don't write a form script or an `alert` of your own.
- `wrap` goes on a `div` inside each `section`, not on the section. `narrow`, `tint`, `main` and `deep` go on the `section`. Give the brand link the full business name. A small mark that suits the trade is added beside it and in the browser tab; draw your own only if they have a logo.

Also:

- `lang`, viewport, a `<title>` with the name and place or purpose, a meta description, an inline SVG favicon. One `h1`, headings in order, `header`, `main`, `footer`.
- Contrast at least 4.5:1, also for `--on-main` on `--main` and `--on-accent` on `--accent`. The accent must show up on the main colour. Text 16px or more. Things to tap at least 44px high. Every input has a visible label.
- Grid children get `min-width: 0`. Use `repeat(auto-fit, minmax(min(100%, 18rem), 1fr))`. No fixed heights around text and no `100vw`.
- **Scenes** are drawn for you, in the page's colours. Use one when the place is part of what is sold: somewhere to stay, a farm, a boat trip, a café by the sea. `<div class="scene" data-scene="woods night cabin" aria-label="…"></div>` takes a place (`woods trees hills fields sea lake town`), a time (`day dawn dusk night`) and up to two things (`cabin longhouse stilts house barn shop tent tub bath fire boat lighthouse pots bench logs sheep`). For a headline over a scene: `<section class="hero over"><div class="scene" …></div><div class="wrap"><div><h1>…`. `data-scene="pattern"` draws bold tiles in the site's colours, only for trades that make patterns: textiles, tiles, print, design, children.
- Without photos, use type, drawn SVG shapes, patterns and real data. No grey boxes, no stock-photo links. A crude drawing of a person, animal or product is worse than none.
- Everything works: no dead links, and no address starting with `/`, because the page is opened as a file (the logo links to `#`). A form never says "Request received" or "Thank you": nobody received anything. Write their phone number and email address out as text.
- Hover, focus and error states. Text is visible without JavaScript. Movement only inside `@media (prefers-reduced-motion: no-preference)`.

## Several pages

Do this only if the user asks for more than one page. The header, footer and styles are saved once, then the pages as content only, so a failed step never loses the site. No file may be missing its `path`.

1. **First call: `layout.html` and the home page.** `layout.html` is a complete document as above, with `<!-- page -->` as the only thing inside `<main id="main">`, the kit marker, your colours and the script marker. The menu links to every page the user asked for (`rooms.html`, `our-story.html`), the brand to `index.html`, and the footer has the address, phone, email, minimum stay and closed months. The kit adds the Menu button on phones. Put **all** the user's facts in `facts`, for the whole site. `index.html` is content only: `<!-- title: … | description: … -->`, then its sections. With lodging or anything outdoors, open with `hero over`.
2. **Then one or two pages per call**, content only. The report says which pages are left, and how to write a filter, a price calculator for stays and a story page. Put the fixes for earlier pages into the same call as `edits`.
3. When the report says every page is saved, make one last call with the fixes left. If a call fails, send only what wasn't saved.

Each page gets its own shape and first screen; the home page shows what is sold, with prices, in a `prices` list or `rows`, and leads on to the others. A page with little to say is short. Pages are where invention creeps in: with three facts about a cabin, write three facts, and nothing about beds, kitchens, views, food or family history. Don't put words in the owners' mouths as a quotation.

## Fix, once

From the report: everything under MUST FIX, CLAIMS and SHOULD FIX, and COMMON HABITS unless the user asked for them. From the pictures, if you can see them, the **two or three weakest things**: is it clear in five seconds what this is and what to do? Does the most important thing stand out? Could it be any other business? Is anything cramped, misaligned or floating in empty space? Does the phone version look designed? Rework a weak section instead of nudging its margins.

If you had to save with another tool, run `check_page` afterwards; it finds the same faults. If the page couldn't be checked, or you only have a file tool, reread the code against this page and tell the user it hasn't been checked in a browser.

## Hand over

Four to six lines: the full path (double-clicking it opens it), the idea in a sentence, what you assumed, placeholders to replace, what the form really does, any statement on the page they didn't give you, and anything still wrong or plain, including what the report lists and you didn't fix. Then offer **two specific changes** they might want next, so they can answer in a word. For later changes, send only `edits`. Never say something is saved unless the last report says so.
