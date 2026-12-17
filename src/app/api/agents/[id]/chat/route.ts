import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { getModel } from "@/lib/models";
import { buildSkillTools, runAgent, type RunLogger } from "@/lib/agent-runtime";
import { buildMcpTools, exposedToolName } from "@/lib/mcp-tools";
import { getPooledClient, dropPooledClient, listMcpTools } from "@/lib/mcp";
import { defaultSkillsDir, listSkills } from "@/lib/skills";
import { getApprovalSecret } from "@/lib/approval-secret";
import { isLocalRequest } from "@/lib/local-request";
import { trustTools } from "@/lib/trust";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function lastInput(messages: UIMessage[]) {
  const last = messages.at(-1);
  if (!last) return null;
  if (last.role === "user") {
    return { kind: "message", text: last.parts.map((p) => (p.type === "text" ? p.text : "")).join("") };
  }
  // An assistant message as the last one means the client is sending approval decisions.
  const decisions = last.parts.flatMap((p) => {
    const a = (p as { approval?: { id: string; approved?: boolean } }).approval;
    return "toolCallId" in p && a && a.approved !== undefined ? [{ toolCallId: p.toolCallId, approved: a.approved }] : [];
  });
  return { kind: "approval-response", decisions };
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(req.headers)) {
    return Response.json({ error: "Agent Builder only accepts requests from its own page on this computer." }, { status: 403 });
  }
  const { id } = await ctx.params;
  const db = getDb();
  const agent = repo.getAgent(db, id);
  if (!agent) return Response.json({ error: "Agent not found" }, { status: 404 });

  const body = (await req.json()) as { messages: UIMessage[]; conversationId?: string };
  const conversationId = body.conversationId ?? repo.createConversation(db, agent.id);
  const run = repo.startRun(db, { agentId: agent.id, conversationId, model: `${agent.model.provider}:${agent.model.modelId}` });

  let finished = false;
  const logger: RunLogger = {
    event: (type, payload) => repo.logEvent(db, run.id, type, payload),
    finish: (p) => {
      if (finished) return;
      finished = true;
      repo.finishRun(db, run.id, p);
    },
  };
  logger.event("input", lastInput(body.messages));
  // If the browser goes away mid-run (Stop button, closed tab), don't leave the run "running".
  // finish() is idempotent, so a normal completion recorded first wins.
  req.signal.addEventListener("abort", () =>
    logger.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: "Stopped: the client disconnected" }),
  );

  try {
    // Skills: only attached ones that still load cleanly from disk.
    const skillsDir = defaultSkillsDir();
    const { skills: allSkills } = listSkills(skillsDir);
    const skills = allSkills.filter((s) => agent.skills.includes(s.name));
    const missing = agent.skills.filter((n) => !skills.some((s) => s.name === n));
    if (missing.length) logger.event("error", { message: `Skipped missing or invalid skills: ${missing.join(", ")}` });

    // Connections: connect (or reuse) each attached MCP server.
    const attached = [];
    for (const cid of agent.connectionIds) {
      const connection = repo.getConnection(db, cid);
      if (!connection) continue;
      try {
        const client = await getPooledClient(connection);
        // Use the server's live tool list (and refresh the cache) so new or removed tools show up.
        const tools = await listMcpTools(client);
        repo.recordConnectionTest(db, connection.id, { tools });
        const trust = trustTools(db, connection.id, tools);
        if (trust.changed.length || trust.added.length) {
          logger.event("tool-definition-changed", {
            connection: connection.name,
            changed: trust.changed.map((c) => c.tool.name),
            added: trust.added.map((t) => t.name),
            note: "Withheld from the agent until accepted on the Connections page.",
          });
        }
        attached.push({ connection: { ...connection, tools: trust.trusted }, client });
      } catch (e) {
        await dropPooledClient(cid);
        throw new Error(`Could not connect to MCP server "${connection.name}": ${(e as Error).message}`);
      }
    }
    const mcp = buildMcpTools(attached, agent.toolSettings);
    // For the claim check: MCP tools not declared read-only count as actions.
    const actionTools = new Set(
      attached.flatMap(({ connection }) =>
        connection.tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => exposedToolName(connection.name, t.name)),
      ),
    );
    const tools = { ...buildSkillTools(skillsDir, skills.map((s) => s.name)), ...mcp.tools };

    const result = runAgent({
      model: getModel(agent.model),
      agent,
      skills,
      tools,
      approvalRequired: mcp.approvalRequired,
      messages: await convertToModelMessages(body.messages, { tools, ignoreIncompleteToolCalls: true }),
      logger,
      approvalSecret: getApprovalSecret(),
      isActionTool: (name) => actionTools.has(name),
      abortSignal: req.signal,
    });

    return createUIMessageStreamResponse({
      headers: { "x-conversation-id": conversationId },
      stream: toUIMessageStream({
        stream: result.stream,
        tools,
        originalMessages: body.messages,
        onError: (error) => (error instanceof Error ? error.message : String(error)),
        onEnd: ({ messages }) => repo.saveConversation(db, conversationId, agent.id, messages),
      }),
    });
  } catch (e) {
    const message = (e as Error).message;
    logger.event("error", { message });
    logger.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: message });
    return Response.json({ error: message }, { status: 500 });
  }
}
