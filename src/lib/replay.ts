import type { LanguageModel, ModelMessage, ToolSet } from "ai";
import { runAgent, stableJson, type RunAgentOptions } from "./agent-runtime";

/**
 * Test and replay. A saved chat becomes a test case: the user's turns plus every tool call
 * the agent made and what came back. Replaying runs the same turns through the normal agent
 * loop, usually with another model or an edited skill, and compares the tool calls and cost.
 *
 * Replay never changes anything. A call that matches a recording (same tool, same input)
 * gets the recorded result, except skill reads, which always run live so an edited skill
 * takes effect. An unmatched call to a read-only tool runs live. An unmatched
 * call to a tool that needs approval is not run: the model gets an error instead.
 */

export interface RecordedCall {
  turn: number;
  toolName: string;
  input: unknown;
  outcome: "ok" | "error" | "denied";
  output?: unknown;
  error?: string;
}

export interface TestCase {
  turns: string[];
  calls: RecordedCall[];
  finalText: string;
}

export interface ReplayCall {
  turn: number;
  toolName: string;
  input: unknown;
  source: "recorded" | "live" | "blocked";
  outcome: "ok" | "error";
  output?: unknown;
  error?: string;
}

interface UIPart {
  type: string;
  text?: string;
  toolName?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

export function extractTestCase(messages: { role: string; parts: UIPart[] }[]): TestCase {
  const turns: string[] = [];
  const calls: RecordedCall[] = [];
  let finalText = "";
  for (const m of messages) {
    if (m.role === "user") {
      turns.push(m.parts.map((p) => (p.type === "text" ? p.text : "")).join(""));
      continue;
    }
    if (m.role !== "assistant") continue;
    const turn = Math.max(0, turns.length - 1);
    let text = "";
    for (const p of m.parts) {
      if (p.type === "text") text += p.text ?? "";
      const toolName = p.type === "dynamic-tool" ? p.toolName : p.type.startsWith("tool-") ? p.type.slice(5) : null;
      if (!toolName) continue;
      if (p.state === "output-available") calls.push({ turn, toolName, input: p.input, outcome: "ok", output: p.output });
      else if (p.state === "output-error") calls.push({ turn, toolName, input: p.input, outcome: "error", error: p.errorText ?? "error" });
      else if (p.state === "output-denied") calls.push({ turn, toolName, input: p.input, outcome: "denied" });
    }
    if (text) finalText = text;
  }
  if (turns.length === 0) throw new Error("This conversation has no user message to replay.");
  return { turns, calls, finalText };
}

type MsgPart = { type: string; text?: string; toolCallId?: string; toolName?: string; input?: unknown; output?: { type: string; value?: unknown } };

/** The same as extractTestCase, from the AI SDK model messages a terminal chat keeps. */
export function extractTestCaseFromModelMessages(messages: { role: string; content: string | MsgPart[] }[]): TestCase {
  const turns: string[] = [];
  const calls: RecordedCall[] = [];
  const pending = new Map<string, { turn: number; toolName: string; input: unknown }>();
  let finalText = "";
  for (const m of messages) {
    const parts: MsgPart[] = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    if (m.role === "user") {
      turns.push(parts.map((p) => (p.type === "text" ? p.text : "")).join(""));
      continue;
    }
    const turn = Math.max(0, turns.length - 1);
    if (m.role === "assistant") {
      const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("");
      if (text) finalText = text;
      for (const p of parts) if (p.type === "tool-call" && p.toolCallId) pending.set(p.toolCallId, { turn, toolName: p.toolName!, input: p.input });
    } else if (m.role === "tool") {
      for (const p of parts) {
        if (p.type !== "tool-result" || !p.toolCallId) continue;
        const call = pending.get(p.toolCallId);
        if (!call) continue;
        pending.delete(p.toolCallId);
        const o = p.output ?? { type: "json", value: null };
        if (o.type === "execution-denied") calls.push({ ...call, outcome: "denied" });
        else if (o.type === "error-text" || o.type === "error-json") calls.push({ ...call, outcome: "error", error: typeof o.value === "string" ? o.value : JSON.stringify(o.value) });
        else calls.push({ ...call, outcome: "ok", output: o.value });
      }
    }
  }
  if (turns.length === 0) throw new Error("This conversation has no user message to replay.");
  return { turns, calls, finalText };
}

/** Wrap tools so calls are answered from the recording, run live (read-only), or blocked. */
/** Skill readers always run live, so a replay uses the skill as it is on disk now. */
const ALWAYS_LIVE = new Set(["load_skill", "read_skill_file"]);

export function replayTools(tools: ToolSet, recorded: RecordedCall[], approvalRequired: string[], turnRef = { turn: 0 }) {
  const unused = recorded.map((r) => ({ r, key: `${r.toolName}:${stableJson(r.input)}`, used: false }));
  const calls: ReplayCall[] = [];
  const wrapped = Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [name, {
      ...t,
      execute: async (input: unknown, opts: unknown) => {
        const key = `${name}:${stableJson(input)}`;
        const base = { turn: turnRef.turn, toolName: name, input };
        const hit = ALWAYS_LIVE.has(name) ? undefined : unused.find((u) => !u.used && u.key === key);
        if (hit) {
          hit.used = true;
          const r = hit.r;
          if (r.outcome === "ok") {
            calls.push({ ...base, source: "recorded", outcome: "ok", output: r.output });
            return r.output;
          }
          const error = r.outcome === "denied" ? "The user denied this tool call." : r.error ?? "error";
          calls.push({ ...base, source: "recorded", outcome: "error", error });
          throw new Error(error);
        }
        if (approvalRequired.includes(name) || !t.execute) {
          const error = `Not run during replay: "${name}" needs approval and there is no recorded result for this input.`;
          calls.push({ ...base, source: "blocked", outcome: "error", error });
          throw new Error(error);
        }
        try {
          const output = await (t.execute as (i: unknown, o: unknown) => unknown)(input, opts);
          calls.push({ ...base, source: "live", outcome: "ok", output });
          return output;
        } catch (e) {
          calls.push({ ...base, source: "live", outcome: "error", error: (e as Error).message });
          throw e;
        }
      },
    }]),
  ) as ToolSet;
  return { tools: wrapped, calls };
}

export interface ReplayResult {
  calls: ReplayCall[];
  text: string;
  usage: { input: number; output: number };
  steps: number;
  error: string | null;
  events: { type: string; payload: unknown }[];
}

export async function runReplay(o: {
  model: LanguageModel;
  agent: RunAgentOptions["agent"];
  skills: RunAgentOptions["skills"];
  tools: ToolSet;
  approvalRequired: string[];
  testCase: TestCase;
  isActionTool?: (name: string) => boolean;
  abortSignal?: AbortSignal;
}): Promise<ReplayResult> {
  const turnRef = { turn: 0 };
  const { tools, calls } = replayTools(o.tools, o.testCase.calls, o.approvalRequired, turnRef);
  const messages: ModelMessage[] = [];
  const events: ReplayResult["events"] = [];
  const usage = { input: 0, output: 0 };
  let steps = 0;
  let text = "";
  let error: string | null = null;
  for (const [i, turnText] of o.testCase.turns.entries()) {
    turnRef.turn = i;
    messages.push({ role: "user", content: turnText });
    let failed: string | null = null;
    const r = runAgent({
      model: o.model, agent: o.agent, skills: o.skills, tools, messages: [...messages],
      // Nothing waits for a person during replay: replayTools already refuses unrecorded writes.
      approvalRequired: [],
      isActionTool: o.isActionTool,
      abortSignal: o.abortSignal,
      logger: {
        event: (type, payload) => {
          if (type === "tool-call-repaired" || type === "loop-detected" || type === "unverified-claim" || type === "error") events.push({ type, payload });
        },
        finish: (f) => {
          steps += f.steps;
          usage.input += f.inputTokens;
          usage.output += f.outputTokens;
          if (f.error) failed = f.error;
        },
      },
    });
    try {
      text = await r.text;
      messages.push(...(await r.responseMessages));
    } catch (e) {
      failed = (e as Error).message;
    }
    if (failed) {
      error = `Turn ${i + 1}: ${failed}`;
      break;
    }
  }
  return { calls, text, usage, steps, error, events };
}

export type DiffRow =
  | { kind: "same"; expected: { toolName: string; input: unknown }; actual: { toolName: string; input: unknown } }
  | { kind: "changed"; expected: { toolName: string; input: unknown }; actual: { toolName: string; input: unknown } }
  | { kind: "missing"; expected: { toolName: string; input: unknown } }
  | { kind: "extra"; actual: { toolName: string; input: unknown } };

/** Align two tool-call sequences by tool name (longest common subsequence), then compare inputs. */
export function diffToolCalls(expected: { toolName: string; input: unknown }[], actual: { toolName: string; input: unknown }[]): DiffRow[] {
  const n = expected.length, m = actual.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = expected[i].toolName === actual[j].toolName ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && expected[i].toolName === actual[j].toolName) {
      const same = stableJson(expected[i].input) === stableJson(actual[j].input);
      rows.push({ kind: same ? "same" : "changed", expected: expected[i], actual: actual[j] });
      i++; j++;
    } else if (i < n && (j >= m || lcs[i + 1][j] >= lcs[i][j + 1])) {
      rows.push({ kind: "missing", expected: expected[i++] });
    } else {
      rows.push({ kind: "extra", actual: actual[j++] });
    }
  }
  return rows;
}

export interface Price { inputPerMTok: number; outputPerMTok: number }

export function costOf(usage: { input: number; output: number }, price: Price | null): number | null {
  if (!price) return null;
  return (usage.input * price.inputPerMTok + usage.output * price.outputPerMTok) / 1_000_000;
}
