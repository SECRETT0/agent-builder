import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader, Empty } from "@/components/page-header";
import { ImportPlugin } from "./import-plugin";

export const dynamic = "force-dynamic";

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ import?: string }> }) {
  const showImport = Boolean((await searchParams).import);
  const db = getDb();
  const agents = repo.listAgents(db);
  const connections = new Map(repo.listConnections(db).map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Agents"
        intro="Each agent is a model, a set of skills it can load on demand, and the MCP connections whose tools it may call."
        actions={<><Link href="/agents?import=1" className="btn">Import plugin</Link><Link href="/agents/new" className="btn btn-primary">New agent</Link></>}
      />
      {showImport && <ImportPlugin />}
      {agents.length === 0 ? (
        <Empty>
          No agents yet. <Link href="/agents/new" className="text-accent underline">Create one</Link>, or run{" "}
          <code className="font-mono">npm run seed</code> for the example agent.
        </Empty>
      ) : (
        <ul className="divide-y divide-line border-y border-line bg-surface">
          {agents.map((a) => (
            <li key={a.id} className="grid gap-3 p-4 md:grid-cols-[1fr_auto] md:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <Link href={`/agents/${a.id}/chat`} className="text-[16px] font-semibold hover:text-accent">{a.name}</Link>
                  <span className="font-mono text-[12px] text-muted">{a.model.provider}:{a.model.modelId}</span>
                </div>
                {a.description && <p className="text-muted truncate">{a.description}</p>}
                <p className="mt-1 font-mono text-[12px] text-muted">
                  {a.skills.length ? `skills: ${a.skills.join(", ")}` : "no skills"}
                  {" · "}
                  {a.connectionIds.length
                    ? `connections: ${a.connectionIds.map((id) => connections.get(id) ?? "missing").join(", ")}`
                    : "no connections"}
                  {" · "}max {a.maxSteps} steps
                </p>
              </div>
              <div className="flex gap-2">
                <Link href={`/agents/${a.id}`} className="btn">Edit</Link>
                <Link href={`/agents/${a.id}/chat`} className="btn btn-primary">Chat</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
