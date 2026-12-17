import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { listModelChoices } from "@/lib/models";
import { costOf, diffToolCalls, type DiffRow, type ReplayCall } from "@/lib/replay";
import { deleteTestCaseAction } from "@/app/actions";
import { ReplayForm } from "./replay-form";

export const dynamic = "force-dynamic";

const money = (n: number | null) => (n === null ? "no price set" : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const brief = (v: unknown) => {
  const s = JSON.stringify(v) ?? "";
  return s.length > 140 ? `${s.slice(0, 137)}…` : s;
};

const MARK: Record<DiffRow["kind"], { sign: string; label: string; cls: string }> = {
  same: { sign: "=", label: "same", cls: "text-ok" },
  changed: { sign: "≠", label: "different input", cls: "text-caution" },
  missing: { sign: "−", label: "not called", cls: "text-danger" },
  extra: { sign: "+", label: "new call", cls: "text-caution" },
};

export default async function TestCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const tc = repo.getTestCase(db, id);
  if (!tc) notFound();
  const agent = repo.getAgent(db, tc.agentId);
  const runs = repo.listTestRuns(db, tc.id);
  const prices = repo.getPrices(db);
  const { choices } = await listModelChoices();
  const baseUsage = { input: tc.inputTokens, output: tc.outputTokens };
  const baseCost = costOf(baseUsage, prices[tc.model] ?? null);

  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
        <div className="min-w-0">
          <p className="label"><Link href="/tests" className="hover:underline">Tests</Link></p>
          <h1 className="text-[22px] font-semibold tracking-tight break-words">{tc.name}</h1>
          <p className="mt-1 text-[13px] text-muted">
            {agent ? <Link href={`/agents/${agent.id}/chat`} className="underline">{agent.name}</Link> : "(deleted agent)"} · recorded on{" "}
            <span className="font-mono">{tc.model}</span> · {tc.recording.turns.length} turn{tc.recording.turns.length === 1 ? "" : "s"} ·{" "}
            <span className="tabular-nums">{tc.inputTokens.toLocaleString()} in / {tc.outputTokens.toLocaleString()} out</span> · {money(baseCost)}
          </p>
        </div>
        <form action={deleteTestCaseAction.bind(null, tc.id)}><button className="btn btn-danger">Delete test</button></form>
      </header>

      <section className="mb-10">
        <h2 className="label mb-3">Replay</h2>
        <ReplayForm testCaseId={tc.id} choices={choices} defaultModel={tc.model} />
        <p className="mt-2 max-w-[70ch] text-[13px] text-muted">
          Calls that match the recording get the recorded result. Other read-only calls run live. Calls to tools that ask first are never run here; the model gets an error instead. Skills are used as they are on disk now.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="label mb-3">Recording</h2>
        <ol className="space-y-3">
          {tc.recording.turns.map((t, i) => (
            <li key={i} className="rounded border border-line bg-surface p-3">
              <p className="whitespace-pre-wrap"><span className="label mr-2">Turn {i + 1}</span>{t}</p>
              <ul className="mt-2 space-y-1 font-mono text-[12px] text-muted">
                {tc.recording.calls.filter((c) => c.turn === i).map((c, j) => (
                  <li key={j} className="break-all">{c.toolName} {brief(c.input)} <span className={c.outcome === "ok" ? "" : "text-danger"}>→ {c.outcome}</span></li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        {tc.recording.finalText && <p className="mt-3 whitespace-pre-wrap text-[14px]"><span className="label mr-2">Final answer</span>{tc.recording.finalText}</p>}
      </section>

      <section>
        <h2 className="label mb-3">Replays</h2>
        {runs.length === 0 && <p className="text-muted">Not replayed yet.</p>}
        <ol className="space-y-6">
          {runs.map((run) => {
            const diff = diffToolCalls(tc.recording.calls, run.result.calls);
            const same = diff.filter((d) => d.kind === "same").length;
            const cost = costOf(run.result.usage, prices[run.model] ?? null);
            const changedSkills = Object.keys(run.skillVersions).filter((k) => tc.skillVersions[k] !== run.skillVersions[k]);
            return (
              <li key={run.id} className="rounded border border-line bg-surface">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-3">
                  <p>
                    <span className="font-mono font-semibold">{run.model}</span>{" "}
                    <span className="text-[13px] text-muted">{new Date(run.createdAt).toLocaleString()}</span>
                  </p>
                  <p className="text-[13px] tabular-nums">
                    {same}/{tc.recording.calls.length} recorded calls matched · {run.result.usage.input.toLocaleString()} in / {run.result.usage.output.toLocaleString()} out ·{" "}
                    {money(cost)}{cost !== null && baseCost !== null ? ` (recording ${money(baseCost)})` : ""}
                  </p>
                </div>
                {changedSkills.length > 0 && (
                  <p className="border-b border-line bg-accent-soft px-3 py-2 text-[13px]">Skill changed since recording: {changedSkills.join(", ")}</p>
                )}
                {run.result.error && <p role="alert" className="border-b border-line bg-danger-soft px-3 py-2 text-[13px] text-danger">{run.result.error}</p>}
                <table className="w-full table-fixed text-left text-[13px]">
                  <thead className="label">
                    <tr className="border-b border-line"><th className="w-28 p-2 font-normal sm:w-36">Result</th><th className="p-2 font-normal">Recorded</th><th className="p-2 font-normal">Replay</th></tr>
                  </thead>
                  <tbody className="font-mono text-[12px]">
                    {diff.map((d, i) => {
                      const m = MARK[d.kind];
                      const actual = "actual" in d ? (d.actual as ReplayCall) : null;
                      return (
                        <tr key={i} className="border-b border-line align-top last:border-0">
                          <td className={`p-2 font-sans ${m.cls}`}><span aria-hidden className="mr-1 font-mono">{m.sign}</span>{m.label}</td>
                          <td className="p-2 break-all">{"expected" in d ? `${d.expected.toolName} ${brief(d.expected.input)}` : ""}</td>
                          <td className="p-2 break-all">
                            {actual && <>
                              {actual.toolName} {brief(actual.input)}
                              <span className={`ml-2 font-sans ${actual.source === "blocked" || actual.outcome === "error" ? "text-danger" : "text-muted"}`}>
                                [{actual.source}{actual.outcome === "error" ? `, error: ${actual.error}` : ""}]
                              </span>
                            </>}
                          </td>
                        </tr>
                      );
                    })}
                    {diff.length === 0 && <tr><td colSpan={3} className="p-2 font-sans text-muted">No tool calls in either.</td></tr>}
                  </tbody>
                </table>
                {run.result.events.length > 0 && (
                  <ul className="border-t border-line px-3 py-2 text-[13px] text-caution">
                    {run.result.events.map((e, i) => <li key={i}>{e.type}: {brief(e.payload)}</li>)}
                  </ul>
                )}
                {run.result.text && <p className="border-t border-line p-3 whitespace-pre-wrap text-[14px]"><span className="label mr-2">Final answer</span>{run.result.text}</p>}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
