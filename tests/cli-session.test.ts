import { describe, it, expect } from "vitest";
import { tool, type ModelMessage } from "ai";
import { z } from "zod";
import { chatTurn, type TerminalIO } from "@/lib/cli/chat-session";
import { scriptedModel, memoryLogger } from "./helpers";

function setup(answers: boolean[]) {
  const writes: string[] = [];
  const out: string[] = [];
  const questions: string[] = [];
  const io: TerminalIO = {
    write: (s) => { out.push(s); },
    confirm: async (q) => { questions.push(q); return answers.shift() ?? false; },
  };
  const decisions: { toolName: string; approved: boolean }[] = [];
  const deps = {
    agent: { systemPrompt: "s", maxSteps: 5, model: { temperature: 0 } },
    skills: [], approvalRequired: ["write"], approvalSecret: "secret",
    tools: {
      read: tool({ description: "r", inputSchema: z.object({}), execute: async () => "file text" }),
      write: tool({ description: "w", inputSchema: z.object({ p: z.string() }), execute: async ({ p }) => { writes.push(p); return "ok"; } }),
    },
    newLogger: () => memoryLogger(),
    onDecision: (d: { toolName: string; approved: boolean }) => decisions.push(d),
  };
  return { writes, out, questions, io, deps, decisions };
}

describe("terminal chat turn", () => {
  it("streams_the_answer_and_shows_tool_calls", async () => {
    const s = setup([]);
    const model = scriptedModel([{ toolCall: { name: "read", input: {} } }, { text: "Here it is." }]);
    const history: ModelMessage[] = [];
    const r = await chatTurn({ ...s.deps, model }, history, "read it", s.io);
    expect(r.text).toBe("Here it is.");
    const shown = s.out.join("");
    expect(shown).toContain("read");
    expect(shown).toContain("Here it is.");
    expect(history.at(0)).toEqual({ role: "user", content: "read it" });
    expect(history.length).toBeGreaterThan(1);
  });

  it("asks_before_a_write_and_runs_it_only_when_approved", async () => {
    for (const approved of [true, false]) {
      const s = setup([approved]);
      const model = scriptedModel([{ toolCall: { name: "write", input: { p: "a.txt" } } }, { text: approved ? "Saved." : "Okay, not saved." }]);
      const r = await chatTurn({ ...s.deps, model }, [], "save", s.io);
      expect(s.questions).toHaveLength(1);
      expect(s.questions[0]).toContain("write");
      expect(s.questions[0]).toContain("a.txt");
      expect(s.writes).toEqual(approved ? ["a.txt"] : []);
      expect(s.decisions).toEqual([{ toolName: "write", input: { p: "a.txt" }, approved }]);
      expect(r.text).toBe(approved ? "Saved." : "Okay, not saved.");
    }
  });

  it("keeps_the_conversation_for_the_next_turn", async () => {
    const s = setup([]);
    const history: ModelMessage[] = [];
    await chatTurn({ ...s.deps, model: scriptedModel([{ text: "First." }]) }, history, "one", s.io);
    const model = scriptedModel([{ text: "Second." }]);
    await chatTurn({ ...s.deps, model }, history, "two", s.io);
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("First.");
  });

  it("reports_a_model_error_without_throwing", async () => {
    const { MockLanguageModelV4 } = await import("ai/test");
    const s = setup([]);
    const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("quota exceeded"); } });
    const r = await chatTurn({ ...s.deps, model }, [], "hi", s.io);
    expect(r.error).toMatch(/quota exceeded/);
    expect(s.out.join("")).toMatch(/quota exceeded/);
  });
});
