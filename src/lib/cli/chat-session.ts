import { PROVIDERS } from "../providers";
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
  /** Print "still waiting" after this long without output (default 15 s). */
  waitNoticeMs?: number;
  /** Give up after this long with nothing from the model (default 3 minutes). */
  stallMs?: number;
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
/**
 * Turn the errors beginners hit most into what to do next: a used-up free quota or rate
 * limit, a model the key can't use, a refused key. Anything else is shown as the provider said it.
 */
export function explainModelError(e: unknown, agent: { name?: string; model: { provider?: string; modelId?: string } }): string {
  const err = e as { message?: string; statusCode?: number; lastError?: unknown };
  if (err?.lastError && !err.statusCode) return explainModelError(err.lastError, agent); // retries exhausted
  const msg = err?.message ?? String(e);
  const status = err?.statusCode;
  const { provider = "", modelId = "" } = agent.model;
  const label = PROVIDERS.find((p) => p.id === provider)?.label ?? provider;
  const others = PROVIDERS.find((p) => p.id === provider)?.models.filter((m) => m !== modelId) ?? [];
  if (status === 429 || /quota|rate.?limit|resource has been exhausted|too many requests/i.test(msg)) {
    return `${label} says you've reached a usage limit (${msg.split("\n")[0]}). Free tiers allow only a few requests a minute and a daily total: wait a minute and try again, or use another model with ${BIN_EDIT(agent.name)} --model <provider:model>.`;
  }
  if (status === 401 || status === 403 || /api key not valid|invalid.{0,10}api.?key|incorrect api key|unauthori[sz]ed/i.test(msg)) {
    return `${label} refused your key (${msg.split("\n")[0]}). Save a new one with: agent-builder setup`;
  }
  if (status === 404 || /model.*(not found|does not exist|not supported|no access)|not found for api version|unknown model/i.test(msg)) {
    const alt = others[0] ? ` Try: ${BIN_EDIT(agent.name)} --model ${provider}:${others[0]}` : "";
    return `Your ${label} key can't use the model "${modelId}" (${msg.split("\n")[0]}). It may be misspelled, retired, or not included in your plan; free tiers often leave out "pro" and preview models.${alt}`;
  }
  return msg;
}
const BIN_EDIT = (name?: string) => `agent-builder edit "${name ?? "<agent>"}"`;

export interface TurnResult { text: string; error: string | null; usage: { input: number; output: number } }

export async function chatTurn(d: ChatDeps, history: ModelMessage[], userText: string, io: TerminalIO): Promise<TurnResult> {
  history.push({ role: "user", content: userText });
  let text = "";
  const usage = { input: 0, output: 0 };
  let shownAnything = false;
  const modelName = (d.agent as { model: { modelId?: string } }).model.modelId ?? "the model";
  for (let round = 0; round < MAX_APPROVAL_ROUNDS; round++) {
    let error: string | null = null;
    const logger = d.newLogger();
    const stall = new AbortController();
    const signal = d.abortSignal ? AbortSignal.any([d.abortSignal, stall.signal]) : stall.signal;
    const r = runAgent({
      model: d.model, agent: d.agent, skills: d.skills, tools: d.tools, approvalRequired: d.approvalRequired,
      messages: [...history], logger, approvalSecret: d.approvalSecret, isActionTool: d.isActionTool, abortSignal: signal,
    });
    const requests: { approvalId: string; toolName: string; input: unknown }[] = [];
    let lineOpen = false;
    const newline = () => { if (lineOpen) { io.write("\n"); lineOpen = false; } };
    // Never wait in silence: say so while the model (or a retry after a rate limit) takes long.
    let lastOutput = Date.now();
    let lastPart = Date.now();
    const waitMs = d.waitNoticeMs ?? 15_000;
    const stallMs = d.stallMs ?? 180_000;
    const timer = setInterval(() => {
      if (Date.now() - lastPart >= stallMs && !stall.signal.aborted) stall.abort();
      if (Date.now() - lastOutput < waitMs) return;
      newline();
      io.write(style.dim(`  (still waiting for ${modelName}… Ctrl+C stops)\n`));
      lastOutput = Date.now();
    }, Math.min(waitMs, 1_000));
    const stalledMessage = () => `No answer from ${modelName} for ${Math.round(stallMs / 1000)} seconds, so this message was stopped. The service may be overloaded or your free quota used up: try again in a minute, or another model with agent-builder edit <agent> --model provider:model`;
    let thinkingShown = false;
    let finishReason = "";
    try {
      for await (const part of r.stream) {
        lastOutput = lastPart = Date.now();
        switch (part.type) {
          case "text-delta":
            if (!part.text) break;
            io.write(part.text);
            shownAnything = true;
            lineOpen = !part.text.endsWith("\n");
            break;
          case "reasoning-start":
            if (!thinkingShown) { newline(); io.write(style.dim("  (thinking…)\n")); thinkingShown = true; }
            break;
          case "finish-step":
            finishReason = part.finishReason;
            break;
          case "abort":
            error = stall.signal.aborted ? stalledMessage() : "Stopped.";
            break;
          case "tool-call":
            shownAnything = true;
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
            error = explainModelError(part.error, d.agent as never);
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
      error ??= stall.signal.aborted ? stalledMessage() : d.abortSignal?.aborted ? "Stopped." : explainModelError(e, d.agent as never); // keep the provider's own error over the SDK's follow-up one
    } finally {
      clearInterval(timer);
    }
    if (!error && requests.length === 0 && !shownAnything && !text.trim()) {
      error = finishReason === "content-filter" ? `${modelName} blocked this answer (a safety filter). Try rewording the message.`
        : finishReason === "length" ? `${modelName} hit its output limit before answering. Try a shorter request, or another model.`
        : `${modelName} sent back an empty answer${finishReason ? ` (finish reason: ${finishReason})` : ""}. Try again, or try another model with: agent-builder edit <agent> --model provider:model`;
    }
    if (error) {
      logger.finish({ status: "error", steps: 0, inputTokens: usage.input, outputTokens: usage.output, error }); // no-op if the run already finished
      newline();
      io.write(error === "Stopped." ? style.yellow("Stopped.\n") : style.red(`Error: ${error}\n`));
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
