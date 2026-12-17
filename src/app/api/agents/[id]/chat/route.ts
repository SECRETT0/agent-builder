import { convertToModelMessages, createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { getModel } from "@/lib/models";
import { runAgent, type RunLogger } from "@/lib/agent-runtime";
import { assembleAgentTools } from "@/lib/agent-tools";
import { assertOfflineAllowed } from "@/lib/offline-service";
import { appendApproval } from "@/lib/approval-log";
import { getApprovalSecret } from "@/lib/approval-secret";
import { isLocalRequest } from "@/lib/local-request";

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
    const part = p as { approval?: { id: string; approved?: boolean }; toolCallId?: string; toolName?: string; input?: unknown; state?: string; type: string };
    const a = part.approval;
    // Only decisions made in this request: the tool part is still waiting for its result.
    if (!part.toolCallId || !a || a.approved === undefined || part.state !== "approval-responded") return [];
    const toolName = part.type === "dynamic-tool" ? part.toolName! : part.type.replace(/^tool-/, "");
    return [{ toolCallId: part.toolCallId, toolName, input: part.input, approved: a.approved }];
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
  const input = lastInput(body.messages);
  logger.event("input", input);
  if (input?.kind === "approval-response") {
    for (const d of input.decisions ?? []) {
      appendApproval(db, getApprovalSecret(), { runId: run.id, toolName: d.toolName, input: d.input, approved: d.approved });
    }
  }
  // If the browser goes away mid-run (Stop button, closed tab), don't leave the run "running".
  // finish() is idempotent, so a normal completion recorded first wins.
  req.signal.addEventListener("abort", () =>
    logger.finish({ status: "error", steps: 0, inputTokens: 0, outputTokens: 0, error: "Stopped: the client disconnected" }),
  );

  try {
    assertOfflineAllowed(db, { provider: agent.model.provider, connectionIds: agent.connectionIds });
    const { skills, tools, approvalRequired, actionTools } = await assembleAgentTools(db, agent, logger);

    const result = runAgent({
      model: getModel(agent.model),
      agent,
      skills,
      tools,
      approvalRequired,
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
