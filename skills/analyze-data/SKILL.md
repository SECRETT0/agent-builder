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

- Start simple: overall, then over time, then by each group that matters.
- Compare: a number means little without last year, the average, the target or the other groups.
- Use rates as well as counts, and always state out of how many. Treat groups under about 30 rows as anecdotes and say so.
- Use the median when a few large values pull the average. Say which you used.
- For a change, find out **what drove it**: which groups account for how much of the difference, and whether it is volume, price or mix.
- Try to break your main finding: leave out the largest item, use another period, split by one more group. If it falls apart, that is the finding.
- Data like this shows that things go together, not that one causes the other. Say "went with", and name another possible explanation.

## 5. Write it up

Write `report.md` following `templates/report.md`: the answer first, then at most five findings in order of importance, each a sentence with a number, what it means, and what to do about it. Round for people (about 3 figures), in line with the table below it.

End with the **Figures** table. One row for every number in the text: an ID, the value as written, and in backticks the one query that returns it. This lets anyone check you, and lets the tool do so.

**Charts**: one per finding that is easier seen than read, usually one to three. `save_chart` draws them: `bar` to compare groups (sorted), `line` for change over time. The title states the finding; the subtitle gives measure, unit and period. For a line, make sure the query returns every period, also the empty ones.

**Excel**: if the user works in spreadsheets, save the result tables with `save_workbook`: a cleaned table and one sheet per summary. Never overwrite the user's file.

## 6. Check

1. Run `check_figures` on the report. Fix every mismatch, and add a query for every number that has none.
2. Do the breakdowns add up to the control totals?
3. Sanity: is any number surprising? Surprising means probably wrong, so look at the rows behind it before you believe it.
4. Reread the answer: does it say more than the data shows?

## 7. Hand over

The answer in two or three sentences, the most important caveat about the data, what you cleaned (in one line), and where the files are. Mention a follow-up only if it would change the decision.
