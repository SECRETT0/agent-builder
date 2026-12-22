import { describe, it, expect } from "vitest";
import { checkKey, setupWizard } from "@/lib/cli/setup";
import type { PromptIO } from "@/lib/cli/wizard";

function scripted(answers: string[]) {
  const out: string[] = [];
  const io: PromptIO = {
    write: (s) => { out.push(s); },
    ask: async (q) => { out.push(q); const a = answers.shift(); if (a === undefined) throw new Error(`no answer for: ${q}`); return a; },
  };
  return { io, out: () => out.join("") };
}
const respond = (status: number) => async (url: string | URL, init?: RequestInit) => {
  calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
  return new Response("{}", { status });
};
let calls: { url: string; headers: Record<string, string> }[] = [];

describe("checking a key", () => {
  it("sends_the_key_the_way_each_provider_expects", async () => {
    calls = [];
    expect(await checkKey("anthropic", "sk-ant-x", respond(200) as never)).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": "sk-ant-x", "anthropic-version": "2023-06-01" } });
    await checkKey("groq", "gsk_x", respond(200) as never);
    expect(calls[1].headers.Authorization).toBe("Bearer gsk_x");
  });
  it("tells_a_refused_key_from_a_failed_check", async () => {
    expect(await checkKey("openai", "bad", respond(401) as never)).toMatchObject({ ok: false, refused: true });
    expect(await checkKey("openai", "k", (async () => { throw new Error("getaddrinfo ENOTFOUND"); }) as never)).toMatchObject({ ok: false, refused: false });
  });
});

describe("first-run setup", () => {
  const base = { openUrl: () => {}, ollamaModels: async () => ({ models: [], error: null }) };

  it("asks_for_a_key_retries_a_refused_one_and_saves_a_good_one", async () => {
    const saved: Record<string, string> = {};
    let n = 0;
    const fetchFn = (async () => new Response("{}", { status: n++ === 0 ? 401 : 200 })) as never;
    const { io, out } = scripted(["3", "bad-key", "good-key"]); // 3 = Google Gemini
    const r = await setupWizard(io, { ...base, fetch: fetchFn, saveKey: (k, v) => { saved[k] = v; } });
    expect(r).toMatchObject({ provider: "google", modelId: "gemini-3.8-flash" });
    expect(saved).toEqual({ GOOGLE_GENERATIVE_AI_API_KEY: "good-key" });
    expect(out()).toContain("https://aistudio.google.com/app/apikey");
    expect(out()).toMatch(/refused/i);
  });

  it("for_ollama_explains_how_to_install_and_pull_when_nothing_is_there", async () => {
    const choices = (await import("@/lib/cli/setup")).SETUP_ORDER;
    const ollama = String(choices.indexOf("ollama") + 1);
    const { io, out } = scripted([ollama]);
    const r = await setupWizard(io, { ...base, fetch: (async () => new Response()) as never, saveKey: () => {}, ollamaModels: async () => ({ models: [], error: "fetch failed" }) });
    expect(r).toBeNull();
    expect(out()).toContain("https://ollama.com/download");
    expect(out()).toContain("ollama pull");
  });

  it("for_ollama_uses_an_installed_model", async () => {
    const choices = (await import("@/lib/cli/setup")).SETUP_ORDER;
    const { io } = scripted([String(choices.indexOf("ollama") + 1), ""]);
    const r = await setupWizard(io, { ...base, fetch: (async () => new Response()) as never, saveKey: () => {}, ollamaModels: async () => ({ models: ["qwen3:8b"], error: null }) });
    expect(r).toEqual({ provider: "ollama", modelId: "qwen3:8b" });
  });
});
