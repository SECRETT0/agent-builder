import type { ModelProbe } from "@/lib/repo";

/** Compact capability card: one mark per probe, plus how many calls needed text repair. */
export function ProbeCard({ probe }: { probe: ModelProbe | null }) {
  if (!probe) return <p className="text-[13px] text-muted">Not probed yet.</p>;
  const repaired = probe.results.reduce((n, r) => n + r.repaired, 0);
  const verdict = probe.passed === probe.total ? "text-ok" : probe.passed === 0 ? "text-danger" : "text-caution";
  return (
    <div className="text-[13px]">
      <p className={`font-semibold ${verdict}`}>
        {probe.passed}/{probe.total} probes passed
        <span className="ml-2 font-normal text-muted">{new Date(probe.probedAt).toLocaleDateString()}</span>
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {probe.results.map((r) => (
          <li key={r.id} title={r.detail} className={r.pass ? "" : "text-danger"}>
            <span aria-hidden>{r.pass ? "✓" : "✗"}</span> {r.label}
            {!r.pass && <span className="sr-only">: failed, {r.detail}</span>}
          </li>
        ))}
      </ul>
      {repaired > 0 && <p className="mt-1 text-caution">{repaired} tool call{repaired > 1 ? "s" : ""} only worked because text was repaired into a call.</p>}
    </div>
  );
}
