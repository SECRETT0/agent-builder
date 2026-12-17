import { describe, it, expect } from "vitest";
import { findUnbackedClaim } from "@/lib/claims";

const isAction = (n: string) => n.endsWith("write_file") || n.endsWith("delete");

describe("findUnbackedClaim", () => {
  it("flags_a_claimed_save_when_no_action_tool_succeeded", () => {
    expect(findUnbackedClaim("Done! I've saved the summary to summaries/a.md.", [{ toolName: "fs__read_file", outcome: "success" }], isAction))
      .toMatch(/saved/);
  });
  it("names_the_failed_or_denied_tool_when_there_was_one", () => {
    expect(findUnbackedClaim("The file has been written.", [{ toolName: "fs__write_file", outcome: "error" }], isAction)).toMatch(/fs__write_file.*failed/);
    expect(findUnbackedClaim("I deleted it.", [{ toolName: "fs__delete", outcome: "denied" }], isAction)).toMatch(/denied/);
  });
  it("accepts_a_claim_backed_by_a_successful_action", () => {
    expect(findUnbackedClaim("Saved to a.md.", [{ toolName: "fs__write_file", outcome: "success" }], isAction)).toBeNull();
  });
  it("ignores_text_without_a_completion_claim", () => {
    expect(findUnbackedClaim("I can save it if you approve the write.", [], isAction)).toBeNull();
    expect(findUnbackedClaim("Shall I create the file?", [], isAction)).toBeNull();
    expect(findUnbackedClaim("Here is the summary: revenue was updated quarterly.", [], isAction)).toBeNull();
  });
});
