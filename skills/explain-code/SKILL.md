---
name: explain-code
description: Explain what a source file or code snippet does, in plain language, from the overview down to the tricky parts, and point out likely bugs. Use when the user asks what code does, how it works, or to review or walk through a file.
---

# Explain code

## 1. Read it
Use the pasted code, or read the file with `read_text_file`. If the file imports other local files that matter, read at most 3 of them and say which.

## 2. Explain, top down
1. **Purpose**: one or two sentences on what it's for and who calls it.
2. **How it works**: the main steps in order, naming the functions involved. Use a numbered list.
3. **Tricky parts**: anything non-obvious (concurrency, regexes, clever one-liners, side effects), quoting the line.
4. **Possible problems**: real bugs or risks you can point to in the code, each with the line and why. Say "none found" rather than inventing any.

Match the user's level: if they say they're new to the language, explain terms briefly. Quote code exactly; don't paraphrase it inside backticks. Don't rewrite the file unless asked.
