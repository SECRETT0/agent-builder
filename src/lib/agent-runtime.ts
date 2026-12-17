import {
  streamText, tool, isStepCount,
  type LanguageModel, type ModelMessage, type ToolSet, type StepResult,
} from "ai";
import { z } from "zod";
import { getSkill, readSkillFile, type ParsedSkill } from "./skills";
import type { RunEventType, RunStatus } from "./types";

export function buildSystemPrompt(systemPrompt: string, skills: Pick<ParsedSkill, "name" | "description">[]): string {
  const base = systemPrompt.trim();
  if (skills.length === 0) return base;
  const list = skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return `${base}

## Skills
You have these skills. Each line is only a summary. When a request matches a skill, call the \`load_skill\` tool with its name to get the full instructions before you act, then follow them.
${list}`.trim();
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
      description: "Read an extra file bundled with a skill, such as a template or reference. Paths come from load_skill's `files`.",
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
  tools: ToolSet;
  /** Tool names that must be approved by the user before they run. */
  approvalRequired: string[];
  messages: ModelMessage[];
  logger: RunLogger;
  approvalSecret?: string;
  abortSignal?: AbortSignal;
}

function logStep(logger: RunLogger, step: StepResult<ToolSet>) {
  for (const part of step.content) {
    switch (part.type) {
      case "tool-call":
        logger.event("tool-call", { toolCallId: part.toolCallId, toolName: part.toolName, input: part.input });
        break;
      case "tool-result":
        logger.event("tool-result", { toolCallId: part.toolCallId, toolName: part.toolName, output: part.output });
        break;
      case "tool-error":
        logger.event("tool-error", { toolCallId: part.toolCallId, toolName: part.toolName, error: String(part.error) });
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

/** The single agent loop: one streamText call with tool calling, bounded by maxSteps. */
export function runAgent(o: RunAgentOptions) {
  const toolApproval: Record<string, "user-approval"> = Object.fromEntries(
    o.approvalRequired.map((name) => [name, "user-approval" as const]),
  );
  let steps = 0;
  let pendingApproval = false;

  return streamText({
    model: o.model,
    instructions: buildSystemPrompt(o.agent.systemPrompt, o.skills),
    messages: o.messages,
    tools: o.tools,
    temperature: o.agent.model.temperature,
    stopWhen: isStepCount(o.agent.maxSteps),
    toolApproval,
    experimental_toolApprovalSecret: o.approvalSecret,
    abortSignal: o.abortSignal,
    onStepEnd: (step) => {
      steps++;
      pendingApproval = step.content.some((p) => p.type === "tool-approval-request" && !p.isAutomatic);
      logStep(o.logger, step);
    },
    onEnd: (e) => {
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
