/**
 * Serve an Agent Builder agent over MCP (stdio), so other MCP clients can call it.
 *
 *   node_modules/.bin/tsx --conditions=react-server scripts/mcp-serve.ts "<agent name or id>"
 *
 * The Agents page shows a ready-to-paste config for each agent. Runs are logged to the same
 * database, so they appear on the Runs page. Nothing may be printed to stdout except the
 * MCP protocol, so diagnostics go to stderr.
 */
import fs from "node:fs";
import path from "node:path";

// Work from the project folder whatever the MCP client's cwd is: data/, skills/ and .env.local live there.
process.chdir(path.resolve(import.meta.dirname, ".."));
if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");
process.env.NEXT_TELEMETRY_DISABLED = "1";

const wanted = process.argv.slice(2).join(" ").trim();
if (!wanted) {
  console.error('Usage: tsx --conditions=react-server scripts/mcp-serve.ts "<agent name or id>"');
  process.exit(2);
}

const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
const { getDb } = await import("../src/lib/db");
const repo = await import("../src/lib/repo");
const { createAgentMcpServer } = await import("../src/lib/agent-mcp-server");
const { assembleAgentTools } = await import("../src/lib/agent-tools");
const { getModel } = await import("../src/lib/models");
const { assertOfflineAllowed } = await import("../src/lib/offline-service");
const { installEgressGuard } = await import("../src/lib/egress-install");

installEgressGuard();
const db = getDb();
const agent = repo.getAgent(db, wanted) ?? repo.listAgents(db).find((a) => a.name.toLowerCase() === wanted.toLowerCase());
if (!agent) {
  console.error(`No agent named or with id "${wanted}". Agents: ${repo.listAgents(db).map((a) => a.name).join(", ")}`);
  process.exit(1);
}

const server = createAgentMcpServer({
  agent,
  prepare: async () => {
    const run = repo.startRun(db, { agentId: agent.id, conversationId: null, model: `${agent.model.provider}:${agent.model.modelId}` });
    let finished = false;
    const logger = {
      event: (type: Parameters<typeof repo.logEvent>[2], payload: unknown) => repo.logEvent(db, run.id, type, payload),
      finish: (p: Parameters<typeof repo.finishRun>[2]) => { if (!finished) { finished = true; repo.finishRun(db, run.id, p); } },
    };
    try {
      assertOfflineAllowed(db, { provider: agent.model.provider, connectionIds: agent.connectionIds });
      const kit = await assembleAgentTools(db, agent, logger);
      return { model: getModel(agent.model), skills: kit.skills, tools: kit.tools, approvalRequired: kit.approvalRequired, logger, isActionTool: (n: string) => kit.actionTools.has(n) };
    } catch (e) {
      logger.event("error", { message: (e as Error).message });
      logger.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: (e as Error).message });
      throw e;
    }
  },
});
await server.connect(new StdioServerTransport());
console.error(`Serving agent "${agent.name}" over MCP (stdio).`);
