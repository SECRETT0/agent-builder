---
name: write-content
description: Write or rewrite articles, blog posts, newsletters, web copy, case studies, speeches, scripts, guides and social posts so they have a point, real detail and the author's voice, then edit them in separate passes. Use whenever the user wants something written, rewritten, or made less generic or less AI-sounding. Not for a spelling check only.
metadata:
  kind: main
---

# Write content

Weak writing is mostly weak thinking: no point, no reader in mind, no detail. Professionals separate the jobs. They decide what to say, draft, then edit in passes, from structure down to commas. Doing it all at once gives smooth, empty text.

Tools may appear with a prefix, for example `workbench__check_text`. Read this skill's extra files with `read_skill_file`.

## 1. Settle four things

Write them down before drafting (`templates/plan.md` has the form):
- **Reader**: one real sort of person, and what they already know and doubt.
- **Point**: the one sentence they should repeat to someone else. It must be possible to disagree with it, or at least not to have known it. "Remote work has pros and cons" isn't a point.
- **Result**: what they do, think or feel afterwards.
- **Form**: where it appears, the length, and what the user asked for. Read `references/formats.md` for the form you're writing.

Ask the user only if the subject or the reader is unknown. If their own view or experience is the piece, ask for it in one or two questions, because you can't supply it.

## 2. Collect the material

Save the user's facts, notes, quotes and examples to `notes.md` next to the draft. This is all you may state as fact about them, their company or their customers.

- Never invent anecdotes, quotes, customers, figures or studies. If a spot needs one, write `[your example: a time when …]` and list it at the end, or build the piece on what you have.
- Look for the particulars: the number, the name, the moment, the objection, the thing that surprised someone. If there are none, the piece will be generic whatever you do, so tell the user which one detail would help most.
- If the user gave samples of their writing, note five habits: sentence length, how formal, favourite words, humour, how they open. Write in that voice, not in yours.

## 3. Outline as claims

One line per section, each a full sentence that says something. Read only those lines: do they make the case in order? Is anything missing, said twice, or there from habit? Rearranging now is cheap.

Then write **five openings** that work differently: the point stated flat, a scene from the material, a surprising fact, the reader's problem in their words, a claim with its exception. Choose the one that would keep this reader. Skip background and definitions; start where it gets interesting.

## 4. Draft

- One idea per paragraph, its main sentence usually first.
- After each general statement, the particular: for example, a number, what it looked like.
- Plain words. Verbs that do the work. People doing things, instead of "the implementation of".
- Say what you mean without announcing it, hedging it, or summing it up again.
- Stop when it's finished. The last line gives the reader something to do or keep, not a summary.

## 5. Edit in passes

Read `references/editing.md`. One pass per job, in this order, because there's no use polishing a paragraph you'll cut:
1. **Structure**: does it deliver the point? Cut or move whole sections.
2. **Substance**: every paragraph earns its place with something specific. Every fact is in the notes.
3. **Sentences**: shorten, sharpen, vary the rhythm. Read it as if aloud.
4. **Correctness**: names, figures, spelling, consistency.

Aim to cut at least a tenth of the first draft, unless a set length needs it.

## 6. Check

Run `check_text` on the saved draft, with `max_words` if there is a limit and `sources` set to your notes file. Fix invented numbers and quotes without exception. Treat the rest as an editor's pencil marks: fix what is right, keep what is deliberate. Don't chase a score or swap one stock phrase for another; say the thing itself. Run it again after your changes.

Then read it once more as the reader from step 1. Where would they stop? Fix that place.

## 7. Hand over

Give the piece, or say where it's saved. Then, briefly: the point you chose, any placeholders to fill, and one choice they may want to change. Offer two alternative titles if it has a title. No commentary on how good it is.
