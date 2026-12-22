---
name: analyze-data
description: Analyse spreadsheets and data files (CSV, Excel, JSON) - clean them, answer questions, find what matters, and deliver a short report, charts and an Excel file in which every number can be recomputed. Use whenever the user has a data file or asks about totals, trends, comparisons, averages or "what does this data say".
metadata:
  kind: main
---

# Analyse data

Language models are bad at arithmetic and good at sounding sure. So one rule stands above the others: **every number comes from a query, never from your head**, not even a percentage or a difference. The second danger is a right sum on wrong data, which is why you check the data before you use it.

Tools may appear with a prefix, for example `workbench__query_data`. Read this skill's extra files with `read_skill_file`. If you have no tool that can compute (`query_data`, SQL, Python), say so and stop.

## 1. Know the question

Write down what the user will decide with this, and what a useful answer would look like. If they only said "analyse this", profile the data first, then choose the two or three questions this data can answer that someone in their position would act on.

Define the measures in words before calculating: revenue with or without refunds? customers or orders? which period? If the answer changes with the definition, tell the user which one you used.

## 2. Look before you calculate

Run `profile_data` on all the files. Then look at 10 real rows with `query_data`. Answer in writing:

- **What is one row?** An order, a line of an order, a customer, a day? Most wrong totals come from getting this wrong.
- **What does the "Check before analysing" list say?** Decide on each item: duplicates, total lines, missing values, spellings, odd dates, extreme values, half-finished months, mixed currencies.
- **What's not in here?** Who or what never made it into the file?

Fix problems inside your queries, not in the user's file. Keep a list: what you excluded or merged, how many rows, and why. If a decision could change the answer and you can't tell which is right, run it both ways and report the difference.

## 3. Set control totals

Before splitting anything, get the overall row count and total after cleaning. Every later breakdown must add up to these. When you join tables, count rows before and after: if the number grew, the join is duplicating.

## 4. Analyse

Read `references/analysis.md` for query patterns and traps. In general:

- **Always show the main measure over time**, month by month, even if nobody asked. It is what the reader expects first, and it shows jumps and gaps that totals hide.
- Compare: a number means little without last year, the average, the target or the other groups.
- **Explain changes in amounts, not in words.** When something rose or fell, split the change into its causes so that the parts add up to the whole: the mix changed (+7.9), a few extreme cases (+4.2), like-for-like got better (-1.4). "Mainly because of X" without its share isn't an explanation. The recipe is in the reference file.
- **Before judging people, shops or products, make them comparable**: same type of work, extreme cases taken out, and each one's own trend over time. Then answer directly: is anyone different, and by how much?
- Check whether the side measures moved too (quality, satisfaction, refunds), inside each group and not only overall.
- Use rates as well as counts, and say out of how many. Treat groups under about 30 rows as anecdotes.
- Use the median when a few large values pull the average. Say which you used.
- Put a yearly price on a problem if you can: "at this rate, about £8,000 a year".
- Try to break your main finding: leave out the largest item, use another period, split by one more group. If it falls apart, that is the finding.
- Data like this shows that things go together, not that one causes the other. Say "went with", and name another possible explanation.

**Then go one step past the question, to the decision.** The reader will choose something, so work out what the choice turns on:
- What would have happened anyway? Compare with that, not with nothing.
- Where is the break-even: how many, at what margin, for how long? Show a small table of how the answer changes with the assumption you're least sure of.
- What can't the file show (costs, reasons, who is missing) that could overturn the advice?

## 5. Write it up

Write for the person who has to decide, not for another analyst. `report.md` follows `templates/report.md`: the answer first, then at most five findings in order of importance. Each is a sentence with a number, then what it means, what drove it and what to do. Tables where the reader will compare figures. No SQL, file names or column names in the text. Round for people (about 3 figures) and the same way throughout. If you left rows out of a figure, say so beside it. If they need to look at particular rows, list those in the report.

If the reader has to convince someone else, add the one or two sentences they can say to that person.

**Charts**: the question they asked, over time, split by the groups they asked about; and the most urgent finding. Usually two. `save_chart` draws them: `line` for change over time, with one line per group (up to 4), `bar` to compare groups, sorted. The title states the finding; the subtitle gives measure, unit and period. Make sure the query returns every period, also the empty ones.

**Excel**, if asked for or if the user works in spreadsheets: `save_workbook` with one sheet per summary, first the one that answers the question, last the cleaned rows. Name columns for a reader ("Paid revenue", not `rev_paid`), and set `currency`, `money`, `percent` and `total`. Percentages are numbers like 14.1. Columns must agree with each other: revenue divided by orders must give the average shown. If the decision rests on an assumption, add a `calculator` sheet so they can change it. Never overwrite the user's file.

## 6. Check

1. Save the evidence as `working/figures.md`, following `templates/figures.md`: one row for every number the answer and findings rest on, with the query that returns it. Run `check_figures`, and fix every mismatch. This file is for you; don't refer the reader to it.
2. Do the breakdowns add up to the control totals?
3. Is any number surprising? Surprising means probably wrong, so look at the rows behind it before you believe it.
4. Reread the answer: does it say more than the data shows?

## 7. Hand over

The answer in two or three sentences, the most important caveat about the data, what you cleaned (in one line), and where the report and the Excel file are.
