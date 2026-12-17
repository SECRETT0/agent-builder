import { notFound } from "next/navigation";
import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader } from "@/components/page-header";
import { StatusMark } from "../status-mark";

export const dynamic = "force-dynamic";

const TONE: Record<string, string> = {
  "tool-error": "border-danger", error: "border-danger", "approval-request": "border-caution",
  "tool-call": "border-accent", "tool-result": "border-accent",
};

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const run = repo.getRun(db, id);
  if (!run) notFound();
  const events = repo.getRunEvents(db, id);

  return (
    <>
      <PageHeader
        title={`Run · ${run.agentName}`}
        intro={<span className="font-mono text-[12px]">{run.id}</span>}
        actions={<Link href={`/agents/${run.agentId}/chat`} className="btn">Open chat</Link>}
      />
      <dl className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-5 tabular">
        {[
          ["Status", <StatusMark key="s" status={run.status} />],
          ["Model", <span key="m" className="font-mono text-[12px]">{run.model}</span>],
          ["Steps", run.steps],
          ["Input tokens", run.inputTokens.toLocaleString()],
          ["Output tokens", run.outputTokens.toLocaleString()],
        ].map(([k, v]) => (
          <div key={String(k)}><dt className="label">{k}</dt><dd className="mt-1">{v}</dd></div>
        ))}
      </dl>
      {run.error && <p role="alert" className="mb-6 rounded border border-danger bg-danger-soft p-3 text-danger whitespace-pre-wrap">{run.error}</p>}
      <ol className="space-y-2">
        {events.map((e) => (
          <li key={e.id} className={`border-l-2 bg-surface py-2 pl-3 pr-2 ${TONE[e.type] ?? "border-line-strong"}`}>
            <div className="flex gap-3 font-mono text-[12px]">
              <span className="font-semibold">{e.type}</span>
              <span className="ml-auto text-muted">{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
            <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] text-muted">{JSON.stringify(e.payload, null, 2)}</pre>
          </li>
        ))}
      </ol>
    </>
  );
}
