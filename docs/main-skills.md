# Main skills

Five larger skills for work people usually pay a professional for. Each is one `SKILL.md` that describes how a good professional works, plus tools that check what a language model can't check by itself: contrast on a web page, a sum over 5,000 rows, the length of a headline. Smaller single-task skills are called **microskills**.

| Skill folder | Connectors | Hands over |
|---|---|---|
| `build-website` | `site-check`, `files` | A finished page, opened and checked in a real browser |
| `deep-research` | `exa`, `files` | A cited report that starts with a recommendation |
| `write-content` | `text-check`, `files` | A piece with a point, edited, with no invented facts |
| `analyze-data` | `data-check`, `files` | A report, charts and an Excel file, with recomputed numbers |
| `plan-campaign` | `campaign-check`, `files` | A dated plan, all the copy in sending order, and pictures |

Give an agent with a main skill `--max-steps 40`. The skills are written to use few steps, because each step is a request to the model: a website should take about three or four. Data analysis and campaigns take more.

## The workbench

The four `-check` connectors are one program, `scripts/workbench.ts`, showing a different set of tools each time. To see all of them:

```bash
node --import tsx scripts/workbench.ts ./sandbox                 # as an MCP server
node --import tsx scripts/workbench.ts ./sandbox --run check_page '{"path":"site/index.html"}'
```

- It reads and writes only inside the folder you give it, and doesn't follow links out of it.
- Tools whose names start with `save_` write files, so they ask you first.
- Pages open in your own Chrome, Edge or Chromium, in the background. A page can't reach the internet: every request is answered from the site's folder or blocked. With `--allow-network` (set for `site-check` and `campaign-check`), Google Fonts are fetched too.
- `save_site` replaces the marker `/* site-kit: look */` in a page with a starting stylesheet and form script (`src/workbench/site-kit.ts`, looks in `site-themes.ts`), so a light model only picks one of nine looks and the parts. Without a look, it picks one from the words on the page, and it adds the Google Fonts link. The result is one ordinary file. The cost is that two businesses in the same trade look related unless you ask for something else.
- A form that sends nothing is connected to the page's email address when `save_site` saves a page made with the kit, and is reported otherwise. The model also lists the facts in your request, and the report names those missing from the page; it only looks for the words, so read the page yourself.
- The kit's script reads the page: it adds a Book button to each price that is also in the form's list, refuses past dates and days written as closed, shows the details back, and keeps Call and the main button in reach on phones. It opens the visitor's email app; nothing is sent by the page itself.
- Sites with several pages are saved in steps: `layout.html` (header, footer, styles) with the home page, then one or two pages per call as content only. `save_site` puts them into the layout, says which pages are missing, and keeps the good files when one can't be used. Editing `layout.html` or `site.css` changes every page.
- For overnight stays the kit's form adds up the price and refuses past dates, closed months, stays that are too short, too many guests and extras that don't go with the choice. It knows nothing about nights already taken. Closed months, like closed days, are read from the page's text in English, or from `data-closed`.
- `data-scene="woods night cabin"` draws a landscape in the site's colours; the words are listed in `src/workbench/site-scenes.ts`. The drawings are recognisable as a set, so two sites that use the same words look related.
- The report lists details that aren't in `facts` (relatives, quotations, measurements, things provided). It catches common inventions, not all of them.
- If the browser isn't found, set `WORKBENCH_BROWSER` to its full path in the connection's environment. Without a browser, websites are saved but not checked, and pictures can't be made.
- Queries are read-only and run on a copy in memory, so your file is never changed. They have no time limit; a careless join of two large tables can run for a long time.

Screenshots reach the model with Anthropic, OpenAI, Google and xAI, if the chosen model can see. Other providers get the written report only.

## How they were tested

Each skill was compared with **the same model without it**, on the same briefs. A separate model judged the two results without knowing which was which. Models: Claude Sonnet for the work, Claude Opus as the judge.

| Skill | Result against the same model without a skill |
|---|---|
| `build-website` | Won 2 of 2, both clearly. That version read four extra files first. The present one-file version was then run on 2 briefs with a smaller model and left no serious faults, and scored the same as it in a blind comparison by one judge (5.8 out of 10 each, 3 briefs, small model). With the starting stylesheet it scored 7.0, winning 2 of 3. The bakery brief, with almost no facts given, came second. Later, a bike shop page by a small Claude model scored 80.3 against 79.9 for a page by Claude Code with Sonnet 5.6, from one blind judge: a tie. For a five-page site the same small model scored 70 against 84 for Claude Code, judged blind on three desktop pages; wording and originality were weaker. The same brief built with Gemini Hydrogen scored 87 against 93 in a separate scoring round; whether that one was blind is not recorded here, so don't compare the two pairs directly. |
| `write-content` | Won 2 of 2, one clearly. Since shortened to one file, not compared again. |
| `plan-campaign` | Lost 5 of 5 in two rounds, then rewritten: won 3 of 3, all slightly. Since folded into one file, not compared again. |
| `analyze-data` | Lost 4 of 5 in two rounds. Rewritten; the new version hasn't been compared yet. |
| `deep-research` | Lost 5 of 5 in two rounds. Rewritten; the new version hasn't been compared yet. |

What the losing versions had in common was paperwork: source ledgers, codes, spreadsheets of copy. It took effort away from the work and cluttered the result.

Read these results with care:
- Each brief was run once per version, so a slight win can be luck.
- For data, the model without the skill could run Python. An agent in Agent Builder can't, so without `data-check` it has to add up rows by reading them.
- Nothing has been run on a non-Claude or a local model, on Windows or on macOS.

## Where the limits come from

Ad lengths, checked in December 2026. Platforms change them, so check again before a large spend.

- Google Ads: [About responsive search ads](https://support.google.com/google-ads/answer/7684791?hl=en) and [Search campaigns specs](https://support.google.com/google-ads/answer/17092074?hl=en).
- Meta: the 125 and 40 characters are where text is usually cut off, not limits ([overview](https://lettercounter.org/blog/facebook-instagram-ads-character-limits/), secondary source).
- LinkedIn: [guide to ad character limits](https://b2linked.com/blog-page/linkedin-ads-character-limits-the-guide-every-advertiser-needs) (secondary source).
- TikTok, X, email and SMS: common figures from secondary sources.

Page checks use [axe-core](https://github.com/dequelabs/axe-core) for accessibility, plus our own measurements. Passing them doesn't make a site good or fully accessible.
