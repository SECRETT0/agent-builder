import "server-only";
import type { Db } from "./db";
import * as repo from "./repo";
import { assembleAgentTools } from "./agent-tools";
import { getModel } from "./models";
import { extractTestCase, runReplay } from "./replay";
import { defaultSkillsDir, skillVersions } from "./skills";
import type { ProviderId } from "./types";
import { assertOfflineAllowed } from "./offline-service";

export function saveConversationAsTest(db: Db, conversationId: string, name?: string) {
  const conv = repo.getConversation(db, conversationId);
  if (!conv) throw new Error("Conversation not found.");
  const agent = repo.getAgent(db, conv.agentId);
  if (!agent) throw new Error("Agent not found.");
  const recording = extractTestCase(conv.messages as never);
  const usage = repo.conversationUsage(db, conversationId);
  const first = recording.turns[0].replace(/\s+/g, " ").trim();
  return repo.createTestCase(db, {
    agentId: agent.id,
    name: name?.trim() || (first.length > 60 ? `${first.slice(0, 57)}…` : first) || "Untitled test",
    conversationId,
    model: usage.model ?? `${agent.model.provider}:${agent.model.modelId}`,
    recording,
    inputTokens: usage.input,
    outputTokens: usage.output,
    skillVersions: skillVersions(defaultSkillsDir(), agent.skills),
  });
}

/** Replay a saved test on a model ("provider:modelId") with the agent's current skills and tools. */
export async function replayTestCase(db: Db, testCaseId: string, modelKey: string) {
  const tc = repo.getTestCase(db, testCaseId);
  if (!tc) throw new Error("Test case not found.");
  const agent = repo.getAgent(db, tc.agentId);
  if (!agent) throw new Error("Agent not found.");
  const i = modelKey.indexOf(":");
  const provider = modelKey.slice(0, i) as ProviderId;
  const modelId = modelKey.slice(i + 1);
  if (i < 1 || !modelId) throw new Error(`Bad model "${modelKey}". Use provider:model.`);

  assertOfflineAllowed(db, { provider, connectionIds: agent.connectionIds });
  const notes: { type: string; payload: unknown }[] = [];
  const kit = await assembleAgentTools(db, agent, {
    event: (type, payload) => notes.push({ type, payload }),
    finish: () => {},
  });
  const result = await runReplay({
    model: getModel({ provider, modelId, temperature: agent.model.temperature }),
    agent, skills: kit.skills, tools: kit.tools, approvalRequired: kit.approvalRequired,
    isActionTool: (n) => kit.actionTools.has(n),
    testCase: tc.recording,
    abortSignal: AbortSignal.timeout(10 * 60_000),
  });
  result.events.unshift(...notes);
  return repo.saveTestRun(db, {
    testCaseId, model: modelKey, result,
    skillVersions: skillVersions(defaultSkillsDir(), agent.skills),
  });
}
