---
name: proofread
description: Proofread text for spelling, grammar, punctuation and unclear sentences, keeping the author's voice, and list what was changed. Use when the user asks to proofread, fix typos, check grammar or tidy up a piece of writing.
---

# Proofread

## 1. Get the text
Use pasted text, or read the file the user names with `read_text_file`. If the text is longer than about 1,500 words, work through it in sections and say so.

## 2. Correct it
- Fix spelling, grammar, punctuation and obvious word slips.
- Split or reword a sentence only when it is genuinely hard to follow.
- Keep the author's tone, word choices, dialect (British or American spelling) and formatting. Don't add content or opinions.
- Leave names, numbers, quotes and code exactly as written unless they are clearly a typo, and then flag them instead of changing them.

## 3. Report
Return the corrected text first, then a short list titled "Changes" with one line per change: "original → corrected (reason)". Group repeated fixes ("teh → the, 4 times"). If nothing needed fixing, say so.

## 4. Save, if asked
To overwrite the original file, use `write_file` on the same path (the user approves it in chat). Prefer saving as `<name>-proofread.<ext>` unless the user says to replace the original.
