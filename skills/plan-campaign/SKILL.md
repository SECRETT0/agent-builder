---
name: plan-campaign
description: Plan a marketing campaign and write all its ads, emails, posts and landing page copy, sized for each channel, tracked and ready to load. Use when the user wants to promote or launch something, get more customers, sign-ups or sales, or asks for ads, a marketing plan, a launch plan or an email sequence.
metadata:
  kind: main
---

# Plan a marketing campaign

Most campaigns fail before the first ad: they have no single audience, no reason to believe, and no way to tell whether they worked. The order below is the usual professional one: aim, audience, message, channels, copy, measurement. The copy is only as good as the message under it.

Tools may appear with a prefix, for example `workbench__check_campaign`. Read this skill's extra files with `read_skill_file`.

## 1. Brief

Save `brief.md` in a campaign folder, using `templates/brief.md`. Take everything the user gave you: product, price, offer, proof, budget, dates, past results, customer words.

You need to know what is sold, to whom roughly, and what counts as success. If one of these is missing, ask, with at most 3 questions. If there's no budget, plan for a small one and say so.

**Only the brief may be used as proof.** Never invent reviews, customer numbers, discounts, deadlines, awards, percentages or "as seen in". Made-up claims and false scarcity are illegal advertising in many countries, and it's the user who answers for them. If proof is missing, say which proof would help most and how to get it.

## 2. One goal, one number

Set one goal with a number and a date, and work backwards to see whether it's possible: people reached → visits → actions. Use the user's past rates; without them, use clearly labelled assumptions with a low and a high case. Show the sum. If the budget can't reach the goal, say so now and offer a goal that it can.

## 3. Audience and insight

Pick **one** main audience. Describe the moment when they need this: what just happened, what they do today instead, what holds them back, and the words they use. Use real customer words if the brief has them. If you're guessing, mark it as a guess and say how to check it (five customer calls, reviews of competitors, search terms).

Say who this is *not* for.

## 4. Message

Read `references/message.md`. Settle:
- **Proposition**: one sentence with one promise, that this audience wants and a competitor couldn't say as truthfully.
- **Reasons to believe**: two or three facts from the brief.
- **Objections**: the top three, each with an honest answer.
- **Three angles**: different ways into the same proposition (for example the problem, the result, the objection), so you can test which works. Different wording of one angle isn't a test.

**A number you doubt isn't proof.** If you'd have to warn the user about it (small sample, two figures measured differently, unclear source), keep it out of the copy altogether and tell them how to firm it up. Copy gets published; warnings get lost.

Test it before going on: put a competitor's name in it. If it's still true, sharpen it.

## 5. Channels and plan

Read `references/channels.md`. **Start with people who already know the user**: past customers, the current buyers and whoever they'd bring, the email list, partners. They cost nothing and buy most readily. Plan and write for them first, then decide whether paid ads are needed.

Choose the **fewest** channels that reach this audience in that moment; with a small budget, one paid and one owned. For each: its job, its share of the budget, why, and what would make you stop. Say which obvious channel you left out, and why.

Check the plan against its own rules: at the cost you expect, does each paid channel pass the limit you set for it? If not, spend less there. And add up the hours: a plan needing 10 hours a week from someone with 4 won't happen.

Write the timeline by week, with who does what: preparation, a small test, a decision date, then the main spend. Keep about a fifth of the budget back until the test has shown what works.

## 6. Copy

Write everything into `assets.csv` with the columns `id,channel,field,text,url,audience,message` (example in `templates/assets.csv`; put text with commas in double quotes). `message` names the angle.

First, before thinking of limits, write **ten opening lines** per angle, quickly, in the voice of someone who does this work or uses this thing. Use details only an insider would know. Throw away those that any competitor could run. Build the ads from the two or three that are left. Flat, correct copy is the usual failure here.

- One idea per ad. The first words carry it, because the rest gets cut off.
- Say the specific thing: the price, the time, the result, the place.
- Humour and warmth are allowed if the business has them.
- The ad, the page it leads to and the button say the same thing in the same words.
- Write for the channel: someone searching wants an answer, someone scrolling needs a reason to stop.
- Landing page: the full text. Headline, what it is shown in use (an example of the thing itself), why believe it, objections, one action.
- Emails: the full text of each, one job each. Cover the whole path: before, at the launch or sale, a **welcome or confirmation** when they act, and a last call.
- Things the user will need and forget: a message to existing customers, replies to the three most common questions, a short post for partners or groups to share.
- Links carry `utm_source`, `utm_medium` and `utm_campaign`, in lowercase. If there's no web address yet, use `[landing page URL]`.
- Dates and conditions you had to assume don't go into copy as facts. Word it so that it's true either way, or use a placeholder.

**Pictures.** Every paid ad and main post needs one, or it can't run. Make them as small HTML files in `images/`, one layout per idea, exactly 1080×1080 (or 1080×1920 for stories), and save each with `save_image`. Few words, very large, in the business's own colours and a typeface with character, with something drawn from the subject. Say which ones a real photo should replace, and describe that photo.

Don't count characters yourself. The tool does.

## 7. Check

1. Run `check_campaign` with `path` set to the CSV and `brief` set to the brief. Fix every item over the limit by rewriting, not by chopping. Remove every number that isn't in the brief.
2. Read the ads in a row as the audience. Which would you scroll past? Rewrite the weakest three.
3. Would every claim survive the question "prove it"? Health, money, environment and children have special rules: tell the user to check those claims.

4. Run `save_copy_document` to produce `copy.md`, the version the user reads and pastes from. The CSV is for loading.

Without the tool, count each limit carefully and say it's unchecked.

## 8. Measurement

In `plan.md` (use `templates/plan.md`): the main number, two or three early signs, where each one is read, and **decision rules set in advance**: "if cost per booking is over £X after Y clicks, stop the ad set". Change one thing per test and say how much traffic it needs; `references/channels.md` has a table. If there's too little traffic for a test, say so and compare large differences only.

## 9. Hand over

The proposition, the plan in three lines, and where the files are. Then what the user has to supply or decide before launch, in order, and the assumption the plan depends on most. Nothing goes live and no money is spent without the user.
