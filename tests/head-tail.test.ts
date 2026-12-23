import { describe, it, expect } from "vitest";
import { fixHeadAndTail } from "@/lib/mcp";

describe("reading the start and end of a file at once", () => {
  it("keeps_the_head_and_says_how_to_get_the_tail", () => {
    const { req, note } = fixHeadAndTail({ name: "read_text_file", arguments: { path: "a.csv", head: 5, tail: 5 } });
    expect(req.arguments).toEqual({ path: "a.csv", head: 5 });
    expect(note).toMatch(/tail: 5/);
  });
  it("leaves_other_calls_alone", () => {
    const r = { name: "read_text_file", arguments: { path: "a.csv", head: 5 } };
    expect(fixHeadAndTail(r)).toEqual({ req: r, note: null });
    const w = { name: "write_file", arguments: { head: 1, tail: 1 } };
    expect(fixHeadAndTail(w).req).toBe(w);
  });
});
