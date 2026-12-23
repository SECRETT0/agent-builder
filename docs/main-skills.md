# Main skills

Five larger skills for work people usually pay a professional for. Each is one `SKILL.md` that describes how a good professional works, plus tools that check what a language model can't check by itself: contrast on a web page, a sum over 5,000 rows, the length of a headline. Smaller single-task skills are called **microskills**.

| Skill folder | Connectors | Hands over |
|---|---|---|
| `build-website` | `site-check`, `files` | A finished page, opened and checked in a real browser |
| `deep-research` | `exa`, `files`, and `report-maker` for a PDF | A cited report that starts with a recommendation |
| `write-content` | `text-check`, `files` | A piece with a point, edited, with no invented facts |
| `analyze-data` | `data-check`, `files` | A report, charts and an Excel file, with recomputed numbers |
| `plan-campaign` | `campaign-check`, `files` | A dated plan, all the copy in sending order, and pictures |

Give an agent with a main skill `--max-steps 40`. The skills are written to use few steps, because each step is a request to the model: a website should take about three or four. Data analysis, research and campaigns take around ten.

## The workbench

The four `-check` connectors and `report-maker` are one program, `scripts/workbench.ts`, showing a different set of tools each time. To see all of them:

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
- `save_report` turns Markdown into one A4 PDF with its tables, charts and pictures, lists the links for print, and has a large-type option. Without a browser it saves a web page to print instead. It knows the common parts of Markdown only.
- Queries are read-only and run on a copy in memory, so your file is never changed. They have no time limit; a careless join of two large tables can run for a long time.

Screenshots reach the model with Anthropic, OpenAI, Google and xAI, if the chosen model can see. Other providers get the written report only.

## How they were tested

Each skill was compared with **the same model without it**, on the same briefs, in December 2026. Two separate judges scored every pair out of 100 without knowing which was which, with the sides swapped between them. The briefs were new, realistic and had traps in them: duplicated rows, a date on the wrong weekday, a claim that isn't true. "Large" is Claude Sonnet 5.6, "small" is Claude Haiku 5.5. The figures are averages over the briefs the skill wasn't adjusted to, unless it says otherwise.

| Skill | Small model: with / without | Large model: with / without | In short |
|---|---|---|---|
| `build-website` | 82 / 67 (1 brief) | 84 / 79 (2) | Better on both |
| `plan-campaign` | 79 / 61 (1) | 84 / 82 (2) | Much better on the small one, level on the large one |
| `analyze-data` | 76 / 63 (4) | 87 / 88 (4) | Better on all four briefs with the small one, level on the large one |
| `deep-research` | 78 / 75 (2) | 81 / 83 (4) | About level on both |
| `write-content` | 64 / 62 (2) | 84 / 84 (2) | About level on both. Including two briefs it was adjusted to: 71 / 67 on the small one |

A difference of 2 is nothing, and on one or two briefs even 5 can be luck.

Requests to the model per job, as the test runs counted them, including two or three for reading the instructions: writing 5 to 7, websites 6 for one page and up to 19 for four, campaigns 7 to 13, research 8 to 13 (up to 23 when pages wouldn't load), data 7 to 15.

What the rounds taught us:
- **Tools helped more than advice.** The large gains came with things a model can't do in its head: a page kit, a report made into one PDF, queries, a check for odd days in a file.
- **Long instructions did harm.** The writing skill lost on the small model until it was cut to half its length.
- The large model already does careful research and analysis by itself. There the skill mainly keeps the number of requests down and the result in one document.

Read these results with care:
- Each brief was run once per version, and the judges are Claude models too.
- The model without the skill could run Python and make its own PDFs. An agent in Agent Builder can't, so in practice the gap should be wider, above all for data.
- After the last scores, small faults were fixed that the judges had found: the Call button on phones, dates on charts, and a rule for notices. Those fixes have tests or are one line of text, but weren't scored.
- Nothing has been scored on a Gemini or a local model in these rounds, or on Windows or macOS.
- An earlier five-page site, built with a small Claude model, scored 70 against 84 for one by Claude Code. The skill has changed a lot since; that comparison hasn't been repeated.

## Where the limits come from

Ad lengths, checked in December 2026. Platforms change them, so check again before a large spend.

- Google Ads: [About responsive search ads](https://support.google.com/google-ads/answer/7684791?hl=en) and [Search campaigns specs](https://support.google.com/google-ads/answer/17092074?hl=en).
- Meta: the 125 and 40 characters are where text is usually cut off, not limits ([overview](https://lettercounter.org/blog/facebook-instagram-ads-character-limits/), secondary source).
- LinkedIn: [guide to ad character limits](https://b2linked.com/blog-page/linkedin-ads-character-limits-the-guide-every-advertiser-needs) (secondary source).
- TikTok, X, email and SMS: common figures from secondary sources.

Page checks use [axe-core](https://github.com/dequelabs/axe-core) for accessibility, plus our own measurements. Passing them doesn't make a site good or fully accessible.
