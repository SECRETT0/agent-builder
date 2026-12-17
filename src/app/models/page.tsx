import { getDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { listOllamaModels, providerStatus } from "@/lib/models";
import { PageHeader } from "@/components/page-header";
import { ProbeButton } from "./probe-button";
import { ProbeCard } from "@/components/probe-card";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  const db = getDb();
  const probes = new Map(repo.listProbes(db).map((p) => [`${p.provider}:${p.modelId}`, p]));
  const ollama = await listOllamaModels();
  const providers = providerStatus();
  const rows: { provider: string; label: string; modelId: string; ready: boolean }[] = [
    ...ollama.models.map((m) => ({ provider: "ollama", label: "Ollama", modelId: m, ready: true })),
    ...providers.filter((p) => p.id !== "ollama").flatMap((p) => p.models.map((m) => ({ provider: p.id, label: p.label, modelId: m, ready: p.configured }))),
  ];
  // Probed models that aren't in the lists above (e.g. a custom id) still show.
  for (const p of probes.values()) if (!rows.some((r) => r.provider === p.provider && r.modelId === p.modelId)) {
    rows.push({ provider: p.provider, label: p.provider, modelId: p.modelId, ready: true });
  }

  return (
    <>
      <PageHeader
        title="Models"
        intro="Which models can actually drive an agent here. The probe runs four short tool-calling tasks through the same agent loop as chat, with fake tools. Cloud probes cost a few cents of tokens."
      />
      {ollama.error && <p className="mb-6 rounded border border-line-strong bg-surface p-3 text-muted">{ollama.error}. Installed local models appear here when Ollama is running.</p>}
      <ul className="divide-y divide-line border-y border-line bg-surface">
        {rows.map((r) => {
          const probe = probes.get(`${r.provider}:${r.modelId}`);
          return (
            <li key={`${r.provider}:${r.modelId}`} className="grid gap-3 p-4 lg:grid-cols-[280px_1fr_auto] lg:items-center">
              <div className="min-w-0">
                <p className="font-mono font-semibold break-all">{r.modelId}</p>
                <p className="text-[13px] text-muted">{r.label}{r.ready ? "" : " · no key"}</p>
              </div>
              <ProbeCard probe={probe ?? null} />
              <ProbeButton provider={r.provider} modelId={r.modelId} disabled={!r.ready} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
