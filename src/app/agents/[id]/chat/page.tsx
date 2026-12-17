import { notFound } from "next/navigation";
import Link from "next/link";
import type { UIMessage } from "ai";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { providerStatus } from "@/lib/models";
import { Chat } from "./chat";
import { SaveTestButton } from "./save-test-button";
import { newConversationAction } from "@/app/actions";
import { comparePins } from "@/lib/tool-pins";
import { exposedToolName } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";

export default async function ChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const agent = repo.getAgent(db, id);
  if (!agent) notFound();

  const conversation = repo.getLatestConversation(db, agent.id) ?? { id: repo.createConversation(db, agent.id), messages: [] };
  const provider = providerStatus().find((p) => p.id === agent.model.provider);
  const actionTools = agent.connectionIds.flatMap((cid) => {
    const c = repo.getConnection(db, cid);
    return c ? c.tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => exposedToolName(c.name, t.name)) : [];
  });
  const withheld = agent.connectionIds.flatMap((cid) => {
    const c = repo.getConnection(db, cid);
    if (!c || !repo.hasToolPins(db, cid)) return [];
    const r = comparePins(c.tools, repo.getToolPins(db, cid));
    return [...r.changed.map((x) => x.tool.name), ...r.added.map((t) => t.name)].map((n) => `${c.name}: ${n}`);
  });

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-3xl flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="min-w-0">
          <h1 className="text-[18px] font-semibold">{agent.name}</h1>
          <p className="font-mono text-[12px] text-muted">
            {agent.model.provider}:{agent.model.modelId} · {agent.skills.length} skills · {agent.connectionIds.length} connections · ≤{agent.maxSteps} steps
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <SaveTestButton conversationId={conversation.id} />
          <form action={newConversationAction.bind(null, agent.id)}><button className="btn">New chat</button></form>
          <Link href={`/agents/${agent.id}`} className="btn">Edit agent</Link>
        </div>
      </header>
      {provider && !provider.configured && (
        <p role="alert" className="mt-3 rounded border border-caution bg-caution-soft p-3 text-caution">
          {provider.label} has no key. Add <code className="font-mono">{provider.envKey}</code> to <code className="font-mono">.env.local</code> and restart <code className="font-mono">npm run dev</code>.
        </p>
      )}
      {withheld.length > 0 && (
        <p role="alert" className="mt-3 rounded border border-caution bg-caution-soft p-3 text-caution">
          {withheld.length} tool{withheld.length > 1 ? "s" : ""} changed or appeared since you accepted them and {withheld.length > 1 ? "are" : "is"} withheld ({withheld.join(", ")}). Review on <Link href="/connections" className="underline">Connections</Link>.
        </p>
      )}
      <Chat key={conversation.id} agentId={agent.id} conversationId={conversation.id} initialMessages={conversation.messages as UIMessage[]} actionTools={actionTools} />
    </div>
  );
}
