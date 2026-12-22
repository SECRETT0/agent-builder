import { describe, it, expect } from "vitest";
import { tool, simulateReadableStream, type ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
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

describe("model errors in plain words", () => {
  const agent = { name: "A", model: { provider: "google", modelId: "gemini-3.1-pro-preview" } };
  const apiError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode, name: "AI_APICallError" });

  it("explains_quota_and_rate_limits", async () => {
    const { explainModelError } = await import("@/lib/cli/chat-session");
    const m = explainModelError(apiError(429, "Resource has been exhausted (e.g. check quota)."), agent as never);
    expect(m).toMatch(/limit/i);
    expect(m).toMatch(/wait/i);
  });

  it("explains_a_model_your_key_cannot_use_and_suggests_another", async () => {
    const { explainModelError } = await import("@/lib/cli/chat-session");
    const m = explainModelError(apiError(404, "models/gemini-3.1-pro-preview is not found for API version v1beta, or is not supported for generateContent."), agent as never);
    expect(m).toContain("gemini-3.1-pro-preview");
    expect(m).toMatch(/edit "A" --model google:gemini-3\.8-flash/);
  });

  it("explains_a_refused_key", async () => {
    const { explainModelError } = await import("@/lib/cli/chat-session");
    expect(explainModelError(apiError(400, "API key not valid. Please pass a valid API key."), agent as never)).toMatch(/agent-builder setup/);
    expect(explainModelError(apiError(401, "invalid x-api-key"), agent as never)).toMatch(/agent-builder setup/);
  });

  it("leaves_other_errors_as_they_are", async () => {
    const { explainModelError } = await import("@/lib/cli/chat-session");
    expect(explainModelError(new Error("socket hang up"), agent as never)).toBe("socket hang up");
  });
});

describe("a turn never ends or waits silently", () => {
  const u = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 0, text: 0, reasoning: undefined } };
  const streamOf = (chunks: unknown[], delay?: number) => new MockLanguageModelV4({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: chunks as never[], initialDelayInMs: delay ?? 0 }) }),
  });

  it("says_so_when_the_model_sends_back_nothing", async () => {
    const s = setup([]);
    const model = streamOf([{ type: "finish", finishReason: { unified: "stop", raw: "STOP" }, usage: u }]);
    const r = await chatTurn({ ...s.deps, model }, [], "hi", s.io);
    expect(r.error).toMatch(/empty/i);
    expect(s.out.join("")).toMatch(/empty answer/i);
  });

  it("explains_an_answer_cut_off_or_blocked", async () => {
    const s = setup([]);
    const model = streamOf([{ type: "finish", finishReason: { unified: "content-filter", raw: "SAFETY" }, usage: u }]);
    await chatTurn({ ...s.deps, model }, [], "hi", s.io);
    expect(s.out.join("")).toMatch(/blocked/i);
  });

  it("shows_that_the_model_is_thinking_when_it_only_sends_reasoning", async () => {
    const s = setup([]);
    const model = streamOf([
      { type: "reasoning-start", id: "r" }, { type: "reasoning-delta", id: "r", delta: "hmm" }, { type: "reasoning-end", id: "r" },
      { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Hello" }, { type: "text-end", id: "t" },
      { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: u },
    ]);
    await chatTurn({ ...s.deps, model }, [], "hi", s.io);
    expect(s.out.join("")).toMatch(/thinking/i);
    expect(s.out.join("")).toContain("Hello");
  });

  it("keeps_saying_it_is_waiting_while_the_model_is_slow", async () => {
    const s = setup([]);
    const model = streamOf([
      { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Late" }, { type: "text-end", id: "t" },
      { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: u },
    ], 120);
    await chatTurn({ ...s.deps, model, waitNoticeMs: 40 }, [], "hi", s.io);
    expect(s.out.join("")).toMatch(/still waiting/i);
  });

  it("stops_when_you_press_ctrl_c", async () => {
    const s = setup([]);
    const model = streamOf([{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "never" }], 5_000);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    const t0 = Date.now();
    const r = await chatTurn({ ...s.deps, model, abortSignal: ac.signal }, [], "hi", s.io);
    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(r.error).toMatch(/stopped/i);
  });
});

describe("a model that stops responding", () => {
  it("is_stopped_with_a_message_instead_of_hanging", async () => {
    const s = setup([]);
    const model = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({ start(c) { abortSignal?.addEventListener("abort", () => c.error(Object.assign(new Error("aborted"), { name: "AbortError" }))); } }),
      }),
    });
    const r = await chatTurn({ ...s.deps, model, stallMs: 80, waitNoticeMs: 20 }, [], "hi", s.io);
    expect(r.error).toMatch(/no answer/i);
    expect(s.out.join("")).toMatch(/no answer/i);
  });
});
