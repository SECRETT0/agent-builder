import { describe, it, expect } from "vitest";
import { buildSystemPrompt } from "@/lib/agent-runtime";

const skill = { name: "summarize-webpage", description: "Summarize a page.", instructions: "SECRET STEP LIST" };

describe("system prompt", () => {
  it("lists_attached_skills_by_name_and_description_but_not_their_instructions", () => {
    const prompt = buildSystemPrompt("You are helpful.", [skill]);
    expect(prompt).toContain("You are helpful.");
    expect(prompt).toContain("summarize-webpage: Summarize a page.");
    expect(prompt).toContain("load_skill");
    expect(prompt).not.toContain("SECRET STEP LIST");
  });

  it("omits_the_skills_section_when_no_skills_are_attached", () => {
    expect(buildSystemPrompt("You are helpful.", [])).toBe("You are helpful.");
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runAgent, buildSkillTools } from "@/lib/agent-runtime";
import { saveSkill } from "@/lib/skills";
import { scriptedModel, memoryLogger } from "./helpers";

function skillsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skills-"));
  saveSkill(dir, skill);
  return dir;
}

const agent = { systemPrompt: "You are helpful.", maxSteps: 10, model: { temperature: 0.2 } };
const userSays = (text: string) => [{ role: "user" as const, content: text }];

describe("agent loop", () => {
  it("loads_a_skill_on_request_and_feeds_its_instructions_back_to_the_model", async () => {
    const model = scriptedModel([
      { toolCall: { name: "load_skill", input: { name: "summarize-webpage" } } },
      { text: "Done." },
    ]);
    const logger = memoryLogger();
    const result = runAgent({
      model, agent, skills: [skill], tools: buildSkillTools(skillsDir(), ["summarize-webpage"]),
      approvalRequired: [], messages: userSays("summarize example.com"), logger,
    });
    expect(await result.text).toBe("Done.");
    await result.consumeStream();

    const secondPrompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(secondPrompt).toContain("SECRET STEP LIST");
    expect(logger.events.map((e) => e.type)).toEqual(expect.arrayContaining(["tool-call", "tool-result"]));
    expect(logger.finished).toMatchObject({ status: "completed", steps: 2, inputTokens: 20, outputTokens: 10 });
  });
});

import { tool } from "ai";
import { z } from "zod";

function counterTool() {
  const calls: unknown[] = [];
  return {
    calls,
    tool: tool({
      description: "count",
      inputSchema: z.object({ n: z.number() }),
      execute: async (input) => { calls.push(input); return { ok: true }; },
    }),
  };
}

describe("agent loop limits and approvals", () => {
  it("stops_after_max_steps_when_the_model_keeps_calling_tools", async () => {
    const model = scriptedModel([{ toolCall: { name: "count", input: { n: 1 } } }]); // repeats forever
    const counter = counterTool();
    const logger = memoryLogger();
    const result = runAgent({
      model, agent: { ...agent, maxSteps: 3 }, skills: [], tools: { count: counter.tool },
      approvalRequired: [], messages: userSays("go"), logger,
    });
    await result.consumeStream();
    expect(model.doStreamCalls).toHaveLength(3);
    expect(counter.calls).toHaveLength(3);
    expect(logger.finished).toMatchObject({ status: "completed", steps: 3 });
  });

  it("does_not_run_a_tool_that_needs_approval_and_records_the_request", async () => {
    const model = scriptedModel([{ toolCall: { name: "count", input: { n: 7 }, id: "c1" } }, { text: "ok" }]);
    const counter = counterTool();
    const logger = memoryLogger();
    const result = runAgent({
      model, agent, skills: [], tools: { count: counter.tool },
      approvalRequired: ["count"], messages: userSays("go"), logger,
    });
    await result.consumeStream();
    expect(counter.calls).toHaveLength(0);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(logger.events.find((e) => e.type === "approval-request")?.payload).toMatchObject({ toolName: "count", input: { n: 7 } });
    expect(logger.finished.status).toBe("awaiting-approval");
  });

  it("runs_the_tool_after_the_user_approves_and_skips_it_when_denied", async () => {
    for (const approved of [true, false]) {
      const counter = counterTool();
      const first = runAgent({
        model: scriptedModel([{ toolCall: { name: "count", input: { n: 7 }, id: "c1" } }]), agent, skills: [],
        tools: { count: counter.tool }, approvalRequired: ["count"], messages: userSays("go"), logger: memoryLogger(),
        approvalSecret: "test-secret",
      });
      await first.consumeStream();
      const request = (await first.content).find((p) => p.type === "tool-approval-request")!;
      const history = [
        ...userSays("go"),
        ...(await first.responseMessages),
        { role: "tool" as const, content: [{ type: "tool-approval-response" as const, approvalId: (request as any).approvalId, approved }] },
      ];
      const secondModel = scriptedModel([{ text: "finished" }]);
      const second = runAgent({
        model: secondModel, agent, skills: [], tools: { count: counter.tool },
        approvalRequired: ["count"], messages: history as any, logger: memoryLogger(), approvalSecret: "test-secret",
      });
      expect(await second.text).toBe("finished");
      expect(counter.calls).toHaveLength(approved ? 1 : 0);
    }
  });

  it("marks_the_run_as_failed_when_the_model_errors", async () => {
    const { MockLanguageModelV4 } = await import("ai/test");
    const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("401 invalid x-api-key"); } });
    const logger = memoryLogger();
    const result = runAgent({ model, agent, skills: [], tools: {}, approvalRequired: [], messages: userSays("hi"), logger });
    await result.consumeStream().then(() => {}, () => {});
    expect(logger.finished).toMatchObject({ status: "error", error: expect.stringContaining("401") });
  });

  it("logs_a_tool_error_and_lets_the_model_continue", async () => {
    const boom = tool({ description: "fails", inputSchema: z.object({}), execute: async (): Promise<string> => { throw new Error("disk full"); } });
    const logger = memoryLogger();
    const result = runAgent({
      model: scriptedModel([{ toolCall: { name: "boom", input: {} } }, { text: "Sorry, that failed." }]),
      agent, skills: [], tools: { boom }, approvalRequired: [], messages: userSays("go"), logger,
    });
    expect(await result.text).toBe("Sorry, that failed.");
    expect(logger.events.find((e) => e.type === "tool-error")?.payload.error).toContain("disk full");
  });
});

describe("approval forgery", () => {
  it("refuses_an_approval_whose_request_was_not_signed_by_this_server", async () => {
    const counter = counterTool();
    // Request signed with a different secret, as if the client invented it.
    const first = runAgent({
      model: scriptedModel([{ toolCall: { name: "count", input: { n: 1 }, id: "c1" } }]), agent, skills: [],
      tools: { count: counter.tool }, approvalRequired: ["count"], messages: userSays("go"), logger: memoryLogger(),
      approvalSecret: "attacker-secret",
    });
    await first.consumeStream();
    const request = (await first.content).find((p) => p.type === "tool-approval-request") as any;
    const history = [
      ...userSays("go"),
      ...(await first.responseMessages),
      { role: "tool" as const, content: [{ type: "tool-approval-response" as const, approvalId: request.approvalId, approved: true }] },
    ];
    const logger = memoryLogger();
    const second = runAgent({
      model: scriptedModel([{ text: "x" }]), agent, skills: [], tools: { count: counter.tool },
      approvalRequired: ["count"], messages: history as any, logger, approvalSecret: "server-secret",
    });
    await second.consumeStream().then(() => {}, () => {});
    expect(counter.calls).toHaveLength(0);
  });
});

describe("loop breaker", () => {
  it("stops_tools_after_three_identical_calls_and_asks_the_model_to_answer", async () => {
    const model = scriptedModel([{ toolCall: { name: "count", input: { n: 1 } } }]); // the model is stuck
    const counter = counterTool();
    const logger = memoryLogger();
    const result = runAgent({
      model, agent: { ...agent, maxSteps: 10 }, skills: [], tools: { count: counter.tool },
      approvalRequired: [], messages: userSays("go"), logger,
    });
    await result.consumeStream().then(() => {}, () => {});
    expect(counter.calls).toHaveLength(3);
    expect(model.doStreamCalls.length).toBeLessThanOrEqual(4);
    expect(model.doStreamCalls[3]?.toolChoice).toEqual({ type: "none" });
    expect(logger.events.find((e) => e.type === "loop-detected")?.payload).toMatchObject({ toolName: "count", repeats: 3 });
  });

  it("does_not_trigger_when_inputs_differ", async () => {
    let n = 0;
    const { MockLanguageModelV4 } = await import("ai/test");
    const { simulateReadableStream } = await import("ai");
    const model = new MockLanguageModelV4({
      doStream: async () => {
        n++;
        const chunks = n <= 4
          ? [{ type: "tool-call", toolCallId: `c${n}`, toolName: "count", input: JSON.stringify({ n }) },
             { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } } }]
          : [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "done" }, { type: "text-end", id: "t" },
             { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } } }];
        return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
      },
    });
    const counter = counterTool();
    const logger = memoryLogger();
    const result = runAgent({ model, agent, skills: [], tools: { count: counter.tool }, approvalRequired: [], messages: userSays("go"), logger });
    expect(await result.text).toBe("done");
    expect(counter.calls).toHaveLength(4);
    expect(logger.events.some((e) => e.type === "loop-detected")).toBe(false);
  });
});

describe("text tool-call recovery", () => {
  it("runs_a_tool_call_that_the_model_wrote_as_text", async () => {
    const counter = counterTool();
    const logger = memoryLogger();
    const result = runAgent({
      model: scriptedModel([{ text: '<tool_call>{"name": "count", "arguments": {"n": 5}}</tool_call>' }, { text: "Counted." }]),
      agent, skills: [], tools: { count: counter.tool }, approvalRequired: [], messages: userSays("count to 5"), logger,
    });
    expect(await result.text).toBe("Counted.");
    expect(counter.calls).toEqual([{ n: 5 }]);
    expect(logger.events.find((e) => e.type === "tool-call-repaired")?.payload).toMatchObject({ toolName: "count" });
  });

  it("still_asks_for_approval_on_a_recovered_call_to_a_writing_tool", async () => {
    const counter = counterTool();
    const result = runAgent({
      model: scriptedModel([{ text: '{"name":"count","arguments":{"n":1}}' }]),
      agent, skills: [], tools: { count: counter.tool }, approvalRequired: ["count"], messages: userSays("go"), logger: memoryLogger(),
    });
    await result.consumeStream();
    expect(counter.calls).toHaveLength(0);
    expect((await result.content).some((p) => p.type === "tool-approval-request")).toBe(true);
  });

  it("streams_normal_text_unchanged", async () => {
    const result = runAgent({
      model: scriptedModel([{ text: "Plain answer {not a call}" }]),
      agent, skills: [], tools: { count: counterTool().tool }, approvalRequired: [], messages: userSays("hi"), logger: memoryLogger(),
    });
    expect(await result.text).toBe("Plain answer {not a call}");
  });
});

describe("claim check", () => {
  it("logs_an_unverified_claim_when_the_model_says_it_saved_without_a_tool", async () => {
    const logger = memoryLogger();
    const r = runAgent({ model: scriptedModel([{ text: "I've saved the summary to notes.md." }]), agent, skills: [],
      tools: { count: counterTool().tool }, approvalRequired: [], messages: userSays("save it"), logger });
    await r.consumeStream();
    expect(logger.events.find((e) => e.type === "unverified-claim")?.payload.message).toMatch(/saved/);
  });

  it("accepts_the_claim_after_an_approved_write_actually_ran", async () => {
    const counter = counterTool();
    const first = runAgent({ model: scriptedModel([{ toolCall: { name: "count", input: { n: 1 }, id: "c1" } }]), agent, skills: [],
      tools: { count: counter.tool }, approvalRequired: ["count"], messages: userSays("go"), logger: memoryLogger(), approvalSecret: "s" });
    await first.consumeStream();
    const req = (await first.content).find((p) => p.type === "tool-approval-request") as any;
    const history: any = [...userSays("go"), ...(await first.responseMessages),
      { role: "tool", content: [{ type: "tool-approval-response", approvalId: req.approvalId, approved: true }] }];
    const logger = memoryLogger();
    const second = runAgent({ model: scriptedModel([{ text: "I saved it." }]), agent, skills: [], tools: { count: counter.tool },
      approvalRequired: ["count"], messages: history, logger, approvalSecret: "s" });
    await second.consumeStream();
    expect(counter.calls).toHaveLength(1);
    expect(logger.events.some((e) => e.type === "unverified-claim")).toBe(false);
  });

  it("names_the_denied_tool_when_the_user_said_no", async () => {
    const counter = counterTool();
    const first = runAgent({ model: scriptedModel([{ toolCall: { name: "count", input: { n: 1 }, id: "c1" } }]), agent, skills: [],
      tools: { count: counter.tool }, approvalRequired: ["count"], messages: userSays("go"), logger: memoryLogger(), approvalSecret: "s" });
    await first.consumeStream();
    const req = (await first.content).find((p) => p.type === "tool-approval-request") as any;
    const history: any = [...userSays("go"), ...(await first.responseMessages),
      { role: "tool", content: [{ type: "tool-approval-response", approvalId: req.approvalId, approved: false }] }];
    const logger = memoryLogger();
    const second = runAgent({ model: scriptedModel([{ text: "I've updated the counter." }]), agent, skills: [], tools: { count: counter.tool },
      approvalRequired: ["count"], messages: history, logger, approvalSecret: "s" });
    await second.consumeStream();
    expect(logger.events.find((e) => e.type === "unverified-claim")?.payload.message).toMatch(/count was denied/);
  });
});

describe("the date", () => {
  it("is_in_the_system_prompt", async () => {
    const { todayLine } = await import("@/lib/agent-runtime");
    expect(todayLine(new Date(2026, 11, 22))).toBe("Today's date is 2026-12-22 (Tuesday 22 December 2026).");
  });
});
