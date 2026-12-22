import {
  streamText, tool, isStepCount, wrapLanguageModel,
  type LanguageModel, type ModelMessage, type ToolSet, type StepResult,
} from "ai";
import { z } from "zod";
import { getSkill, readSkillFile, type ParsedSkill } from "./skills";
import type { RunEventType, RunStatus } from "./types";
import { textToolCallRepair } from "./text-tool-calls";
import { withoutImages } from "./mcp-tools";
import { findUnbackedClaim, type ToolOutcome } from "./claims";

export function buildSystemPrompt(
  systemPrompt: string,
  skills: Pick<ParsedSkill, "name" | "description">[],
  preload: Pick<ParsedSkill, "name" | "instructions">[] = [],
): string {
  const base = systemPrompt.trim();
  if (skills.length === 0) return base;
  const loaded = new Set(preload.map((p) => p.name));
  const rest = skills.filter((s) => !loaded.has(s.name));
  const full = preload.map((p) => `## Skill: ${p.name}\nThese are the full instructions for your ${p.name} skill; there is no need to load it.\n\n${p.instructions.trim()}`).join("\n\n");
  if (rest.length === 0) return `${base}\n\n${full}`.trim();
  const list = rest.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return `${base}${full ? `\n\n${full}` : ""}

## Skills
You have these skills. Each line is only a summary. When a request matches a skill, call the \`load_skill\` tool with its name to get the full instructions before you act, then follow them.
${list}`.trim();
}

/** Models guess the year otherwise (copyright lines, "this year", deadlines). Local date, no time, so prompts stay cacheable within a day. */
export function todayLine(d: Date): string {
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()];
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()];
  return `Today's date is ${iso} (${day} ${d.getDate()} ${month} ${d.getFullYear()}).`; // fixed wording: ICU differs between machines
}

/** Tools that give the model progressive access to attached skills. */
export function buildSkillTools(skillsDir: string, attached: string[]): ToolSet {
  if (attached.length === 0) return {};
  const names = z.enum(attached as [string, ...string[]]);
  return {
    load_skill: tool({
      description: "Load the full instructions for one of your skills. Call this before using a skill.",
      inputSchema: z.object({ name: names.describe("Skill name from the Skills list") }),
      execute: async ({ name }) => {
        const s = getSkill(skillsDir, name);
        if (!s) throw new Error(`Skill "${name}" was not found on disk`);
        return { name: s.name, instructions: s.instructions, files: s.files };
      },
    }),
    read_skill_file: tool({
      description: "Read an extra file bundled with a skill, such as a template or reference. Paths come from load_skill's `files`. Skill files open only with this tool, not with file or folder tools.",
      inputSchema: z.object({ name: names, path: z.string() }),
      execute: async ({ name, path }) => ({ path, content: readSkillFile(skillsDir, name, path) }),
    }),
  };
}

export interface RunLogger {
  event(type: RunEventType, payload: unknown): void;
  finish(p: { status: RunStatus; steps: number; inputTokens: number; outputTokens: number; error?: string | null }): void;
}

export interface RunAgentOptions {
  model: LanguageModel;
  agent: { systemPrompt: string; maxSteps: number; model: { temperature: number } };
  skills: Pick<ParsedSkill, "name" | "description">[];
  /** Skills whose full instructions go straight into the system prompt (no load_skill round trip). */
  preload?: Pick<ParsedSkill, "name" | "instructions">[];
  tools: ToolSet;
  /** Tool names that must be approved by the user before they run. */
  approvalRequired: string[];
  messages: ModelMessage[];
  logger: RunLogger;
  approvalSecret?: string;
  abortSignal?: AbortSignal;
  /** Tools that change things (for the claim check). Default: everything except the skill readers. */
  isActionTool?: (toolName: string) => boolean;
  /** Passed to streamText. The terminal chat sets 0 and retries itself, so it can say so. */
  maxRetries?: number;
  /** The date the model is told it is (default: now). */
  now?: Date;
  /** Called after each finished step with the messages produced so far in this run. */
  onStepMessages?: (messages: ModelMessage[]) => void;
}

const SKILL_TOOLS = new Set(["load_skill", "read_skill_file"]);

/** Tool calls the user denied in this request's approval responses. */
function deniedInInput(messages: ModelMessage[]): ToolOutcome[] {
  const toolNameByApproval = new Map<string, string>();
  const nameByCall = new Map<string, string>();
  for (const m of messages) {
    if (m.role !== "assistant" || typeof m.content === "string") continue;
    for (const p of m.content as { type: string; toolCallId?: string; toolName?: string; approvalId?: string }[]) {
      if (p.type === "tool-call" && p.toolCallId && p.toolName) nameByCall.set(p.toolCallId, p.toolName);
      if (p.type === "tool-approval-request" && p.approvalId && p.toolCallId) toolNameByApproval.set(p.approvalId, nameByCall.get(p.toolCallId) ?? "");
    }
  }
  const last = messages.at(-1);
  if (!last || last.role !== "tool") return [];
  return (last.content as { type: string; approvalId?: string; approved?: boolean }[])
    .filter((p) => p.type === "tool-approval-response" && p.approved === false)
    .map((p) => ({ toolName: toolNameByApproval.get(p.approvalId!) ?? "a tool", outcome: "denied" as const }));
}

/** Wrap each tool's execute so the claim check knows what really ran in this request. */
/**
 * Records every tool run's outcome, and logs its result or error. Logged here rather than from
 * the step, because a tool the person approved runs at the start of the next request, before
 * any step, and would otherwise leave no trace in the run log.
 */
function recordOutcomes(tools: ToolSet, outcomes: ToolOutcome[], logger: RunLogger, ran: Set<string>): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => {
      const exec = t.execute;
      if (!exec) return [name, t];
      return [name, {
        ...t,
        execute: async (input: unknown, opts: unknown) => {
          const toolCallId = (opts as { toolCallId?: string } | undefined)?.toolCallId;
          if (toolCallId) ran.add(toolCallId);
          try {
            const out = await (exec as (i: unknown, o: unknown) => unknown)(input, opts);
            outcomes.push({ toolName: name, outcome: "success" });
            logger.event("tool-result", { toolCallId, toolName: name, output: withoutImages(out) });
            return out;
          } catch (e) {
            outcomes.push({ toolName: name, outcome: "error" });
            logger.event("tool-error", { toolCallId, toolName: name, error: String(e) });
            throw e;
          }
        },
      }];
    }),
  ) as ToolSet;
}

function logStep(logger: RunLogger, step: StepResult<ToolSet>, ran: Set<string>) {
  for (const part of step.content) {
    switch (part.type) {
      case "tool-call":
        logger.event("tool-call", { toolCallId: part.toolCallId, toolName: part.toolName, input: part.input });
        break;
      // tool-result and tool-error are logged when the tool runs (see recordOutcomes)
      case "tool-error": // e.g. input that failed the tool's schema, so the tool never ran
        if (!ran.has(part.toolCallId)) logger.event("tool-error", { toolCallId: part.toolCallId, toolName: part.toolName, error: String(part.error) });
        break;
      case "tool-approval-request":
        logger.event("approval-request", { toolCallId: part.toolCall.toolCallId, toolName: part.toolCall.toolName, input: part.toolCall.input });
        break;
    }
  }
  logger.event("step", {
    finishReason: step.finishReason,
    text: step.text,
    usage: { input: step.usage.inputTokens ?? 0, output: step.usage.outputTokens ?? 0 },
  });
}

export const LOOP_THRESHOLD = 3;

export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * Small models often get stuck calling the same tool with the same input. Returns the
 * repeated call when the last `threshold` tool calls across steps are identical.
 */
export function detectLoop(steps: { toolCalls: { toolName: string; input: unknown }[] }[], threshold = LOOP_THRESHOLD) {
  const calls = steps.flatMap((s) => s.toolCalls);
  if (calls.length < threshold) return null;
  const tail = calls.slice(-threshold).map((c) => `${c.toolName}:${stableJson(c.input)}`);
  return tail.every((k) => k === tail[0]) ? calls[calls.length - 1] : null;
}

/** The single agent loop: one streamText call with tool calling, bounded by maxSteps. */
export function runAgent(o: RunAgentOptions) {
  const toolApproval: Record<string, "user-approval"> = Object.fromEntries(
    o.approvalRequired.map((name) => [name, "user-approval" as const]),
  );
  let steps = 0;
  let pendingApproval = false;
  let loopLogged = false;
  const outcomes: ToolOutcome[] = deniedInInput(o.messages);
  const ran = new Set<string>(); // tool calls whose result or error was logged when they ran
  const isAction = o.isActionTool ?? ((n: string) => !SKILL_TOOLS.has(n));
  const baseInstructions = `${buildSystemPrompt(o.agent.systemPrompt, o.skills, o.preload)}\n\n${todayLine(o.now ?? new Date())}`;

  // Recover tool calls written as text (common with small local models); see text-tool-calls.ts.
  const model = wrapLanguageModel({
    model: o.model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: textToolCallRepair((c) => o.logger.event("tool-call-repaired", c)),
  });

  return streamText({
    model,
    ...(o.maxRetries !== undefined ? { maxRetries: o.maxRetries } : {}),
    instructions: baseInstructions,
    messages: o.messages,
    tools: recordOutcomes(o.tools, outcomes, o.logger, ran),
    temperature: o.agent.model.temperature,
    // Stop at the step limit, or if the model keeps looping even after tools were switched off.
    stopWhen: [isStepCount(o.agent.maxSteps), ({ steps }) => detectLoop(steps, LOOP_THRESHOLD + 1) !== null],
    prepareStep: ({ steps }) => {
      const loop = detectLoop(steps);
      if (!loop) return undefined;
      if (!loopLogged) {
        loopLogged = true;
        o.logger.event("loop-detected", { toolName: loop.toolName, input: loop.input, repeats: LOOP_THRESHOLD });
      }
      return {
        toolChoice: "none" as const,
        instructions: `${baseInstructions}\n\nNote from the runtime: you called \`${loop.toolName}\` with the same input ${LOOP_THRESHOLD} times in a row and got the same kind of result. Do not call tools again. Answer the user with what you have, or explain what is blocking you.`,
      };
    },
    toolApproval,
    experimental_toolApprovalSecret: o.approvalSecret,
    abortSignal: o.abortSignal,
    onStepEnd: (step) => {
      steps++;
      pendingApproval = step.content.some((p) => p.type === "tool-approval-request" && !p.isAutomatic);
      logStep(o.logger, step, ran);
      o.onStepMessages?.(step.response.messages as ModelMessage[]);
    },
    onEnd: (e) => {
      const claim = findUnbackedClaim(e.steps.at(-1)?.text ?? "", outcomes, isAction);
      if (claim) o.logger.event("unverified-claim", { message: claim });
      o.logger.event("finish", { finishReason: e.finishReason, stoppedBy: e.stoppedBy });
      o.logger.finish({
        status: pendingApproval ? "awaiting-approval" : "completed",
        steps,
        inputTokens: e.totalUsage.inputTokens ?? 0,
        outputTokens: e.totalUsage.outputTokens ?? 0,
      });
    },
    onError: ({ error }) => {
      const message = error instanceof Error ? error.message : String(error);
      o.logger.event("error", { message });
      o.logger.finish({ status: "error", steps, inputTokens: 0, outputTokens: 0, error: message });
    },
  });
}
