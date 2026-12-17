import { describe, it, expect } from "vitest";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { runProbes, PROBES } from "@/lib/probe";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
const text = (t: string) => [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: t }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }];
const call = (name: string, input: unknown) => [{ type: "tool-call", toolCallId: `c-${Math.random()}`, toolName: name, input: JSON.stringify(input) }, { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];

/** A model that does the right thing for each probe, optionally writing tool calls as text. */
function competent(asText = false) {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const p = JSON.stringify(prompt);
      const results = prompt.filter((m) => m.role === "tool").length;
      const c = (name: string, input: unknown) => asText ? text(`<tool_call>${JSON.stringify({ name, arguments: input })}</tool_call>`) : call(name, input);
      let chunks;
      if (p.includes("weather")) chunks = results ? text("It is 21°C in Oslo.") : c("get_weather", { city: "Oslo" });
      else if (p.includes("orders")) chunks = results === 0 ? c("lookup_user", { name: "Alice" }) : results === 1 ? c("get_orders", { userId: "u-42" }) : text("Alice has 3 orders.");
      else if (p.includes("alarm")) chunks = results ? text("Alarm set.") : c("set_alarm", { hour: 7, label: "gym" });
      else chunks = text("4");
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
    },
  });
}

const textOnly = () => new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks: text("I cannot use tools, sorry. 4") as never[] }) }) });

describe("model capability probe", () => {
  it("passes_every_probe_for_a_model_that_calls_tools_correctly", async () => {
    const r = await runProbes(competent());
    expect(r.map((x) => [x.id, x.pass])).toEqual(PROBES.map((p) => [p.id, true]));
    expect(r.every((x) => x.repaired === 0)).toBe(true);
  });

  it("counts_calls_that_only_worked_because_text_was_repaired", async () => {
    const r = await runProbes(competent(true));
    expect(r.filter((x) => x.pass).length).toBe(PROBES.length);
    expect(r.find((x) => x.id === "single-call")!.repaired).toBe(1);
  });

  it("fails_tool_probes_for_a_model_that_never_calls_tools_but_passes_restraint", async () => {
    const r = Object.fromEntries((await runProbes(textOnly())).map((x) => [x.id, x.pass]));
    expect(r).toMatchObject({ "single-call": false, "no-tool-needed": true, chain: false, "typed-args": false });
  });
});
