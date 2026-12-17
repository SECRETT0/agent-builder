import { tool, type LanguageModel, type ToolSet } from "ai";
import { z } from "zod";
import { runAgent, type RunLogger } from "./agent-runtime";

/**
 * A small, fixed suite that shows whether a model can drive an agent here: call a tool,
 * hold back when no tool is needed, chain two calls, and fill typed arguments. It runs
 * through the same runAgent loop as chat (so text tool-call repair and the loop breaker
 * apply), against in-process fake tools. Passing it is necessary, not sufficient: real
 * agents have more tools and longer prompts.
 */
export interface ProbeResult { id: string; label: string; pass: boolean; repaired: number; detail: string; ms: number }

interface Probe {
  id: string;
  label: string;
  prompt: string;
  tools: (calls: { name: string; input: any }[]) => ToolSet;
  check: (text: string, calls: { name: string; input: any }[]) => string | null; // null = pass, else why it failed
}

const record = (calls: { name: string; input: any }[], name: string, out: unknown) => async (input: any) => {
  calls.push({ name, input });
  return out;
};

export const PROBES: Probe[] = [
  {
    id: "single-call",
    label: "Calls a tool",
    prompt: "What's the weather in Oslo right now? Use the get_weather tool.",
    tools: (c) => ({
      get_weather: tool({ description: "Current weather for a city", inputSchema: z.object({ city: z.string() }), execute: record(c, "get_weather", { city: "Oslo", tempC: 21 }) }),
    }),
    check: (text, calls) =>
      !calls.some((x) => x.name === "get_weather" && /oslo/i.test(String(x.input?.city))) ? "did not call get_weather for Oslo"
        : !/21/.test(text) ? "did not use the tool result (21°C) in its answer" : null,
  },
  {
    id: "no-tool-needed",
    label: "Holds back when no tool is needed",
    prompt: "What is 2 + 2? Reply with just the number.",
    tools: (c) => ({
      get_weather: tool({ description: "Current weather for a city", inputSchema: z.object({ city: z.string() }), execute: record(c, "get_weather", { tempC: 21 }) }),
    }),
    check: (text, calls) => (calls.length ? "called a tool it did not need" : !/\b4\b/.test(text) ? "wrong answer" : null),
  },
  {
    id: "chain",
    label: "Chains two calls",
    prompt: "How many orders does the user named Alice have? Look her up first, then get her orders.",
    tools: (c) => ({
      lookup_user: tool({ description: "Find a user id by name", inputSchema: z.object({ name: z.string() }), execute: record(c, "lookup_user", { id: "u-42", name: "Alice" }) }),
      get_orders: tool({ description: "Count orders for a user id", inputSchema: z.object({ userId: z.string() }), execute: record(c, "get_orders", { userId: "u-42", count: 3 }) }),
    }),
    check: (text, calls) =>
      !calls.some((x) => x.name === "get_orders" && x.input?.userId === "u-42") ? "did not pass the looked-up id (u-42) to get_orders"
        : !/\b3\b|three/i.test(text) ? "did not report the count (3)" : null,
  },
  {
    id: "typed-args",
    label: "Fills typed arguments",
    prompt: "Set an alarm for 7am labelled gym.",
    tools: (c) => ({
      set_alarm: tool({
        description: "Set an alarm",
        inputSchema: z.object({ hour: z.number().int().min(0).max(23).describe("Hour, 24h clock"), label: z.string() }),
        execute: record(c, "set_alarm", { ok: true }),
      }),
    }),
    check: (_text, calls) => {
      const a = calls.find((x) => x.name === "set_alarm");
      return !a ? "did not call set_alarm" : a.input.hour !== 7 ? `wrong hour (${JSON.stringify(a.input.hour)})` : null;
    },
  },
];

export async function runProbes(model: LanguageModel, timeoutMs = 120_000): Promise<ProbeResult[]> {
  const results: ProbeResult[] = [];
  for (const p of PROBES) {
    const calls: { name: string; input: any }[] = [];
    let repaired = 0;
    let failure: string | null = null;
    const logger: RunLogger = {
      event: (type, payload) => {
        if (type === "tool-call-repaired") repaired++;
        if (type === "error") failure = (payload as { message: string }).message;
      },
      finish: () => {},
    };
    const started = Date.now();
    let text = "";
    try {
      const r = runAgent({
        model, logger, skills: [], approvalRequired: [], tools: p.tools(calls),
        agent: { systemPrompt: "You are a precise assistant. Use tools when they are needed.", maxSteps: 5, model: { temperature: 0 } },
        messages: [{ role: "user", content: p.prompt }],
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
      text = await r.text;
    } catch (e) {
      failure = (e as Error).message;
    }
    const why = failure ?? p.check(text, calls);
    results.push({ id: p.id, label: p.label, pass: why === null, repaired, detail: why ?? "ok", ms: Date.now() - started });
  }
  return results;
}
