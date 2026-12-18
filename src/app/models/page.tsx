import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { listModelChoices, providerStatus } from "@/lib/models";
import { setPriceAction } from "@/app/actions";
import { PageHeader } from "@/components/page-header";
import { ProbeButton } from "./probe-button";
import { ProbeCard } from "@/components/probe-card";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  const db = getDb();
  const probes = new Map(repo.listProbes(db).map((p) => [`${p.provider}:${p.modelId}`, p]));
  const prices = repo.getPrices(db);
  const { choices: rows, ollamaError } = await listModelChoices();
  // Probed models that aren't in the lists above (e.g. a custom id) still show.
  for (const p of probes.values()) if (!rows.some((r) => r.provider === p.provider && r.modelId === p.modelId)) {
    rows.push({ provider: p.provider, label: p.provider, modelId: p.modelId, ready: true });
  }

  return (
    <>
      <PageHeader
        title="Models"
        intro="Which models can actually drive an agent here. The probe runs four short tool-calling tasks through the same agent loop as chat, with fake tools. Cloud probes cost a few cents of tokens. Prices are yours to enter (USD per million tokens) and are only used to estimate replay costs on the Tests page."
      />
      {providerStatus().some((p) => !p.configured) && (
        <div className="mb-6 rounded border border-line-strong bg-surface p-3 text-[14px]">
          <p className="font-medium">More providers are available with a key</p>
          <p className="text-muted">Add a line to <code className="font-mono">.env.local</code> and restart the app. Their models then appear here.</p>
          <ul className="mt-2 grid gap-x-6 gap-y-1 font-mono text-[13px] sm:grid-cols-2">
            {providerStatus().filter((p) => !p.configured).map((p) => (
              <li key={p.id}><span className="font-sans">{p.label}:</span> {p.envKey}=…</li>
            ))}
          </ul>
        </div>
      )}
      {ollamaError && <p className="mb-6 rounded border border-line-strong bg-surface p-3 text-muted">{ollamaError}. Installed local models appear here when Ollama is running.</p>}
      <ul className="divide-y divide-line border-y border-line bg-surface">
        {rows.map((r) => {
          const probe = probes.get(`${r.provider}:${r.modelId}`);
          return (
            <li key={`${r.provider}:${r.modelId}`} className="grid gap-3 p-4 lg:grid-cols-[280px_1fr_auto_auto] lg:items-center">
              <div className="min-w-0">
                <p className="font-mono font-semibold break-all">{r.modelId}</p>
                <p className="text-[13px] text-muted">{r.label}{r.ready ? "" : " · no key"}</p>
              </div>
              <ProbeCard probe={probe ?? null} />
              <PriceForm provider={r.provider} modelId={r.modelId} price={prices[`${r.provider}:${r.modelId}`]} />
              <ProbeButton provider={r.provider} modelId={r.modelId} disabled={!r.ready} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

function PriceForm({ provider, modelId, price }: { provider: string; modelId: string; price?: { inputPerMTok: number; outputPerMTok: number } }) {
  const id = `${provider}-${modelId}`.replace(/[^a-z0-9-]/gi, "-");
  return (
    <form action={setPriceAction.bind(null, provider, modelId)} className="flex items-end gap-2" aria-label={`Price for ${modelId}`}>
      <label className="text-[12px] text-muted" htmlFor={`${id}-in`}>
        In $/Mtok
        <input id={`${id}-in`} name="input" inputMode="decimal" defaultValue={price?.inputPerMTok ?? ""} placeholder="–" className="field mt-1 block w-20 font-mono" />
      </label>
      <label className="text-[12px] text-muted" htmlFor={`${id}-out`}>
        Out $/Mtok
        <input id={`${id}-out`} name="output" inputMode="decimal" defaultValue={price?.outputPerMTok ?? ""} placeholder="–" className="field mt-1 block w-20 font-mono" />
      </label>
      <button className="btn">Save</button>
    </form>
  );
}
