import { describe, expect, it } from "vitest";
import { checkAds } from "@/workbench/campaign";
import { checkText } from "@/workbench/text";

const flags = (t: string, o = {}) => checkText(t, o).findings.join("\n");
const ad = (text: string, channel = "meta", field = "primary", id = "Ad 1") => ({ id, channel, field, text });

describe("checking a draft", () => {
  it("lists_numbers_and_quotes_the_notes_do_not_contain", () => {
    const evidence = 'We served 1,200 people. Ana said "it changed how I cook every day".';
    expect(flags('We served 1200 people. "It changed how I cook every day," said Ana.', { evidence })).not.toMatch(/not in the source/);
    const f = flags('We served 1,500 people. "Best thing I have ever bought," said Ana.', { evidence });
    expect(f).toMatch(/1,500/);
    expect(f).toMatch(/Best thing/);
  });
  it("does_not_read_the_text_between_two_quotes_as_a_quote", () => {
    const line = '"I loved the first one" and then after a while "I loved the second one"';
    expect(flags(line, { evidence: "I loved the first one. I loved the second one" })).not.toMatch(/Quotations/);
  });
  it("reports_length_placeholders_and_stock_phrases", () => {
    const f = flags("In today's fast-paced world we unlock value. Call [phone number].", { maxWords: 5 });
    expect(f).toMatch(/Too long/);
    expect(f).toMatch(/phone number/);
    expect(f).toMatch(/Stock phrases/);
  });
  it("leaves_plain_writing_alone", () => {
    expect(checkText("The shop opens at seven. Bread sells out by noon.").findings).toEqual([]);
  });
});

describe("checking ads", () => {
  it("applies_hard_limits_and_cut_off_points", () => {
    expect(checkAds([ad("x".repeat(125))]).findings).toEqual([]);
    expect(checkAds([ad("x".repeat(126))]).findings.join()).toMatch(/cut off after about 125/);
    expect(checkAds([ad("x".repeat(281), "x", "text")]).findings.join()).toMatch(/limit 280/);
  });
  it("counts_an_sms_with_an_emoji_at_70", () => {
    expect(checkAds([ad("a".repeat(100), "sms", "text")]).findings).toEqual([]);
    expect(checkAds([ad(`${"a".repeat(99)}🎉`, "sms", "text")]).findings.join()).toMatch(/limit 70/);
  });
  it("counts_google_texts_per_ad", () => {
    const g = (id: string, field: string, text: string) => ad(text, "google-search", field, id);
    const full = (id: string) => [g(id, "headline", `One ${id}`), g(id, "headline", `Two ${id}`), g(id, "headline", `Three ${id}`), g(id, "description", `Four ${id}`), g(id, "description", `Five ${id}`)];
    expect(checkAds([...full("A"), ...full("B")]).findings).toEqual([]);
    expect(checkAds([...full("A"), g("B", "headline", "Alone")]).findings.join()).toMatch(/^B: /);
  });
  it("names_the_choices_for_an_unknown_channel_or_field", () => {
    expect(checkAds([ad("hi", "myspace")]).findings.join()).toMatch(/linkedin/);
    expect(checkAds([ad("hi", "meta", "subject")]).findings.join()).toMatch(/primary/);
  });
});

describe("dates", () => {
  it("names_dates_that_fall_on_another_weekday", async () => {
    const { wrongWeekdays } = await import("@/workbench/text");
    expect(wrongWeekdays("last one Thursday 26 February 2027, and Sat, March 6th 2027")).toEqual(['"Thursday 26 February 2027" is a Friday']);
    expect(wrongWeekdays("Tuesday 9 March 2027. Monday 31 February 2027. Friday 3 May. Sunday the 9th of May 2027. Thurs 25 Feb 2027")).toEqual([]);
    expect(checkText("The last lunch is on 26 February 2027.", { evidence: "Thursday 26 February 2027" }).findings.join()).toContain("notes have a date that can't be right");
  });
});

describe("notes and draft side by side", () => {
  it("reads_95k_in_the_notes_as_95000", async () => {
    const { unsupported } = await import("@/workbench/text");
    expect(unsupported("We raised £95,000.", "raised £95k").numbers).toEqual([]);
  });
  it("lists_figures_and_names_the_draft_left_out_but_not_the_voice_samples", async () => {
    const { notUsed } = await import("@/workbench/text");
    const notes = '- skip costs £85, ask Doreen\n- line cost £38k, 212 cans lost, 3 of us\nold one: "We came second at Keighley with 40 others."';
    expect(notUsed("The line cost £38,000. Three of us saw it lose 212 cans.", notes)).toEqual(['£85, Doreen ("skip costs £85, ask Doreen")']);
    expect(notUsed("Doreen, £85, 38, 212, three", notes)).toEqual([]);
  });
});
