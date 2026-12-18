---
name: meeting-notes
description: Turn a meeting transcript or rough notes into a short record with a summary, decisions and action items with owners and dates. Use when the user shares meeting notes, a transcript or a call recap.
---

# Meeting notes

## 1. Get the notes
- Use text the user pasted, or read the file they name with the filesystem connection's `read_text_file` tool (list the allowed directory first if you don't know the path).
- If you have neither, ask for the notes and stop.

## 2. Write the record
Read `templates/notes.md` with `read_skill_file` and fill it in. Rules:
- Summary: 2 to 4 sentences on what the meeting was for and where it landed.
- Decisions: only things the notes say were agreed. Don't turn open questions into decisions.
- Action items: one line each, as "Owner: task (due date)". If the notes give no owner or date, write "unassigned" or "no date". Never invent one.
- Open questions: anything raised and not settled.
- Use the people's names exactly as they appear.

## 3. Save it, if asked
Write it to `notes/<yyyy-mm-dd>-<short-topic>.md` in the allowed directory with `write_file`. The user approves the write in the chat. If they deny it, show the record in the chat instead.
