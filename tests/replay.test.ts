import { describe, it, expect } from "vitest";
import { tool } from "ai";
import { z } from "zod";
import { extractTestCase, replayTools, runReplay, diffToolCalls, costOf } from "@/lib/replay";
import { scriptedModel } from "./helpers";

// A saved conversation, in the shape useChat stores (UI messages with tool parts).
const conversation = [
  { id: "u1", role: "user", parts: [{ type: "text", text: "List my files" }] },
  {
    id: "a1", role: "assistant", parts: [
      { type: "step-start" },
      { type: "dynamic-tool", toolName: "fs__list_directory", toolCallId: "c1", state: "output-available", input: { path: "." }, output: { content: [{ type: "text", text: "notes.txt" }] } },
      { type: "tool-load_skill", toolCallId: "c2", state: "output-error", input: { name: "x" }, errorText: "Skill \"x\" was not found" },
      { type: "text", text: "You have notes.txt." },
    ],
  },
  { id: "u2", role: "user", parts: [{ type: "text", text: "Save a copy" }] },
  {
    id: "a2", role: "assistant", parts: [
      { type: "dynamic-tool", toolName: "fs__write_file", toolCallId: "c3", state: "output-denied", input: { path: "copy.txt" }, approval: { id: "ap", approved: false } },
      { type: "text", text: "Okay, I won't." },
    ],
  },
] as never[];

describe("test case extraction", () => {
  it("keeps_user_turns_in_order_and_every_tool_call_with_its_outcome", () => {
    const tc = extractTestCase(conversation);
    expect(tc.turns).toEqual(["List my files", "Save a copy"]);
    expect(tc.calls).toEqual([
      { turn: 0, toolName: "fs__list_directory", input: { path: "." }, outcome: "ok", output: { content: [{ type: "text", text: "notes.txt" }] } },
      { turn: 0, toolName: "load_skill", input: { name: "x" }, outcome: "error", error: "Skill \"x\" was not found" },
      { turn: 1, toolName: "fs__write_file", input: { path: "copy.txt" }, outcome: "denied" },
    ]);
    expect(tc.finalText).toBe("Okay, I won't.");
  });

  it("refuses_a_conversation_with_no_user_message", () => {
    expect(() => extractTestCase([])).toThrow(/no user message/i);
  });
});

function fakeTools(live: string[]) {
  return {
    read: tool({ description: "read", inputSchema: z.object({ p: z.string() }), execute: async ({ p }) => { live.push(`read:${p}`); return `live ${p}`; } }),
    write: tool({ description: "write", inputSchema: z.object({ p: z.string() }), execute: async ({ p }) => { live.push(`write:${p}`); return "written"; } }),
  };
}
const exec = (t: any, input: unknown) => t.execute(input, { toolCallId: "x", messages: [] });

describe("replay tools", () => {
  const recorded = [
    { turn: 0, toolName: "read", input: { p: "a" }, outcome: "ok" as const, output: "recorded a" },
    { turn: 0, toolName: "write", input: { p: "a" }, outcome: "ok" as const, output: "recorded write" },
    { turn: 0, toolName: "write", input: { p: "b" }, outcome: "denied" as const },
  ];

  it("returns_recorded_output_for_a_matching_call_without_running_the_tool", async () => {
    const live: string[] = [];
    const r = replayTools(fakeTools(live), recorded, ["write"]);
    expect(await exec(r.tools.read, { p: "a" })).toBe("recorded a");
    expect(await exec(r.tools.write, { p: "a" })).toBe("recorded write");
    expect(live).toEqual([]);
    expect(r.calls.map((c) => c.source)).toEqual(["recorded", "recorded"]);
  });

  it("runs_unmatched_read_only_calls_live", async () => {
    const live: string[] = [];
    const r = replayTools(fakeTools(live), recorded, ["write"]);
    expect(await exec(r.tools.read, { p: "z" })).toBe("live z");
    expect(live).toEqual(["read:z"]);
    expect(r.calls[0]).toMatchObject({ toolName: "read", source: "live", outcome: "ok" });
  });

  it("never_runs_an_unmatched_call_to_a_tool_that_needs_approval", async () => {
    const live: string[] = [];
    const r = replayTools(fakeTools(live), recorded, ["write"]);
    await expect(exec(r.tools.write, { p: "new" })).rejects.toThrow(/not run during replay/i);
    expect(live).toEqual([]);
    expect(r.calls[0]).toMatchObject({ toolName: "write", source: "blocked", outcome: "error" });
  });

  it("replays_a_recorded_denial_as_a_denial", async () => {
    const r = replayTools(fakeTools([]), recorded, ["write"]);
    await expect(exec(r.tools.write, { p: "b" })).rejects.toThrow(/denied/i);
  });

  it("uses_each_recording_once_so_a_repeated_call_goes_live", async () => {
    const live: string[] = [];
    const r = replayTools(fakeTools(live), recorded, []);
    await exec(r.tools.read, { p: "a" });
    expect(await exec(r.tools.read, { p: "a" })).toBe("live a");
  });
});

describe("replay tools and skills", () => {
  it("always_reads_skills_live_so_an_edited_skill_takes_effect", async () => {
    const skillTools = { load_skill: tool({ description: "", inputSchema: z.object({ name: z.string() }), execute: async () => "new instructions" }) };
    const r = replayTools(skillTools, [{ turn: 0, toolName: "load_skill", input: { name: "s" }, outcome: "ok", output: "old instructions" }], []);
    expect(await exec(r.tools.load_skill, { name: "s" })).toBe("new instructions");
    expect(r.calls[0].source).toBe("live");
  });
});

describe("runReplay", () => {
  it("plays_each_user_turn_through_the_agent_loop_and_collects_calls_text_and_usage", async () => {
    const live: string[] = [];
    const model = scriptedModel([
      { toolCall: { name: "read", input: { p: "a" } } },
      { text: "First answer." },
      { toolCall: { name: "write", input: { p: "new" } } },
      { text: "Second answer." },
    ]);
    const out = await runReplay({
      model, tools: fakeTools(live), approvalRequired: ["write"], skills: [],
      agent: { systemPrompt: "s", maxSteps: 5, model: { temperature: 0 } },
      testCase: { turns: ["one", "two"], calls: [{ turn: 0, toolName: "read", input: { p: "a" }, outcome: "ok", output: "rec" }], finalText: "" },
    });
    expect(out.text).toBe("Second answer.");
    expect(out.calls.map((c) => [c.turn, c.toolName, c.source])).toEqual([[0, "read", "recorded"], [1, "write", "blocked"]]);
    expect(out.usage).toEqual({ input: 40, output: 20 });
    expect(live).toEqual([]);
    // The second turn sees the first turn's answer.
    expect(JSON.stringify(model.doStreamCalls[2].prompt)).toContain("First answer.");
  });
});

describe("diff", () => {
  const c = (toolName: string, input: unknown) => ({ toolName, input });
  it("marks_matching_changed_missing_and_extra_calls", () => {
    const d = diffToolCalls(
      [c("a", { x: 1 }), c("b", { y: 1 }), c("c", {})],
      [c("a", { x: 1 }), c("b", { y: 2 }), c("d", {})],
    );
    expect(d.map((r) => r.kind)).toEqual(["same", "changed", "missing", "extra"]);
    expect(d[1]).toMatchObject({ expected: { input: { y: 1 } }, actual: { input: { y: 2 } } });
  });

  it("ignores_key_order_in_inputs", () => {
    expect(diffToolCalls([c("a", { x: 1, y: 2 })], [c("a", { y: 2, x: 1 })])[0].kind).toBe("same");
  });
});

describe("cost", () => {
  it("prices_tokens_per_million_and_returns_null_without_a_price", () => {
    expect(costOf({ input: 2_000_000, output: 500_000 }, { inputPerMTok: 3, outputPerMTok: 15 })).toBeCloseTo(13.5);
    expect(costOf({ input: 10, output: 10 }, null)).toBeNull();
  });
});

describe("test case from a terminal conversation", () => {
  it("reads_turns_and_tool_outcomes_from_model_messages", async () => {
    const { extractTestCaseFromModelMessages } = await import("@/lib/replay");
    const history = [
      { role: "user", content: "List my files" },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "c1", toolName: "fs__list", input: { path: "." } }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName: "fs__list", output: { type: "json", value: ["a.txt"] } }] },
      { role: "assistant", content: [{ type: "text", text: "You have a.txt." }] },
      { role: "user", content: [{ type: "text", text: "Save a copy" }] },
      { role: "assistant", content: [
        { type: "tool-call", toolCallId: "c2", toolName: "fs__write", input: { path: "b" } },
        { type: "tool-approval-request", approvalId: "a1", toolCallId: "c2" },
      ] },
      { role: "tool", content: [{ type: "tool-approval-response", approvalId: "a1", approved: false }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c2", toolName: "fs__write", output: { type: "execution-denied" } }] },
      { role: "assistant", content: [
        { type: "tool-call", toolCallId: "c3", toolName: "fs__read", input: { path: "x" } },
      ] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c3", toolName: "fs__read", output: { type: "error-text", value: "not found" } }] },
      { role: "assistant", content: "Okay." },
    ];
    expect(extractTestCaseFromModelMessages(history as never)).toEqual({
      turns: ["List my files", "Save a copy"],
      calls: [
        { turn: 0, toolName: "fs__list", input: { path: "." }, outcome: "ok", output: ["a.txt"] },
        { turn: 1, toolName: "fs__write", input: { path: "b" }, outcome: "denied" },
        { turn: 1, toolName: "fs__read", input: { path: "x" }, outcome: "error", error: "not found" },
      ],
      finalText: "Okay.",
    });
  });
});
