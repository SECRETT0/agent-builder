import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader, Empty } from "@/components/page-header";
import { ConnectionForm } from "./connection-form";
import { TestButton } from "./test-button";
import { PinReview } from "./pin-review";
import { comparePins } from "@/lib/tool-pins";

export const dynamic = "force-dynamic";

export default function ConnectionsPage() {
  const db = getDb();
  const connections = repo.listConnections(db);
  return (
    <>
      <PageHeader
        title="Connections"
        intro="MCP servers your agents can use. Test a connection to start it, list its tools and cache them for the agent form."
      />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_420px]">
        <section aria-labelledby="existing">
          <h2 id="existing" className="label mb-3">Configured</h2>
          {connections.length === 0 ? (
            <Empty>No connections yet. Add an MCP server with the form.</Empty>
          ) : (
            <ul className="space-y-4">
              {connections.map((c) => (
                <li key={c.id} className="rounded-md border border-line bg-surface">
                  <div className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {c.name}
                        {c.transport === "stdio" && (
                          <span className={`ml-2 font-mono text-[12px] font-normal ${c.sandbox.enabled ? "text-ok" : "text-muted"}`}>
                            {c.sandbox.enabled ? `sandboxed${c.sandbox.network ? " + network" : ", no network"}` : "not sandboxed"}
                          </span>
                        )}
                      </p>
                      <p className="font-mono text-[12px] text-muted break-all">
                        {c.transport === "stdio" ? `${c.command} ${c.args.join(" ")}` : c.url}
                      </p>
                    </div>
                    <Link href={`/connections/${c.id}`} className="btn">Edit</Link>
                    <TestButton id={c.id} />
                  </div>
                  <div className="border-t border-line px-4 py-3 text-[13px]">
                    {c.lastError ? (
                      <div role="alert" className="text-danger">
                        <p className="font-semibold">Last test failed</p>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[12px]">{c.lastError}</pre>
                      </div>
                    ) : c.lastTestedAt ? (
                      <p className="text-ok">Connected at last test · {c.tools.length} tools</p>
                    ) : (
                      <p className="text-muted">Not tested yet.</p>
                    )}
                    {c.tools.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {c.tools.map((t) => (
                          <li key={t.name} title={t.description} className={`rounded border px-1.5 py-0.5 font-mono text-[12px] ${t.annotations?.readOnlyHint ? "border-line" : "border-caution text-caution"}`}>
                            {t.name}{t.annotations?.readOnlyHint ? "" : " ✎"}
                          </li>
                        ))}
                      </ul>
                    )}
                    {c.tools.some((t) => !t.annotations?.readOnlyHint) && (
                      <p className="mt-2 text-[12px] text-muted">✎ not declared read-only: asks for approval by default.</p>
                    )}
                  </div>
                  {repo.hasToolPins(db, c.id) && <PinReview connectionId={c.id} review={comparePins(c.tools, repo.getToolPins(db, c.id))} />}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="add">
          <h2 id="add" className="label mb-3">Add an MCP server</h2>
          <ConnectionForm connection={null} />
        </section>
      </div>
    </>
  );
}
