import type { LanguageModel, ModelMessage, ToolSet } from "ai";
import { runAgent, type RunAgentOptions, type RunLogger } from "../agent-runtime";

/**
 * One chat turn in the terminal, through the shared agent loop (runAgent). Text streams as it
 * arrives, tool calls are shown on their own lines, and any tool that asks first stops the
 * loop until the person answers y/n. Approvals are signed with the local approval secret,
 * so a crafted history can't approve itself.
 */
export interface TerminalIO {
  write(s: string): void;
  confirm(question: string): Promise<boolean>;
}

export interface ChatDeps {
  model: LanguageModel;
  agent: RunAgentOptions["agent"];
  skills: RunAgentOptions["skills"];
  tools: ToolSet;
  approvalRequired: string[];
  approvalSecret: string;
  isActionTool?: (name: string) => boolean;
  /** A logger per agent run (one turn can be several runs when approvals are needed). */
  newLogger: () => RunLogger;
  onDecision?: (d: { toolName: string; input: unknown; approved: boolean }) => void;
  abortSignal?: AbortSignal;
}

const MAX_APPROVAL_ROUNDS = 20;
const brief = (v: unknown, n = 160) => {
  const s = typeof v === "string" ? v : JSON.stringify(v) ?? "";
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

export const style = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  green: (s: string) => `\x1b[32m${s}\x1b[39m`,
};

/** Runs one user turn. `history` is extended in place with everything the turn produced. */
export interface TurnResult { text: string; error: string | null; usage: { input: number; output: number } }

export async function chatTurn(d: ChatDeps, history: ModelMessage[], userText: string, io: TerminalIO): Promise<TurnResult> {
  history.push({ role: "user", content: userText });
  let text = "";
  const usage = { input: 0, output: 0 };
  for (let round = 0; round < MAX_APPROVAL_ROUNDS; round++) {
    let error: string | null = null;
    const logger = d.newLogger();
    const r = runAgent({
      model: d.model, agent: d.agent, skills: d.skills, tools: d.tools, approvalRequired: d.approvalRequired,
      messages: [...history], logger, approvalSecret: d.approvalSecret, isActionTool: d.isActionTool, abortSignal: d.abortSignal,
    });
    const requests: { approvalId: string; toolName: string; input: unknown }[] = [];
    let lineOpen = false;
    const newline = () => { if (lineOpen) { io.write("\n"); lineOpen = false; } };
    try {
      for await (const part of r.stream) {
        switch (part.type) {
          case "text-delta":
            io.write(part.text);
            lineOpen = !part.text.endsWith("\n");
            break;
          case "tool-call":
            newline();
            io.write(style.dim(`  → ${part.toolName} ${brief(part.input)}\n`));
            break;
          case "tool-result":
            io.write(style.dim(`  ✓ ${part.toolName}: ${brief(part.output, 120)}\n`));
            break;
          case "tool-error":
            io.write(style.yellow(`  ✗ ${part.toolName}: ${brief(String(part.error), 200)}\n`));
            break;
          case "tool-approval-request":
            if (!part.isAutomatic) requests.push({ approvalId: part.approvalId, toolName: part.toolCall.toolName, input: part.toolCall.input });
            break;
          case "error":
            error = part.error instanceof Error ? part.error.message : String(part.error);
            break;
        }
      }
      newline();
      text = await r.text;
      history.push(...(await r.responseMessages));
      const u = await r.totalUsage;
      usage.input += u.inputTokens ?? 0;
      usage.output += u.outputTokens ?? 0;
    } catch (e) {
      error ??= (e as Error).message; // keep the provider's own error over the SDK's follow-up one
    }
    if (error) {
      newline();
      io.write(style.red(`Error: ${error}\n`));
      return { text, error, usage };
    }
    if (requests.length === 0) return { text, error: null, usage };

    const responses = [];
    for (const q of requests) {
      const approved = await io.confirm(`${style.bold("Allow")} ${q.toolName} ${brief(q.input, 400)}?`);
      d.onDecision?.({ toolName: q.toolName, input: q.input, approved });
      responses.push({ type: "tool-approval-response" as const, approvalId: q.approvalId, approved });
    }
    history.push({ role: "tool", content: responses });
  }
  io.write(style.yellow("Stopped: too many approval rounds in one turn.\n"));
  return { text, error: "too many approval rounds", usage };
}
