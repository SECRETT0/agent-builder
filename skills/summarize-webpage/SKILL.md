---
name: summarize-webpage
description: Summarize the content of a web page or saved HTML/text file into a short brief with key points. Use when the user asks for a summary, TL;DR or key takeaways of a page.
---

# Summarize a web page

## 1. Get the content
- If the user pasted the page text, use it.
- If you have a tool that fetches URLs, fetch the page.
- If you have filesystem tools, the page may be saved as a file. List the allowed directory and read the file the user names.
- If none of these work, say exactly what you need (paste the text, or save the page into the `sandbox/` folder) and stop. Do not summarize from memory or guess what a URL contains.

## 2. Write the brief
Use the template in `templates/brief.md` (read it with `read_skill_file`). Rules:
- Lead with one sentence that says what the page is and its main claim.
- 3 to 6 key points, each one line, in the page's own order.
- Quote numbers, dates and names exactly as written on the page.
- Add a "Caveats" line only if the page is opinion, marketing, or makes claims it does not support.
- Keep it under 200 words unless the user asks for more.

## 3. Save it, if asked
If the user asks to save the summary and you have a write tool, write it to `summaries/<short-slug>.md` inside the allowed directory. Saving needs the user's approval in the chat; if they deny it, show the summary in chat instead.
