---
name: write-content
description: Write or rewrite articles, blog posts, newsletters, web copy, case studies, speeches, scripts, guides and social posts so they have a point, real detail and the author's voice, then edit them in separate passes. Use whenever the user wants something written, rewritten, or made less generic or less AI-sounding. Not for a spelling check only.
metadata:
  kind: main
---

# Write content

Weak writing is mostly weak thinking: no point, no reader in mind, no detail. Decide what to say, draft, then edit in passes. Do the deciding quickly and to yourself; the user should see the piece, not your notes. If they gave you files, read them all in one step. If you can save files, save the finished piece in one; otherwise give it in the chat.

## 1. Decide

- **Reader**: one real sort of person, what they already know and doubt.
- **Point**: the one sentence they should repeat to someone else. It must be possible to disagree with it, or at least not to have known it. "Remote work has pros and cons" isn't a point.
- **Material**: the user's facts, quotes and examples are all you may state as fact about them, their company or their customers. **Never invent anecdotes, quotes, customers, figures or studies.** If a spot needs one, write `[your example: a time when …]`, or build the piece on what there is. That covers small ones too: how people felt, or that nothing else happened since. Look for the particulars: the number, the name, the moment, the thing that surprised someone.
- **Voice**: with samples, the piece must sound like the person who wrote them, not like a tidier relative. Copy how long their sentences are, how they open, how they joke. Pick their two or three best lines, the ones nobody else would write, and use them nearly word for word, with customers' names out. A rewrite that is correct but flatter than their own emails has failed. Without samples, write as someone who knows the work would talk.

Ask only if the subject or reader is unknown, or if their own experience is the piece and they gave none.

**Outline as claims**: one full sentence per section that says something. Read only those lines. Do they make the case in order? Is anything there from habit?

**Opening**: try a few that work differently: the point stated flat, a scene from the material, a surprising fact, the reader's problem in their words. Use the one that would keep this reader. Skip background and definitions.

## 2. Draft

- One idea per paragraph, its main sentence usually first. After each general statement, the particular.
- Plain words. Verbs that do the work. People doing things, instead of "the implementation of".
- **Save the best line for the end** and stop there. Never a paragraph that says again what the piece just said.
- **Give a limit once, in half a sentence, and move on.** "Down by about a fifth, partly because the shop opened later" is honest. "He asked us to be careful", "we can't say how much", "every business is different" show the reader your notes. The full doubt belongs in your message to the user.
- The headline carries what changed for the reader, not the trouble on the way.

What each form needs (the user's own instructions win):
- **Article, blog post** (600 to 1,500 words): the title makes a promise the piece keeps; the point within 100 words; subheadings are statements; answer the strongest objection.
- **Newsletter** (200 to 600): one main item, written to one person, one link that matters. Subject about 50 characters.
- **Web copy** (as short as possible): what it is and for whom, what changes for the reader, how it works, what it costs, what to do. An About page is a person speaking: who they are in the first line, who will turn up, how they behave, what they won't do, and how to reach them.
- **Case study** (400 to 900): the customer is the main character. Open on the worst moment of the old way, in their words. A small box of facts (who, since when, before, now). What was done, what was hard and who solved it, what changed with figures and period. Two or three things the reader can copy, headed by the detail from the story ("Ask the night shift first"). Close on their shortest, strongest quote, then the offer.
- **Guide**: what they'll have at the end, what they need, numbered steps with one action each, what they should see, the usual mistake at the step where it happens.
- **Speech** (about 130 words a minute): short sentences, concrete images, repetition allowed, no list of thanks at the start. Numbers people can hear: "nearly half".
- **Social post**: the first line must stand alone. One useful idea, given in the post itself. Few or no hashtags.
- **Report, memo**: conclusion and request at the top, then reasons, risks, options turned down.
- **Press release** (300 to 500): the news in the first sentence, details in falling importance, a quote that says what a fact can't.

## 3. Edit, one job at a time

1. **Structure**: is the best material buried? Does the piece really start in its second paragraph? Do two sections make the same point? Cut and move.
2. **Substance**: what does the reader have after each paragraph that they didn't before? Could this sentence appear in any article on the subject? Then replace it with something only this author could say.
3. **Sentences**: shorten, vary the length. Cut warm-ups ("It's worth noting"), reflex threes ("fast, simple and secure"), "not just X, it's Y", questions you answer yourself, and hedges, except where the doubt is real; then say exactly what is uncertain. Go easy on dashes, bold and bullets. "We are committed to quality service" says nothing; "we answer the phone within three rings" does.
4. **Correctness**: names, figures, dates and links as in the material.

Aim to cut a tenth of the draft, unless a set length needs it. When you rewrite someone's text, keep every fact and opinion and their odd but clear phrasing; say so if you removed something.

## 4. Check once

If you have `check_text` (it may have a prefix), run it on the saved file, with `max_words` if there's a limit and `sources` set to the user's files. Fix invented numbers and quotes without exception. Treat the rest as pencil marks: fix what's right, keep what's deliberate, and don't chase a score. Then read it once more as the reader. Where would they stop? Fix that place.

## 5. Hand over

The piece, or where it's saved. Then briefly: what must be checked or approved before it goes out, and by whom (quotes, names, private remarks, promises it makes in public); where the material contradicts itself, and what you did; what you left out and why; two other titles if it has a title. No comment on how good it is.
