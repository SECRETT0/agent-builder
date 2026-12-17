import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader, Empty } from "@/components/page-header";
import { diffToolCalls } from "@/lib/replay";

export const dynamic = "force-dynamic";

export default function TestsPage() {
  const db = getDb();
  const cases = repo.listTestCases(db);
  const agents = new Map(repo.listAgents(db).map((a) => [a.id, a.name]));
  return (
    <>
      <PageHeader
        title="Tests"
        intro="Saved chats you can replay on another model, or after editing a skill, to see whether the agent still makes the same tool calls and what it costs. Save one with “Save as test” in any chat."
      />
      {cases.length === 0 ? (
        <Empty>No tests yet. Open an agent’s chat, have the conversation you want to keep, and press “Save as test”.</Empty>
      ) : (
        <table className="w-full border-y border-line bg-surface text-left">
          <thead className="label">
            <tr className="border-b border-line">
              <th className="p-3 font-normal">Test</th>
              <th className="p-3 font-normal">Agent</th>
              <th className="p-3 font-normal">Recorded on</th>
              <th className="p-3 font-normal text-right">Calls</th>
              <th className="p-3 font-normal">Last replay</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((tc) => {
              const last = repo.listTestRuns(db, tc.id)[0];
              const matched = last ? diffToolCalls(tc.recording.calls, last.result.calls).filter((r) => r.kind === "same").length : 0;
              return (
                <tr key={tc.id} className="border-b border-line last:border-0">
                  <td className="p-3"><Link href={`/tests/${tc.id}`} className="font-medium underline-offset-2 hover:underline">{tc.name}</Link></td>
                  <td className="p-3 text-muted">{agents.get(tc.agentId) ?? "(deleted)"}</td>
                  <td className="p-3 font-mono text-[13px]">{tc.model}</td>
                  <td className="p-3 text-right tabular-nums">{tc.recording.calls.length}</td>
                  <td className="p-3 text-[13px]">
                    {last ? (
                      <span><span className="font-mono">{last.model}</span> · {matched}/{tc.recording.calls.length} calls match{last.result.error ? " · error" : ""}</span>
                    ) : <span className="text-muted">never</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
