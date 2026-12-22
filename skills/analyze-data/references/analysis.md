# Query patterns and traps

The queries are SQLite. Put table and column names in double quotes and text in single quotes. Dates are text in the form yyyy-mm-dd.

## Patterns

Clean once, use everywhere. Repeat the same `WITH clean AS (…)` at the start of each query, so that all numbers rest on the same rows:

```sql
WITH clean AS (
  SELECT DISTINCT "Order ID" AS id, "Date" AS day, trim(lower("Region")) AS region, "Amount" AS amount
  FROM "sales" WHERE "Order ID" NOT LIKE '%total%'
)
SELECT region, count(*) AS orders, sum(amount) AS revenue,
       round(100.0 * sum(amount) / sum(sum(amount)) OVER (), 1) AS share_pct
FROM clean GROUP BY region ORDER BY revenue DESC
```

- By month: `substr(day, 1, 7)`. By weekday: `strftime('%w', day)` (0 is Sunday).
- Growth: `lag(revenue) OVER (ORDER BY month)`. Same month last year: `lag(revenue, 12)`, only if no month is missing.
- Percentages: write `100.0 *`, because dividing two whole numbers drops the fraction.
- Extra functions: `median(x)`, `percentile(x, 0.9)`, `stddev(x)`.
- Conditional counts: `sum(status = 'refunded')`. Rate: `avg(status = 'refunded')`.
- Running total: `sum(x) OVER (ORDER BY day)`.

**What drove a change in a total** (revenue, orders): total each group in both periods and subtract. Each group's difference is its part of the change, and the parts add up. Then split revenue into orders × average order to see which one moved.

**What drove a change in an average or a rate** (hours per ticket, conversion): the average moves for three reasons. Work them out in this order so that they add up to the whole change:
1. *Extreme cases*: calculate the change with and without them. The difference is their part.
2. *Mix*: on the remaining rows, for each type: (share now − share before) × average before. Add up.
3. *Like-for-like*: for each type: (average now − average before) × share now. Add up.

```sql
WITH t AS (SELECT type, hours_to_resolve AS hours, substr(opened, 1, 7) AS m FROM "tickets" WHERE hours <= 100),
a AS (SELECT type, avg(hours) h, 1.0 * count(*) / (SELECT count(*) FROM t WHERE m = '2026-01') s FROM t WHERE m = '2026-01' GROUP BY 1),
b AS (SELECT type, avg(hours) h, 1.0 * count(*) / (SELECT count(*) FROM t WHERE m = '2026-06') s FROM t WHERE m = '2026-06' GROUP BY 1)
SELECT sum((b.s - a.s) * a.h) AS mix, sum((b.h - a.h) * b.s) AS like_for_like FROM a JOIN b USING (type)
```

**Comparing people or shops fairly**: calculate each one's average per type, then weight all of them with the *same* overall mix. Compare those numbers, not the raw averages.

**Concentration**: rank by value and find how many customers make up 80%.

**Who stays** (members, subscribers, repeat buyers): give the share still there after 3, 6 and 12 months, by plan and by joining period. For each length, count only people who joined long enough ago to have reached it; otherwise recent joiners make things look better or worse than they are. "40% of those who left did so within 90 days" has that fault, because recent joiners can only have left early.

**Did an offer pay?** Estimate how many would have come without it (earlier periods, the trend in full-price sales), compare the money from both groups over the same length of time, and find the number of "would have come anyway" at which the gain is zero.

**Change against last year**: use the same days in both years, and show each group's share of the change.

## Traps

- **Join duplication**: joining orders to order lines repeats the order's amount per line. Add up first, then join.
- **Missing is not zero**: `avg` skips empty values. Is "no value" a zero, or unknown? Report how many.
- **Average of averages**: recompute from the rows, or weight by size.
- **Changing mix**: each group can improve while the total gets worse, because the mix changed. If total and groups disagree, show both.
- **Incomplete periods**: don't compare a half-finished month with a full one. Cut both to the same days.
- **Survivors**: the customer list holds only those who stayed.
- **Tiny bases**: 1 of 2 is not "50% of customers".
- **Many comparisons**: among 20 groups, one will look special by chance.
- **Outliers**: look at the row. Typing error, test order or big client? Decide, say so, and show the result with and without.
- **Percent and percentage points**: from 10% to 12% is 2 points, or 20%.
- **Codes that look like numbers**: never add up IDs, postcodes or years.

## Is a difference real?

A rough test for two rates: the margin of each is about 1/√n (n=100: ±10 points, n=1,000: ±3). If the ranges overlap a lot, call it "no clear difference".
