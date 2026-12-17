import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

const usage = (input: number, output: number) => ({
  inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: output, text: output, reasoning: undefined },
});

type Turn = { text: string } | { toolCall: { name: string; input: unknown; id?: string } };

function chunksFor(turn: Turn, i: number) {
  if ("text" in turn) {
    return [
      { type: "text-start", id: `t${i}` },
      { type: "text-delta", id: `t${i}`, delta: turn.text },
      { type: "text-end", id: `t${i}` },
      { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: usage(10, 5) },
    ];
  }
  return [
    {
      type: "tool-call",
      toolCallId: turn.toolCall.id ?? `call-${i}`,
      toolName: turn.toolCall.name,
      input: JSON.stringify(turn.toolCall.input),
    },
    { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage: usage(10, 5) },
  ];
}

/**
 * A scripted model: each call to the model plays the next turn. After the script runs out,
 * the last turn repeats, which makes "always calls a tool" easy to express.
 */
export function scriptedModel(turns: Turn[]) {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const turn = turns[Math.min(call, turns.length - 1)];
      const i = call++;
      return { stream: simulateReadableStream({ chunks: chunksFor(turn, i) as never[] }) };
    },
  });
}

export function memoryLogger() {
  const events: { type: string; payload: any }[] = [];
  let finished: any = null;
  return {
    events,
    get finished() { return finished; },
    event(type: string, payload: unknown) { events.push({ type, payload }); },
    finish(p: unknown) { finished = p; },
  };
}
