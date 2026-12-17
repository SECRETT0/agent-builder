import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { LanguageModel, ToolSet } from "ai";
import { runAgent, type RunAgentOptions, type RunLogger } from "./agent-runtime";

/**
 * Serve one agent as an MCP server with a single tool, so Claude Code, Cursor or any MCP
 * client can hand it a task. Each call is a fresh one-turn conversation. Nobody is there to
 * approve, so tools that ask first are not run: the model is told they need approval.
 */
export interface AgentMcpDeps {
  model: LanguageModel;
  skills: RunAgentOptions["skills"];
  tools: ToolSet;
  approvalRequired: string[];
  logger: RunLogger;
  isActionTool?: (name: string) => boolean;
}

export const askToolName = (agentName: string) =>
  `ask_${agentName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "agent"}`;

function withoutApproval(tools: ToolSet, approvalRequired: string[]): ToolSet {
  return Object.fromEntries(Object.entries(tools).map(([name, t]) => [name, approvalRequired.includes(name)
    ? { ...t, execute: async () => { throw new Error(`"${name}" needs your approval in Agent Builder and can't run when the agent is called over MCP.`); } }
    : t])) as ToolSet;
}

export function createAgentMcpServer(o: {
  agent: { name: string; description: string; systemPrompt: string; maxSteps: number; model: { temperature: number } };
  /** Called per request so connections and skills are fresh, and each call gets its own run log. */
  prepare: () => Promise<AgentMcpDeps>;
}) {
  const server = new McpServer({ name: o.agent.name, version: "1.0.0" });
  server.registerTool(
    askToolName(o.agent.name),
    {
      description: `${o.agent.description || `Ask the "${o.agent.name}" agent to do a task.`} Send the whole task in one message; the agent answers once.`,
      inputSchema: { message: z.string().min(1).describe("The task or question for the agent") },
    },
    async ({ message }, extra) => {
      try {
        const deps = await o.prepare();
        deps.logger.event("input", { kind: "message", text: message, via: "mcp" });
        const r = runAgent({
          model: deps.model, agent: o.agent, skills: deps.skills,
          tools: withoutApproval(deps.tools, deps.approvalRequired), approvalRequired: [],
          messages: [{ role: "user", content: message }], logger: deps.logger,
          isActionTool: deps.isActionTool, abortSignal: extra.signal,
        });
        const text = await r.text;
        return { content: [{ type: "text" as const, text: text || "(The agent finished without a text answer.)" }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] };
      }
    },
  );
  return server;
}
