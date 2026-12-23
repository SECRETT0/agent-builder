---
name: analyze-data
description: Analyse spreadsheets and data files (CSV, Excel, JSON) - clean them, answer questions, find what matters, and deliver a short report, charts and an Excel file in which every number can be recomputed. Use whenever the user has a data file or asks about totals, trends, comparisons, averages or "what does this data say".
metadata:
  kind: main
---

# Analyse data

Language models are bad at arithmetic and good at sounding sure. So one rule stands above the others: **every number comes from a query, never from your head**, not even a percentage or a difference. The second danger is a right sum on wrong data, which is why you check the data before you use it.

Tools may have a prefix, such as `data_check__query_data`. **Work in about eight steps**, each one request to the model: look at the data; two rounds of queries, all of a round side by side; charts and Excel file together with `working/figures.md`; the report; one check. The user is waiting and may have only 20 requests a day. If you have no tool that can compute (`query_data`, SQL, Python), say so and stop.

## 1. Know the question

Write down what the user will decide with this, and what a useful answer would look like. If they only said "analyse this", profile the data first, then choose the two or three questions this data can answer that someone in their position would act on.

Define the measures in words before calculating: revenue with or without refunds? customers or orders? which period? If the answer changes with the definition, tell the user which one you used.

## 2. Look before you calculate

Your first step is `profile_data` on all the files, together with a `query_data` for 10 real rows. Settle for yourself:

- **What is one row?** An order, a line of an order, a customer, a day? Most wrong totals come from getting this wrong.
- **What does the "Check before analysing" list say?** Decide on each item: duplicates, total lines, missing values, spellings, odd dates, extreme values, half-finished months, mixed currencies.
- **What's not in here?** Who or what never made it into the file?

Fix problems inside your queries, not in the user's file. Keep a list: what you excluded or merged, how many rows, and why. If a decision could change the answer and you can't tell which is right, run it both ways and report the difference.

## 3. Set control totals

Before splitting anything, get the overall row count and total after cleaning. Every later breakdown must add up to these. When you join tables, count rows before and after: if the number grew, the join is duplicating.

## 4. Analyse

- **Always show the main measure over time**, month by month, even if nobody asked. It is what the reader expects first, and it shows jumps and gaps that totals hide.
- Compare: a number means little without last year, the average, the target or the other groups.
- **Explain changes in amounts, not in words.** When something rose or fell, split the change into its causes so that the parts add up to the whole: the mix changed (+7.9), a few extreme cases (+4.2), like-for-like got better (-1.4). "Mainly because of X" without its share isn't an explanation. If a split depends on the method, use one and keep the technicality out of the report.
- **Before judging people, shops or products, make them comparable**: same type of work, extreme cases taken out, and each one's own trend over time. Then answer directly: is anyone different, and by how much?
- **Did it work?** People who chose something (a club, a course, a discount) differed before they started. Compare the change since then, not the level now, among people who started at about the same place and are alike in the other things that matter (attendance, age, size). Report that figure, not the raw gap.
- Check whether the side measures moved too (quality, satisfaction, refunds), inside each group and not only overall.
- **Before you call one group best**, query for each: the total, the share of the whole, every month, orders, the average order, and what came back (refunds, cancellations). The biggest is not always the one to push. "Consistent", "steady" and "strong growth" are claims about every single month, so read the months first.
- Use rates as well as counts, and say out of how many. Treat groups under about 30 rows as anecdotes. Where chance could reverse the answer, say so as a range people can picture: "anywhere from B £500 ahead to A £1,400 ahead".
- **Look at everyone and everything over time**, not only the one the user suspects: each driver, van, shop, item. What changed, since what date, and what it costs is often the real finding, and then it stands second in the report, right after the answer.
- Once a row is out (a wholesale order, a typing error, a sale weekend), it's out of every figure: averages, profit, the headline. Compare normal weeks with normal weeks.
- If something got better or worse, give the overall figure before and after first, then the groups.
- Use the median when a few large values pull the average. Say which you used.
- Put a yearly price on a problem if you can: "at this rate, about £8,000 a year".
- Try to break your main finding: leave out the largest item, use another period, split by one more group. If it falls apart, that is the finding.
- Data like this shows that things go together, not that one causes the other. Say "went with", and name another possible explanation.

**Queries** are SQLite: names in double quotes, text in single quotes, dates as yyyy-mm-dd text. Start each one with the same cleaned rows, so that all numbers rest on the same data:

```sql
WITH clean AS (SELECT DISTINCT "Order ID" id, "Date" day, trim(lower("Region")) region, "Amount" amount FROM "sales" WHERE "Status" = 'paid')
SELECT region, count(*) orders, sum(amount) revenue, round(100.0 * sum(amount) / sum(sum(amount)) OVER (), 1) share_pct
FROM clean GROUP BY 1 ORDER BY revenue DESC
```

- Month: `substr(day, 1, 7)`. Rate: `100.0 * avg(status = 'refunded')`. Also `median(x)`, `percentile(x, 0.9)`.
- **Why a total changed**: each group's change is its part; the parts add up. Then orders × average order.
- **Why an average changed**: take extreme rows out first (their part is the change with them minus the change without). On the rest, *mix* = sum over types of (share now − share before) × average before, and *like for like* = sum of (average now − average before) × share now.
- **Comparing people fairly**: each one's average per type, weighted with the same overall mix for all.
- **More staff, or better hours?** First what one person gets through in an hour when there is a queue: median of (done ÷ staff) over the full hours. Then for each hour: staff × that rate against demand. Test every option with it: people moved from quiet hours (cost nothing), cover for the worst hours only, a full post. Set the whole cost against the whole week's gain, and never apply a busy hour's loss rate to a quiet hour.
- **Who stays**: the share still there after 3, 6 and 12 months, by plan and joining period, counting only people who joined long enough ago to have reached that point.
- **Against last year**: the same days in both years. Never a half-finished month against a full one.
- Two rates differ for real only if the gap is well over about 1/√n of each (100 rows: ±10 points).

**Then go one step past the question, to the decision.** The reader will choose something, so work out what the choice turns on, and give the line at which they should stop or change course in units they see every day ("under 40 covers a night, go back"):
- What would have happened anyway? Compare with that, not with nothing.
- Where is the break-even: how many, at what margin, for how long? Show a small table of how the answer changes with the assumption you're least sure of.
- **Advise only what the data has seen.** A plan nobody has tried yet (another price, another offer length) is a trial: say so, say what would count as success, and show the case in which it loses. Don't suggest a trial of the option your own figures say is worse.
- What can't the file show (costs, reasons, who is missing) that could overturn the advice?

## 5. Write it up

Write for the person who has to decide, not for another analyst. One finished document that can be forwarded or printed: `save_report` makes a PDF from your Markdown, with the charts in it (`![what it shows](chart.svg)`). Without it, save `report.md`. It has the main finding as its title, then the answer with one ranked list of what to do, at most five findings in order of importance, the decision table, what you cleaned or left out, and what the data can't say. Each finding is a sentence with a number, then what it means, what drove it and what to do. One page if it answers one question, two at most: `save_report` tells you the pages. If the user asked why something changed, the split (more customers +£12,000, higher prices +£9,000, two weeks closed −£7,000) belongs in the report; other workings go in the Excel file or nowhere. A table the reader has to have explained to them goes out. No SQL, file names or column names in the text. Totals and counts that come straight from the data are exact (£4,015, not £4,020). Estimates, averages and effects are round, with "about", and in one unit the reader thinks in, usually a week: "about £150 a week", not £21.81 a day. Rates have one decimal at most. "Most", "half" and "twice" are figures too, and need a query. Any two figures the reader might subtract must give the difference you state. If you left rows out of a figure, say so beside it. If they need to look at particular rows, list those in the report.

If the reader has to convince someone else, add the one or two sentences they can say to that person.

**Charts**: the question they asked, over time, split by the groups they asked about; and the most urgent finding. If a plain comparison misled them, draw the misleading bars beside the fair ones (groups side by side: one number column per group): that settles the argument at a glance. Usually two. On a line, mark what happened when (`marks`): the price change, the weeks the road was closed. `save_chart` draws them: `line` for change over time, with one line per group (up to 4), `bar` to compare groups, sorted. The title states the finding; the subtitle gives measure, unit and period. Make sure the query returns every period, also the empty ones.

**Excel**, if asked for or if the user works in spreadsheets: `save_workbook` with one sheet per summary, first the one that answers the question, last the cleaned rows. Name columns for a reader ("Paid revenue", not `rev_paid`), and set `currency`, `money`, `percent` and `total`. Percentages are numbers like 14.1. Columns must agree with each other: revenue divided by orders must give the average shown. If the decision rests on an assumption, add a `calculator` sheet so they can change it. Never overwrite the user's file.

## 6. Check

1. Save the evidence as `working/figures.md`, a table with the columns `ID | Value | Query` (`| F1 | £12,345 | `, then the query in backticks): one row for every number the answer and findings rest on. Run `check_figures`, and fix every mismatch. This file is for you; don't refer the reader to it.
2. Do the breakdowns add up to the control totals?
3. Do the period edges hold: is the last day included, and did you count "after 2 months" the same way throughout?
4. Is any number surprising? Surprising means probably wrong, so look at the rows behind it before you believe it.
5. Reread the answer: does it say more than the data shows? Would the reader understand every line without you there?

## 7. Hand over

The answer in two or three sentences, the most important caveat about the data, what you cleaned (in one line), and where the report and the Excel file are.
