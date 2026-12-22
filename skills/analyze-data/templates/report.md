# <The main finding, as a sentence>

**Question:** …  **Data:** file, what one row is, period, rows used of rows supplied

## Answer
Two or three sentences with the numbers that matter and what to do.

## Findings
### 1. <Finding as a sentence with its number>
What it means, compared with what. What drove it. How sure.

![<finding>](chart-1.svg)

## What I cleaned or left out
- 12 duplicate rows removed (same order ID and all other fields)

## Limits
- What this data can't tell you

## Figures
| ID | Value | Query |
|---|---|---|
| F1 | 12,345 | `SELECT sum("Amount") FROM "sales" WHERE "Region" IS NOT NULL` |
