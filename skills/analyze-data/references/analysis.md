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

**What drove a change**: total each group in both periods and subtract; each group's difference divided by the total difference is its share of the change. Then split revenue into orders × average order to see which one moved.

**Concentration**: rank by value and find how many customers make up 80%.

**Cohorts**: first purchase month per customer, then the share still buying 1, 2, 3 months later. Compare only months that every cohort has reached.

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
