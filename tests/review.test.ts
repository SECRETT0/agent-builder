import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { reviewMessage, reviewWork, wantedLength, type ReviewInput } from "@/lib/review";
import { weekdayFaults } from "@/workbench/text";

const today = "2026-12-23";
const run = (o: Partial<ReviewInput>) => reviewWork({ request: "", calls: [], files: [], reply: "", today, ...o }).map((p) => p.text).join("\n");
const notes = fs.readFileSync("sandbox/examples/notes.txt", "utf8");
const readNotes = { name: "files__read_text_file", input: { path: "notes.txt" }, output: notes };
const words = (n: number) => Array.from({ length: n }, (_, i) => (i % 12 === 11 ? "clay." : "wheel")).join(" ");

describe("length", () => {
  it("reads_what_was_asked_for", () => {
    expect(wantedLength("a 700-word blog post")).toMatchObject({ min: 630, max: 770 });
    expect(wantedLength("Keep it under 200 words")).toEqual({ max: 200, said: "under 200 words" });
    expect(wantedLength("150 to 200 words please")).toMatchObject({ min: 150, max: 200 });
    expect(wantedLength("at least 1,000 words")).toMatchObject({ min: 1000 });
    expect(wantedLength("in 3 words")).toBeNull();
  });
  it("measures_the_file_that_was_written", () => {
    const o = { request: "Turn this into a 700-word post", reply: "Saved. It adheres to your requirements." };
    const short = run({ ...o, files: [{ path: "post.md", text: words(442) }] });
    expect(short).toMatch(/post\.md has 442 words.*700-word.*Add about 188/s);
    expect(short).toContain("Say that only of what you have checked");
    expect(run({ ...o, files: [{ path: "post.md", text: words(690) }] })).toBe("");
  });
});

describe("dates", () => {
  it("finds_weekdays_that_do_not_fit_without_a_year", () => {
    expect(weekdayFaults("### Wed 28 Dec: Email\nThu 29 Dec\nWed 4 Jan, Wednesday 13 January", today)).toEqual([
      '"Wed 28 Dec": 28 December 2026 is a Monday', '"Thu 29 Dec": 29 December 2026 is a Tuesday', '"Wed 4 Jan": 4 January 2027 is a Monday']);
    expect(weekdayFaults("Monday 28 December, Tues 29 Dec, Fri 1 Jan 2027, Friday, January 15th", today)).toEqual([]);
  });
  it("knows_the_day_something_starts", () => {
    const files = [{ path: "copy.md", text: "Only for our January pottery course starting this Friday! We start on 13 January." }];
    expect(run({ request: "Course starts 13 Jan", files })).toContain("it starts on Wednesday 13 January 2027");
  });
  it("points_out_a_start_date_on_a_day_without_classes", () => {
    const o = { request: "Turn my notes in notes.txt into a post", calls: [readNotes], files: [{ path: "post.md", text: "We start on 13 January." }] };
    expect(run({ ...o, reply: "Done." })).toMatch(/is a Wednesday, but the person says it is held on Tuesday and Thursday/);
    expect(run({ ...o, reply: "13 January is a Wednesday, and your classes are Tuesday and Thursday. Which is right?" })).not.toContain("held on");
  });
});

describe("research", () => {
  const search = { name: "exa__web_search_exa", input: { query: "heat pump" }, output: "https://www.ofgem.gov.uk/bus https://rics.org/pumps https://leeds.example/guide" };
  const request = "Should we replace our boiler or get a heat pump? Report with sources, please.";
  it("asks_for_pages_to_be_opened_links_and_yearly_costs", () => {
    const r = run({ request, calls: [search], files: [{ path: "report.md", text: "Get a heat pump [Ofgem, 2026]. See [x](https://made.example/up)." }] });
    expect(r).toMatch(/1 search and 0 opened pages/);
    expect(r).toContain("https://rics.org/pumps");
    expect(r).toContain("https://made.example/up");
    expect(r).toContain("[Ofgem, 2026]");
    expect(r).toContain("no yearly or monthly cost");
  });
  it("is_content_with_sources_that_were_read", () => {
    const open = ["https://www.ofgem.gov.uk/bus", "https://rics.org/pumps", "https://leeds.example/guide"].map((u) => ({ name: "exa__web_fetch_exa", input: { urls: [u] }, output: "text" }));
    const text = "Keep it. Gas costs about £950 a year ([Ofgem](https://ofgem.gov.uk/bus/)).";
    expect(run({ request, calls: [search, search, search, ...open, { name: "save_report", input: { path: "report.pdf", markdown: text }, output: "Saved report.pdf" }], files: [{ path: "report.md", text }] })).toBe("");
  });
  it("asks_for_the_report_when_none_was_saved", () => {
    expect(run({ request, calls: [search], reply: words(300) })).toContain("a report file, and none was saved");
    expect(run({ request, reply: "How old is the house?" })).toBe("");
  });
});

describe("data", () => {
  const query = { name: "data_check__query_data", input: { sql: "SELECT 1" }, output: "| Website | 7932.40 |\n| All | 16221.20 |\n| Etsy | 49.46 |\n| Sep | 613 |\n| Nov | 2287 |" };
  const report = (text: string) => run({ request: "How are we doing? A report", calls: [query], files: [{ path: "report.md", text }] });
  it("flags_shares_and_sums_that_no_query_gave", () => {
    expect(report("The website brings in £7,932 (about 40% of sales).")).toMatch(/percentages: 40%/);
    expect(report("The website brings in £7,932, about £7,900, or £7.9k.")).toBe("");
    expect(report("We could reach £9,120.")).toContain("£9,120");
  });
  it("questions_praise_and_a_missing_workbook", () => {
    expect(report("It has shown the most consistent growth.")).toContain("month-by-month");
    expect(run({ request: "A report and an Excel file, please", calls: [query], files: [{ path: "r.md", text: "Fine." }] })).toContain("an Excel file");
  });
});

describe("facts nobody gave", () => {
  it("finds_prices_unless_the_person_is_told", () => {
    const o = { request: "Make a one-page site for a bakery called Crumb", files: [{ path: "site/index.html", text: "<style>.a{width:£9}</style><p>Rye &pound;5.00</p>" }] };
    expect(run({ ...o, reply: "Your site is ready." })).toContain("£5.00");
    expect(run({ ...o, reply: "The prices are examples: replace them with your own." })).toBe("");
    expect(run({ ...o, request: `${o.request}. Rye is £5.`, reply: "Ready." })).toBe("");
  });
  it("finds_policies_scarcity_and_banned_phrases_but_not_in_the_plan", () => {
    const copy = 'Still a few spots left.\nThe course is designed for beginners. We can usually work around one missed session. It\'s not about "unleashing"; unleash your creativity.';
    const r = run({ request: "Fill my course", calls: [readNotes], files: [{ path: "copy.md", text: copy }, { path: "plan.md", text: "Spend £75. No refunds." }] });
    for (const s of ["few spots", "designed for beginners", "We can usually work around", "keep away from"]) expect(r).toContain(s);
    expect(r).not.toContain("£75");
    expect(run({ request: "Fill my course", files: [{ path: "copy.md", text: "## Send only if places are left\nWe have a few places left: [number]." }], reply: "Fill in the number." })).toBe("");
  });
  it("wants_the_ads_that_the_plan_pays_for_and_gaps_to_be_told", () => {
    const files = [{ path: "plan.md", text: "| Meta ads | £200 |" }, { path: "copy.md", text: "## Email\nBook here: [BOOKING_LINK]" }];
    const r = run({ request: "Fill my course", files, reply: "Ready." });
    expect(r).toContain("no ad is written");
    expect(r).toContain("[BOOKING_LINK]");
    expect(run({ request: "Fill my course", files: [files[0], { path: "copy.md", text: "## Meta ad\nPrimary text: Come." }] })).toBe("");
  });
});

it("tells_the_agent_what_to_do", () => {
  expect(reviewMessage([{ kind: "length", text: "A." }, { kind: "overclaim", text: "B." }])).toMatch(/2 problems.*1\. A\.\n2\. B\./s);
});

describe("sums the person would want done", () => {
  const notes = { name: "files__read_text_file", input: { path: "notes.txt" }, output: "evening classes Tue + Thu, 6 people max. January course has 20 places." };
  it("points_out_that_the_classes_cannot_hold_the_places", () => {
    const run = (reply: string) => reviewWork({ request: "Fill 20 places on my course.", calls: [notes], files: [{ path: "plan.md", text: "Fill 20 places." }], reply, today }).map((p) => p.kind);
    expect(run("Done.")).toContain("too-few-places");
    expect(run("Two classes of 6 hold 12, not 20.")).not.toContain("too-few-places");
  });
  it("asks_for_refunds_the_report_never_mentions", () => {
    const calls = [{ name: "profile_data", input: {}, output: "columns: channel, refunded (yes/no)" }, { name: "query_data", input: { sql: "SELECT channel, sum(price) FROM orders GROUP BY 1" }, output: "Website 100" }];
    const run = (more: typeof calls) => reviewWork({ request: "How are we doing?", calls: [...calls, ...more], files: [{ path: "r.md", text: "The website made £100." }], reply: "Done.", today }).map((p) => p.kind);
    expect(run([])).toContain("refunds-unread");
    expect(run([{ name: "query_data", input: { sql: "SELECT channel, sum(refunded = 'yes') FROM orders GROUP BY 1" }, output: "Website 3" }])).not.toContain("refunds-unread");
  });
});
