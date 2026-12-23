import { describe, expect, it } from "vitest";
import { checkHonesty, inventedPrices, missingFacts } from "@/workbench/honesty";

const today = new Date("2026-12-22T12:00:00Z");
const broken = (source: string, visible = "") => checkHonesty(source, visible, today).broken.join("\n");
const claims = (visible: string) => checkHonesty("", visible, today).claims.join(" | ");
const FORM = '<form id="f"><button>Book</button></form>';

describe("a page's honesty", () => {
  it("catches_a_form_that_pretends_to_send", () => {
    expect(broken(`${FORM}<script>f.onsubmit=()=>{m.textContent="Booking request received! Maya will review your details."}</script>`)).toMatch(/form sends nothing.*Booking request received/);
    expect(broken(`${FORM}<p hidden>Thank you for your message</p>`)).toMatch(/form sends nothing/);
  });
  it("accepts_a_form_that_sends_or_says_it_does_not", () => {
    expect(broken(`${FORM}<script>location.href = "mailto:a@b.example?body=" + x; m.textContent = "Message sent"</script>`)).toBe("");
    expect(broken('<form action="mailto:a@b.example"><p>Thanks for your message</p></form>')).toBe("");
    expect(broken(`${FORM}<script>m.textContent="This form isn't connected yet. Please call or email."</script>`)).toBe("");
    expect(broken(`${FORM}<script>m.textContent="Your request has not been sent."</script>`)).toBe("");
  });
  it("catches_an_old_copyright_year_but_not_the_current_one_or_history", () => {
    expect(broken("", "© 2019–2025 Tidewater Cycles")).toMatch(/2026/);
    expect(broken("", "© 2019–2026 Tidewater Cycles. Opened in 2019.")).toBe("");
    expect(broken("", "Opened in 2019 by Maya Okafor")).toBe("");
  });
  it("catches_a_fixed_open_today", () => {
    expect(broken("<p>Open Today</p>", "Open Today 7:30am")).toMatch(/never changes/);
    expect(broken("<script>const d = new Date()</script>", "Open today until 6pm")).toBe("");
  });
  it("lists_claims_to_compare_with_the_request", () => {
    const c = claims("Park Tool Certified\nMost Popular\nWe call you before starting any extra work\nRated 4.9 stars by 500+ happy customers");
    for (const x of ["Park Tool Certified", "Most Popular", "We call you before", "4.9 stars", "500+ happy customers"]) expect(c).toContain(x);
  });
  it("leaves_plain_facts_alone", () => {
    expect(claims("Safety Check £25, same day. Monday to Friday 7:30am to 6pm. Call 0117 496 0123. 14 Example Wharf, Bristol.")).toBe("");
  });
  it("catches_a_form_that_does_nothing_even_when_it_only_hints", () => {
    const contact = '<form id="f"><label>Phone <input type="tel" name="phone"></label><button>Send booking request</button></form>';
    expect(broken(`${contact}<script>f.onsubmit=(e)=>{e.preventDefault();alert("Booking request prepared for " + n + ". Please send via your email client.")}</script>`)).toMatch(/sends nothing/);
    expect(broken(`${contact}<script>m.textContent="This form isn\\'t connected yet"</script>`)).toBe("");
    expect(broken('<form role="search"><input type="text" name="q"></form><form id="filter"><select></select></form>')).toBe("");
  });
  it("finds_facts_missing_from_the_page", () => {
    const page = "Tidewater Cycles\nMonday to Friday 7:30am to 6pm, Saturday 9am to 4pm\nFull Service, three days, £140\nRun by Maya Okafor, former race mechanic\nEvery repair is guaranteed for 90 days";
    expect(missingFacts(["closed Sunday", "opened in 2019", "Full Service £140", "Mon-Fri 7:30am-6pm", "Maya Okafor", "90-day guarantee", "Safety Check £25", "full service for two bikes, three days"], page)).toEqual({ gone: ["closed Sunday", "opened in 2019", "Safety Check £25"], partly: ["full service for two bikes, three days (not found: two, bikes)"] });
    expect(missingFacts(["closed Sunday"], `${page}\nSunday: closed`)).toEqual({ gone: [], partly: [] });
  });
});

it("lists_prices_nobody_gave_but_not_totals_made_from_given_ones", () => {
  expect(inventedPrices("Rye £5.00, sourdough £4.50. Two for £9.", ["sourdough £4.50"])).toEqual(["£5.00"]);
});
