import "server-only";
import type Database from "better-sqlite3";
import type { ToolSet } from "ai";
import * as repo from "./repo";
import { buildSkillTools, type RunLogger } from "./agent-runtime";
import { buildMcpTools, exposedToolName, IMAGE_RESULT_PROVIDERS } from "./mcp-tools";
import { getPooledClient, dropPooledClient, listMcpTools, pooledToolCaller } from "./mcp";
import { defaultSkillsDir, listSkills, type ParsedSkill } from "./skills";
import { trustTools } from "./trust";
import { isOwnBundledServer } from "./connector-catalog";
import type { Agent } from "./types";

export interface AgentToolkit {
  skills: ParsedSkill[];
  tools: ToolSet;
  approvalRequired: string[];
  /** MCP tools not declared read-only: they count as actions for the claim check. */
  actionTools: Set<string>;
  /** Attached servers that couldn't be reached this time, left out of the tools. */
  unavailable: { name: string; error: string }[];
}

/**
 * Everything an agent can use for one turn: its attached skills that still load, and the
 * trusted tools of each attached MCP server (connected or reused from the pool).
 */
export async function assembleAgentTools(db: Database.Database, agent: Agent, logger: RunLogger): Promise<AgentToolkit> {
  const skillsDir = defaultSkillsDir();
  const { skills: allSkills } = listSkills(skillsDir);
  const skills = allSkills.filter((s) => agent.skills.includes(s.name));
  const missing = agent.skills.filter((n) => !skills.some((s) => s.name === n));
  if (missing.length) logger.event("error", { message: `Skipped missing or invalid skills: ${missing.join(", ")}` });

  const attached = [];
  // A server that won't start is left out for this chat rather than stopping it.
  const unavailable: { name: string; error: string }[] = [];
  for (const cid of agent.connectionIds) {
    const connection = repo.getConnection(db, cid);
    if (!connection) continue;
    try {
      const client = await getPooledClient(connection);
      // Use the server's live tool list (and refresh the cache) so new or removed tools show up.
      const tools = await listMcpTools(client);
      repo.recordConnectionTest(db, connection.id, { tools });
      // This package's own servers change with the package; re-accept their tools (see isOwnBundledServer).
      if (isOwnBundledServer(connection)) repo.setToolPins(db, connection.id, tools);
      const trust = trustTools(db, connection.id, tools);
      if (trust.changed.length || trust.added.length) {
        logger.event("tool-definition-changed", {
          connection: connection.name,
          changed: trust.changed.map((c) => c.tool.name),
          added: trust.added.map((t) => t.name),
          note: "Withheld from the agent until you accept it: agent-builder review <connection>",
        });
      }
      // Each call goes back through the pool, so a long chat never holds a client the pool closed.
      void client;
      attached.push({ connection: { ...connection, tools: trust.trusted }, client: pooledToolCaller(connection) });
    } catch (e) {
      await dropPooledClient(cid);
      const error = (e as Error).message;
      repo.recordConnectionTest(db, connection.id, { error });
      logger.event("error", { message: `Could not connect to MCP server "${connection.name}": ${error}` });
      unavailable.push({ name: connection.name, error });
    }
  }
  const mcp = buildMcpTools(attached, agent.toolSettings, { images: IMAGE_RESULT_PROVIDERS.has(agent.model.provider) });
  const actionTools = new Set(
    attached.flatMap(({ connection }) =>
      connection.tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => exposedToolName(connection.name, t.name)),
    ),
  );
  const tools = { ...buildSkillTools(skillsDir, skills.map((s) => s.name)), ...mcp.tools };
  return { skills, tools, approvalRequired: mcp.approvalRequired, actionTools, unavailable };
}
