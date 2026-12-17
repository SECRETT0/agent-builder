/**
 * Recover tool calls that a model wrote as text instead of using the tool-calling API.
 * Small local models often do this (Hermes/Qwen <tool_call> tags, bare JSON, ```json
 * fences, Mistral's [TOOL_CALLS]). Only names of tools the agent actually has are
 * accepted, and bare JSON only counts when it is the whole reply, so prose that merely
 * mentions a call is left alone.
 */
export interface RecoveredCall { toolName: string; input: unknown }

function tryJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return undefined; }
}

function normalize(obj: unknown, names: Set<string>): RecoveredCall | null {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const inner = (o.function && typeof o.function === "object" ? o.function : o) as Record<string, unknown>;
  const name = inner.name ?? inner.tool ?? inner.tool_name;
  if (typeof name !== "string" || !names.has(name)) return null;
  let args: unknown = inner.arguments ?? inner.parameters ?? inner.args ?? inner.input ?? {};
  if (typeof args === "string") args = tryJson(args) ?? null;
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  return { toolName: name, input: args };
}

function fromValue(v: unknown, names: Set<string>): RecoveredCall[] {
  const list = Array.isArray(v) ? v : [v];
  const calls = list.map((x) => normalize(x, names));
  return calls.every(Boolean) ? (calls as RecoveredCall[]) : [];
}

export function parseTextToolCalls(text: string, toolNames: string[]): RecoveredCall[] {
  const names = new Set(toolNames);
  const body = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!body) return [];

  // 1. <tool_call>…</tool_call> tags, anywhere in the text.
  const tagged = [...body.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)];
  if (tagged.length) {
    const calls = tagged.flatMap((m) => fromValue(tryJson(m[1]), names));
    return calls.length === tagged.length ? calls : [];
  }

  // 2. The whole reply is a call: bare JSON, a ```json fence, or [TOOL_CALLS] [...].
  const unwrapped = body
    .replace(/^\[TOOL_CALLS\]\s*/i, "")
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1")
    .trim();
  if (!/^[[{]/.test(unwrapped)) return [];
  return fromValue(tryJson(unwrapped), names);
}

import type { LanguageModelMiddleware } from "ai";

type Part = { type: string; [k: string]: unknown };

/**
 * Language-model middleware that turns text-written tool calls into real ones.
 * Streaming: text that starts like a call ({, [, <, `) is held back until the step ends;
 * anything else streams through untouched. If the held text parses as a call to a known
 * tool, tool-call parts are emitted instead of the text.
 */
export function textToolCallRepair(onRepair?: (call: RecoveredCall) => void): LanguageModelMiddleware {
  const toolNamesOf = (params: { tools?: { type: string; name: string }[] }) =>
    (params.tools ?? []).filter((t) => t.type === "function").map((t) => t.name);
  let seq = 0;
  const callPart = (c: RecoveredCall) => ({
    type: "tool-call", toolCallId: `recovered-${Date.now().toString(36)}-${seq++}`, toolName: c.toolName, input: JSON.stringify(c.input),
  });

  return {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate, params }) => {
      const result = await doGenerate();
      const names = toolNamesOf(params as never);
      const content = result.content as Part[];
      if (!names.length || content.some((p) => p.type === "tool-call")) return result;
      const text = content.filter((p) => p.type === "text").map((p) => p.text as string).join("");
      const calls = parseTextToolCalls(text, names);
      if (!calls.length) return result;
      calls.forEach((c) => onRepair?.(c));
      return {
        ...result,
        content: [...content.filter((p) => p.type !== "text"), ...calls.map(callPart)] as typeof result.content,
        finishReason: { ...result.finishReason, unified: "tool-calls" },
      };
    },
    wrapStream: async ({ doStream, params }) => {
      const { stream, ...rest } = await doStream();
      const names = toolNamesOf(params as never);
      if (!names.length) return { stream, ...rest };

      let mode: "undecided" | "pass" | "hold" = "undecided";
      let sawNativeCall = false;
      const held: Part[] = [];
      let text = "";

      const transform = new TransformStream<Part, Part>({
        transform(part, ctl) {
          if (part.type === "tool-call") sawNativeCall = true;
          const isText = part.type === "text-start" || part.type === "text-delta" || part.type === "text-end";
          if (part.type === "finish") {
            const calls = !sawNativeCall && mode === "hold" ? parseTextToolCalls(text, names) : [];
            if (calls.length) {
              calls.forEach((c) => { onRepair?.(c); ctl.enqueue(callPart(c)); });
              ctl.enqueue({ ...part, finishReason: { ...(part.finishReason as object), unified: "tool-calls" } });
            } else {
              held.forEach((p) => ctl.enqueue(p));
              ctl.enqueue(part);
            }
            held.length = 0;
            return;
          }
          if (!isText || mode === "pass") return ctl.enqueue(part);
          if (part.type === "text-delta") {
            text += part.delta as string;
            if (mode === "undecided" && text.trim()) {
              mode = /^[{[<`]/.test(text.trimStart()) ? "hold" : "pass";
              if (mode === "pass") {
                held.forEach((p) => ctl.enqueue(p));
                held.length = 0;
                return ctl.enqueue(part);
              }
            }
          }
          held.push(part);
        },
        flush(ctl) {
          held.forEach((p) => ctl.enqueue(p));
        },
      });
      return { stream: (stream as ReadableStream<Part>).pipeThrough(transform) as typeof stream, ...rest };
    },
  };
}
