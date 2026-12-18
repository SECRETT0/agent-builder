import { describe, it, expect, afterEach } from "vitest";
import http from "node:http";
import { tool } from "ai";
import { z } from "zod";
import { getModel, listCompatibleModels, localProviderUrl } from "@/lib/models";
import { PROVIDERS } from "@/lib/providers";
import { runAgent } from "@/lib/agent-runtime";
import { memoryLogger } from "./helpers";

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

describe("model factory", () => {
  it("builds_a_model_for_every_provider_in_the_catalog_once_its_key_is_set", () => {
    for (const p of PROVIDERS) {
      if (p.envKey) process.env[p.envKey] = "test-key";
      const m = getModel({ provider: p.id, modelId: p.models[0] ?? "local-model", temperature: 0 }) as { modelId: string };
      expect(m.modelId, p.id).toBe(p.models[0] ?? "local-model");
    }
  });

  it("names_the_missing_key", () => {
    for (const p of PROVIDERS.filter((x) => x.envKey)) {
      delete process.env[p.envKey!];
      expect(() => getModel({ provider: p.id, modelId: "x", temperature: 0 }), p.id).toThrow(p.envKey!);
    }
  });

  it("treats_only_ollama_and_openai_compatible_as_local", () => {
    expect(PROVIDERS.filter((p) => localProviderUrl(p.id) !== null).map((p) => p.id)).toEqual(["ollama", "openai-compatible"]);
  });
});

describe("OpenAI-compatible local server", () => {
  it("lists_its_models_and_drives_a_tool_call_through_the_agent_loop", async () => {
    let calls = 0;
    const server = http.createServer((req, res) => {
      if (req.url === "/v1/models") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ data: [{ id: "qwen3-8b" }] })); }
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const first = calls++ === 0;
        res.setHeader("content-type", "text/event-stream");
        const chunk = (delta: object, finish: string | null) =>
          `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "qwen3-8b", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
        if (first) {
          res.write(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "get_weather", arguments: '{"city":"Oslo"}' } }] }, null));
          res.write(chunk({}, "tool_calls"));
        } else {
          res.write(chunk({ role: "assistant", content: "21C in Oslo." }, null));
          res.write(chunk({}, "stop"));
        }
        res.end("data: [DONE]\n\n");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.OPENAI_COMPATIBLE_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    try {
      expect(await listCompatibleModels()).toEqual({ models: ["qwen3-8b"], error: null });
      const seen: unknown[] = [];
      const r = runAgent({
        model: getModel({ provider: "openai-compatible", modelId: "qwen3-8b", temperature: 0 }),
        agent: { systemPrompt: "s", maxSteps: 4, model: { temperature: 0 } }, skills: [], approvalRequired: [], logger: memoryLogger(),
        tools: { get_weather: tool({ description: "w", inputSchema: z.object({ city: z.string() }), execute: async (i) => { seen.push(i); return { tempC: 21 }; } }) },
        messages: [{ role: "user", content: "weather in Oslo?" }],
      });
      expect(await r.text).toBe("21C in Oslo.");
      expect(seen).toEqual([{ city: "Oslo" }]);
    } finally {
      server.close();
    }
  });
});
