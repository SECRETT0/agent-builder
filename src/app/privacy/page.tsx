import Link from "next/link";
import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { PageHeader } from "@/components/page-header";
import { agentOfflineViolations, isOffline } from "@/lib/offline-service";
import { listApprovals, verifyApprovalLog } from "@/lib/approval-log";
import { getApprovalSecret } from "@/lib/approval-secret";
import { clearEgressAction, setOfflineAction } from "@/app/actions";
import { isLoopbackHost } from "@/lib/offline";

export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  const db = getDb();
  const offline = isOffline(db);
  const agents = repo.listAgents(db).map((a) => ({ agent: a, violations: agentOfflineViolations(db, { provider: a.model.provider, connectionIds: a.connectionIds }) }));
  const egress = repo.listEgress(db);
  const verify = verifyApprovalLog(db, getApprovalSecret());
  const approvals = listApprovals(db, 50);
  const telemetryOff = Boolean(process.env.NEXT_TELEMETRY_DISABLED);

  return (
    <>
      <PageHeader title="Privacy" intro="What leaves this computer, and a record of every approval you gave." />

      <section className="mb-10">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-line bg-surface p-4">
          <div>
            <h2 className="font-semibold">Offline mode is {offline ? "on" : "off"}</h2>
            <p className="max-w-[65ch] text-[14px] text-muted">
              {offline
                ? "Agents only run when their model is Ollama on this computer, HTTP connections point at this computer, and every program-based connection runs in the sandbox with network off. Any other outbound request from the server is refused."
                : "Turn it on to guarantee agents stay on this computer. Agents that would reach the network will refuse to run and say why."}
            </p>
          </div>
          <form action={setOfflineAction.bind(null, !offline)}>
            <button className={offline ? "btn" : "btn btn-primary"}>{offline ? "Turn offline mode off" : "Turn offline mode on"}</button>
          </form>
        </div>
        <ul className="mt-3 divide-y divide-line border-y border-line bg-surface text-[14px]">
          {agents.map(({ agent, violations }) => (
            <li key={agent.id} className="p-3">
              <p>
                <Link href={`/agents/${agent.id}`} className="font-medium underline-offset-2 hover:underline">{agent.name}</Link>{" "}
                <span className={violations.length ? "text-caution" : "text-ok"}>{violations.length ? `· reaches the network (${violations.length})` : "· stays on this computer"}</span>
              </p>
              {violations.length > 0 && <ul className="mt-1 list-disc pl-5 text-[13px] text-muted">{violations.map((v, i) => <li key={i}>{v}</li>)}</ul>}
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-10">
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="label">Outbound requests from the server</h2>
          {egress.length > 0 && <form action={clearEgressAction}><button className="btn">Clear</button></form>}
        </div>
        {egress.length === 0 ? (
          <p className="text-muted">No outbound requests recorded since the log was cleared.</p>
        ) : (
          <table className="w-full border-y border-line bg-surface text-left text-[14px]">
            <thead className="label"><tr className="border-b border-line"><th className="p-2 font-normal">Host</th><th className="p-2 text-right font-normal">Requests</th><th className="p-2 text-right font-normal">Blocked</th><th className="p-2 font-normal">Last</th></tr></thead>
            <tbody>
              {egress.map((e) => (
                <tr key={e.host} className="border-b border-line last:border-0">
                  <td className="p-2 font-mono text-[13px] break-all">{e.host} {isLoopbackHost(e.host.replace(/:\d+$/, "")) && <span className="font-sans text-muted">(this computer)</span>}</td>
                  <td className="p-2 text-right tabular-nums">{e.requests}</td>
                  <td className={`p-2 text-right tabular-nums ${e.blocked ? "text-danger" : ""}`}>{e.blocked}</td>
                  <td className="p-2 text-[13px] text-muted">{new Date(e.lastSeen).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 max-w-[70ch] text-[13px] text-muted">
          Covers requests the server makes with <code className="font-mono">fetch</code>: model providers and HTTP connections. It can’t see what program-based (stdio) connections do; use their sandbox with network off for that.
          Next.js telemetry is {telemetryOff ? "disabled (NEXT_TELEMETRY_DISABLED is set)" : <strong className="text-caution">not disabled: start the app with npm run dev or npm start, which set NEXT_TELEMETRY_DISABLED=1</strong>}. In development, <code className="font-mono">next dev</code> also checks npm for a newer Next.js version; <code className="font-mono">npm run build && npm start</code> doesn’t.
        </p>
      </section>

      <section>
        <h2 className="label mb-3">Approval log</h2>
        <p role="status" className={`mb-3 rounded border p-3 text-[14px] ${verify.ok ? "border-line bg-surface" : "border-danger bg-danger-soft text-danger"}`}>
          {verify.ok
            ? `Verified: ${verify.entries} decision${verify.entries === 1 ? "" : "s"}, none edited, removed or reordered.`
            : `Verification failed at entry #${verify.brokenAt} of ${verify.entries}. The log was changed outside the app, or the approval secret changed.`}
        </p>
        {approvals.length > 0 && (
          <table className="w-full table-fixed border-y border-line bg-surface text-left text-[13px]">
            <thead className="label"><tr className="border-b border-line"><th className="w-12 p-2 font-normal">#</th><th className="w-24 p-2 font-normal">Decision</th><th className="p-2 font-normal">Tool and input</th><th className="hidden w-48 p-2 font-normal sm:table-cell">When</th></tr></thead>
            <tbody>
              {approvals.map((a) => (
                <tr key={a.seq} className="border-b border-line align-top last:border-0">
                  <td className="p-2 tabular-nums text-muted">{a.seq}</td>
                  <td className={`p-2 ${a.approved ? "text-ok" : "text-danger"}`}>{a.approved ? "Approved" : "Denied"}</td>
                  <td className="p-2 font-mono text-[12px] break-all">
                    {a.toolName} {JSON.stringify(a.input).slice(0, 200)}
                    {a.runId && <> · <Link href={`/runs/${a.runId}`} className="font-sans underline">run</Link></>}
                  </td>
                  <td className="hidden p-2 text-muted sm:table-cell">{new Date(a.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 max-w-[70ch] text-[13px] text-muted">
          Each entry is chained to the one before with an HMAC keyed by the approval secret. This shows tampering by anyone who doesn’t have that secret; someone with access to <code className="font-mono">data/.approval-secret</code> could rewrite the whole log.
        </p>
      </section>
    </>
  );
}
