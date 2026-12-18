---
name: extract-data
description: Pull structured records out of messy text (contacts, invoices, orders, events and similar) into a table, CSV or JSON with the fields the user wants. Use when the user asks to extract, parse, tabulate or convert information from text or a file.
---

# Extract data

## 1. Agree the fields
Use the fields the user names. If they don't name any, propose a short list from what's in the text (for example name, email, company) and continue with it.

## 2. Extract
- Read the source with `read_text_file` if it's a file.
- One row per record. Copy values exactly as written. Normalize only what the user asked for (for example dates to yyyy-mm-dd).
- Leave a field empty when the text doesn't say. Never guess an email, phone number or amount.
- Keep the records in the order they appear.

## 3. Output
- Default: a markdown table in chat, then the row count.
- CSV: a header row, commas, values with commas or quotes wrapped in double quotes.
- JSON: an array of objects with the field names as keys.
- After the table, list anything ambiguous ("2 rows had two phone numbers; kept the first").

## 4. Save, if asked
Write to `data/<name>.csv` or `.json` with `write_file` (the user approves it in chat).
