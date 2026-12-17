import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader, Empty } from "@/components/page-header";
import { StatusMark } from "./status-mark";

export const dynamic = "force-dynamic";

const fmt = (iso: string) => new Date(iso).toLocaleString();
const duration = (a: string, b: string | null) => (b ? `${((Date.parse(b) - Date.parse(a)) / 1000).toFixed(1)}s` : "–");

export default function RunsPage() {
  const runs = repo.listRuns(getDb());
  return (
    <>
      <PageHeader title="Runs" intro="Every chat request is one run: the input, each step, tool calls and results, errors and token usage. Latest 100." />
      {runs.length === 0 ? (
        <Empty>No runs yet. Chat with an agent and its runs appear here.</Empty>
      ) : (
        <div className="overflow-x-auto border-y border-line bg-surface">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="label border-b border-line">
                <th className="p-3 font-normal">Started</th>
                <th className="p-3 font-normal">Agent</th>
                <th className="p-3 font-normal">Model</th>
                <th className="p-3 font-normal">Status</th>
                <th className="p-3 font-normal text-right">Steps</th>
                <th className="p-3 font-normal text-right">Tokens in / out</th>
                <th className="p-3 font-normal text-right">Time</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-line hover:bg-paper">
                  <td className="p-3 whitespace-nowrap"><Link href={`/runs/${r.id}`} className="text-accent underline">{fmt(r.startedAt)}</Link></td>
                  <td className="p-3">{r.agentName}</td>
                  <td className="p-3 font-mono text-[12px]">{r.model}</td>
                  <td className="p-3"><StatusMark status={r.status} /></td>
                  <td className="p-3 text-right">{r.steps}</td>
                  <td className="p-3 text-right">{r.inputTokens.toLocaleString()} / {r.outputTokens.toLocaleString()}</td>
                  <td className="p-3 text-right">{duration(r.startedAt, r.finishedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
