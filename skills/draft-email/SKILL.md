---
name: draft-email
description: Draft a clear email from a few bullet points or a rough message, with a subject line and the tone the user asks for. Use when the user asks to write, draft or reply to an email or message.
---

# Draft an email

## 1. Check what you have
You need: who it's to, what it should achieve, and the key facts. If the purpose or recipient is missing, ask one short question. Don't invent facts, dates, prices or promises the user didn't give.

## 2. Write it
Use `templates/email.md` (read it with `read_skill_file`).
- Subject: specific, under 8 words.
- First line says why you're writing. Put the request or answer before the background.
- Short paragraphs. Use a list only for 3 or more parallel items.
- Match the requested tone; default to friendly and plain. No filler such as "I hope this email finds you well".
- End with a clear next step and the user's name if you know it, otherwise "[Your name]".

## 3. Offer one alternative
If the tone is uncertain (for example a complaint or a "no"), add a second, shorter version below a line.

You don't send email. If the user wants it saved, write it to `drafts/<short-subject>.md` with `write_file`.
