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
    expect(shown.toLowerCase()).toContain("read");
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
    expect(explainModelError(apiError(400, "API key not valid. Please pass a valid API key."), agent as never)).toMatch(/proofhand setup/);
    expect(explainModelError(apiError(401, "invalid x-api-key"), agent as never)).toMatch(/proofhand setup/);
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

describe("a busy model", () => {
  const busy = () => Object.assign(new Error("This model is currently experiencing high demand. Spikes in demand are usually temporary."), { statusCode: 503, isRetryable: true, name: "AI_APICallError" });

  it("says_each_retry_and_logs_it_then_succeeds", async () => {
    const s = setup([]);
    let calls = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        if (calls++ < 2) throw busy();
        return { stream: simulateReadableStream({ chunks: [
          { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Hi" }, { type: "text-end", id: "t" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } } },
        ] as never[] }) };
      },
    });
    const logger = memoryLogger();
    const r = await chatTurn({ ...s.deps, model, newLogger: () => logger, maxRetries: 3, retryDelayMs: 1 }, [], "hi", s.io);
    expect(r.error).toBeNull();
    const shown = s.out.join("");
    expect(shown).toMatch(/busy/i);
    expect(shown).toMatch(/trying again \(1 of 3\)/i);
    expect(shown).toContain("Hi");
    expect(logger.events.filter((e) => e.type === "model-retry")).toHaveLength(2);
  });

  it("gives_up_with_errorKind_busy", async () => {
    const s = setup([]);
    const model = new MockLanguageModelV4({ doStream: async () => { throw busy(); } });
    const r = await chatTurn({ ...s.deps, model, maxRetries: 1, retryDelayMs: 1 }, [], "hi", s.io);
    expect(r.errorKind).toBe("busy");
    expect(r.error).toMatch(/busy/i);
  });
});

describe("a lighter model to switch to", () => {
  it("is_offered_for_busy_or_limited_models", async () => {
    const { lighterModel } = await import("@/lib/providers");
    expect(lighterModel("google", "gemini-3.8-flash")).toBe("gemini-3.5-flash-lite");
    expect(lighterModel("google", "gemini-3.5-flash-lite")).toBe("gemini-3.1-flash-lite");
    expect(lighterModel("google", "gemini-3.1-flash-lite")).toBeNull();
    expect(lighterModel("ollama", "qwen3")).toBeNull();
  });
});

describe("a turn that fails part way", () => {
  const busy = () => Object.assign(new Error("high demand"), { statusCode: 503, isRetryable: true });
  const finish = { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } } };
  const toolStep = () => ({ stream: simulateReadableStream({ chunks: [
    { type: "tool-call", toolCallId: "c1", toolName: "read", input: "{}" },
    { ...finish, finishReason: { unified: "tool-calls", raw: undefined } },
  ] as never[] }) });
  const textStep = () => ({ stream: simulateReadableStream({ chunks: [
    { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Done." }, { type: "text-end", id: "t" }, finish,
  ] as never[] }) });

  it("continues_on_the_fallback_model_keeping_tool_results", async () => {
    const s = setup([]);
    let n = 0;
    const primary = new MockLanguageModelV4({ doStream: async () => { if (n++ === 0) return toolStep() as never; throw busy(); } });
    const seen: unknown[] = [];
    const light = new MockLanguageModelV4({ doStream: async (o) => { seen.push(o.prompt); return textStep() as never; } });
    let switched = false;
    const r = await chatTurn({ ...s.deps, model: primary, maxRetries: 1, retryDelayMs: 1, fallback: { model: light, modelId: "lite", onSwitch: () => { switched = true; } } }, [], "go", s.io);
    expect(r.error).toBeNull();
    expect(switched).toBe(true);
    expect(s.out.join("")).toMatch(/continues on lite/);
    expect(JSON.stringify(seen[0])).toContain("file text"); // the tool result from before the switch
  });

  it("keeps_finished_steps_so_the_next_try_carries_on", async () => {
    const s = setup([]);
    let n = 0;
    const model = new MockLanguageModelV4({ doStream: async () => { if (n++ === 0) return toolStep() as never; throw busy(); } });
    const history: ModelMessage[] = [];
    const r = await chatTurn({ ...s.deps, model, maxRetries: 0, retryDelayMs: 1 }, history, "go", s.io);
    expect(r.error).toMatch(/busy/);
    expect(r.errorKind).toBe("busy");
    expect(r.resumable).toBe(true);
    expect(history.map((m) => m.role)).toEqual(["user", "assistant", "tool"]);
    const again = new MockLanguageModelV4({ doStream: async () => textStep() as never });
    const r2 = await chatTurn({ ...s.deps, model: again, resume: true }, history, "", s.io);
    expect(r2.error).toBeNull();
    expect(history.filter((m) => m.role === "user")).toHaveLength(1);
    expect(r2.text).toBe("Done.");
  });
});

describe("plain words for tools", () => {
  it("describes_skill_and_site_tools", async () => {
    const { describeToolCall, resultHighlight } = await import("@/lib/cli/chat-session");
    expect(describeToolCall("load_skill", { name: "build-website" })).toBe("Reading the build-website skill");
    expect(describeToolCall("site-check__save_site", { files: [{ path: "index.html" }, { path: "styles.css" }] })).toBe("Saving and checking the site (index.html, styles.css)");
    expect(describeToolCall("files__write_file", { path: "a.txt" })).toBe("Write file a.txt");
    expect(resultHighlight({ content: [{ type: "text", text: "Saved index.html.\nTo see it, open this file in a browser: C:\\Users\\l\\site\\index.html\n\nChecks" }] }))
      .toBe("Open it: C:\\Users\\l\\site\\index.html");
  });
});

describe("skills sent up front", () => {
  it("puts_preloaded_instructions_in_the_prompt_and_lists_the_rest", async () => {
    const { buildSystemPrompt } = await import("@/lib/agent-runtime");
    const p = buildSystemPrompt("base", [{ name: "build-website", description: "d1" }, { name: "proofread", description: "d2" }], [{ name: "build-website", instructions: "# Build a website\nDo it." }]);
    expect(p).toContain("# Build a website");
    expect(p).toContain("- proofread: d2");
    expect(p).not.toContain("- build-website: d1");
  });
});

describe("approval questions", () => {
  it("shorten_whole_files_but_keep_every_field", async () => {
    const { approvalSummary } = await import("@/lib/cli/chat-session");
    const s = approvalSummary({ page: "site/index.html", files: [{ path: "site/index.html", content: "<p>x</p>\n".repeat(50) }] });
    expect(s).toContain("site/index.html");
    expect(s).toMatch(/51 lines, 450 characters/);
    expect(s.length).toBeLessThan(200);
  });
});

describe("a success claim after declined saves", () => {
  it("is_flagged_in_the_chat", async () => {
    const s = setup([false]);
    const model = scriptedModel([{ toolCall: { name: "write", input: { p: "site/index.html" } } }, { text: "I have successfully built the one-page website." }]);
    const r = await chatTurn({ ...s.deps, model, isActionTool: (n) => n === "write" }, [], "build it", s.io);
    expect(s.writes).toEqual([]);
    expect(r.text).toMatch(/successfully built/);
    expect(s.out.join("")).toMatch(/Check this: .*built.*write was denied/);
  });
});

describe("allowing a folder for the chat", () => {
  it("asks_once_then_allows_later_writes_in_that_folder", async () => {
    const { folderGrants } = await import("@/lib/cli/folder-grant");
    const writes: string[] = [];
    const asked: string[] = [];
    const io: TerminalIO = {
      write: () => {}, confirm: async () => false,
      approve: async (q, folder) => { asked.push(folder); return "folder"; },
    };
    const tools = { files__write: tool({ description: "w", inputSchema: z.object({ path: z.string() }), execute: async ({ path }) => { writes.push(path); return "ok"; } }) };
    const grants = folderGrants({ sandbox: "/tmp/nowhere-sb", prefixes: ["files"], existedBefore: () => false });
    const deps = { agent: { systemPrompt: "s", maxSteps: 5, model: { temperature: 0 } }, skills: [], approvalRequired: ["files__write"], approvalSecret: "x", tools, newLogger: () => memoryLogger(), grants };
    const history: ModelMessage[] = [];
    await chatTurn({ ...deps, model: scriptedModel([{ toolCall: { name: "files__write", input: { path: "site/a.html" } } }, { text: "ok" }]) }, history, "one", io);
    await chatTurn({ ...deps, model: scriptedModel([{ toolCall: { name: "files__write", input: { path: "site/b.css" } } }, { text: "ok" }]) }, history, "two", io);
    expect(writes).toEqual(["site/a.html", "site/b.css"]);
    expect(asked).toEqual(["site"]);
  });
});

describe("after a no", () => {
  it("doesnt_ask_again_in_the_same_answer_and_tells_the_model_why", async () => {
    const s = setup([false, true]);
    const seen: string[] = [];
    let call = 0;
    const steps = [{ toolCall: { name: "write", input: { p: "site/index.html" } } }, { toolCall: { name: "write", input: { p: "site/other.html" } } }, { text: "I couldn't save it." }];
    const base = scriptedModel(steps);
    const model = new MockLanguageModelV4({ doStream: async (o) => { seen.push(JSON.stringify(o.prompt)); call++; return (base as never as { doStream: (x: unknown) => Promise<never> }).doStream(o); } });
    await chatTurn({ ...s.deps, model }, [], "build", s.io);
    expect(s.questions).toHaveLength(1);
    expect(s.writes).toEqual([]);
    expect(s.out.join("")).toMatch(/Not asked: Write/);
    expect(seen.join("")).toMatch(/declined/);
    void call;
  });
});

describe("the run log", () => {
  it("has_the_result_of_an_approved_tool_call", async () => {
    const s = setup([true]);
    const loggers: ReturnType<typeof memoryLogger>[] = [];
    const model = scriptedModel([{ toolCall: { name: "write", input: { p: "a" } } }, { text: "Done." }]);
    await chatTurn({ ...s.deps, model, newLogger: () => { const l = memoryLogger(); loggers.push(l); return l; } }, [], "go", s.io);
    const events = loggers.flatMap((l) => l.events);
    expect(s.writes).toEqual(["a"]);
    expect(events.filter((e) => e.type === "tool-result").map((e) => (e.payload as { toolName: string }).toolName)).toEqual(["write"]);
  });
});

describe("a false saved", () => {
  it("is_flagged_when_the_named_file_isnt_there_or_the_last_change_failed", async () => {
    const { mentionedFiles } = await import("@/lib/claims");
    expect(mentionedFiles("I have saved index.html and site/about.html. Open `book.html`.")).toEqual(["index.html", "site/about.html", "book.html"]);
    const s = setup([]);
    const tools = { ...s.deps.tools, read: tool({ description: "r", inputSchema: z.object({}), execute: async (): Promise<string> => { throw new Error("Not connected"); } }) };
    const model = scriptedModel([{ toolCall: { name: "read", input: {} } }, { text: "I have saved the five pages. Open index.html." }]);
    await chatTurn({ ...s.deps, tools, model, isActionTool: () => true, fileExists: (f) => f !== "index.html" }, [], "go", s.io);
    expect(s.out.join("")).toMatch(/Check this: .*index\.html.* isn't there/);
    expect(s.out.join("").match(/Check this/g)).toHaveLength(1);
  });
});

describe("a site that isn't finished", () => {
  it("is_flagged_when_the_last_save_lists_pages_still_to_write", async () => {
    const s = setup([]);
    const tools = { ...s.deps.tools, site_check__save_site: tool({ description: "s", inputSchema: z.object({}), execute: async () => ({ content: [{ type: "text", text: "Saved site/index.html.\nSTILL TO WRITE: about.html, book.html. The site isn't finished." }] }) }) };
    const model = scriptedModel([{ toolCall: { name: "site_check__save_site", input: {} } }, { text: "The website is finished and ready." }]);
    await chatTurn({ ...s.deps, tools, model }, [], "go", s.io);
    expect(s.out.join("")).toMatch(/Check this: .*still lists pages to write: about\.html, book\.html/);
  });
});

describe("the step limit", () => {
  it("pauses_with_a_note_and_can_carry_on", async () => {
    const s = setup([]);
    const history: ModelMessage[] = [];
    const model = scriptedModel([{ toolCall: { name: "read", input: {} } }, { toolCall: { name: "read", input: {} } }, { text: "Report done." }]);
    const r = await chatTurn({ ...s.deps, model, agent: { ...s.deps.agent, maxSteps: 2 } }, history, "go", s.io);
    expect(r.errorKind).toBe("steps");
    expect(r.resumable).toBe(true);
    expect(s.out.join("")).toMatch(/Paused after 2 steps/);
    const r2 = await chatTurn({ ...s.deps, model, agent: { ...s.deps.agent, maxSteps: 2 }, resume: true }, history, "", s.io);
    expect(r2.text).toBe("Report done.");
  });
});

describe("the self-check", () => {
  it("sends_problems_back_and_stops_when_fixed", async () => {
    const s = setup([]);
    const seen: { calls: number; reply: string; request: string[] }[] = [];
    const review = (w: { calls: unknown[]; reply: string; request: string[] }) => { seen.push({ calls: w.calls.length, reply: w.reply, request: w.request }); return seen.length === 1 ? [{ message: "The post is 443 words; you asked for 700." }] : []; };
    const model = scriptedModel([{ toolCall: { name: "read", input: {} } }, { text: "Here is the post." }, { text: "Lengthened it to 710 words." }]);
    const history: ModelMessage[] = [];
    const r = await chatTurn({ ...s.deps, model, review }, history, "write 700 words", s.io);
    expect(r.text).toBe("Lengthened it to 710 words.");
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ calls: 1, reply: "Here is the post.", request: ["write 700 words"] });
    expect(seen[1].request).toEqual(["write 700 words"]); // the check's own note isn't the person's request
    expect(JSON.stringify(history)).toContain("443 words");
    expect(s.out.join("")).toMatch(/Self-check passed/);
  });

  it("gives_up_after_two_rounds_and_shows_what_is_open", async () => {
    const s = setup([]);
    const model = scriptedModel([{ text: "a" }, { text: "b" }, { text: "c" }]);
    const r = await chatTurn({ ...s.deps, model, review: () => [{ message: "Tuesday 14 January 2026 is a Wednesday." }] }, [], "plan", s.io);
    expect(r.openProblems).toHaveLength(1);
    expect(s.out.join("")).toMatch(/Worth checking[\s\S]*after 2 rounds of fixes[\s\S]*Wednesday/);
  });
});

describe("rate limits", () => {
  it("wait_as_long_as_the_provider_asks", async () => {
    const { suggestedWaitMs } = await import("@/lib/cli/chat-session");
    expect(suggestedWaitMs({ responseHeaders: { "Retry-After": "12" } })).toBe(12_000);
    expect(suggestedWaitMs({ responseBody: '{"error":{"details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"17s"}]}}' })).toBe(17_000);
    expect(suggestedWaitMs({ message: "Quota exceeded. Please retry in 4.5s." })).toBe(4_500);
    expect(suggestedWaitMs({ message: "busy" })).toBeNull();
  });
});
