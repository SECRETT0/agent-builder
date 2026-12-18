"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveAgentAction } from "@/app/actions";
import { effectiveSetting, toolKey } from "@/lib/tool-policy";
import { PROVIDERS } from "@/lib/providers";
import type { Agent, Connection, ProviderId, ToolSetting } from "@/lib/types";
import type { ModelProbe } from "@/lib/repo";
import { ProbeCard } from "@/components/probe-card";

type Props = {
  agent: Agent | null;
  skills: { name: string; description: string }[];
  connections: Connection[];
  providers: { id: ProviderId; label: string; envKey: string | null; configured: boolean }[];
  probes: ModelProbe[];
};

function Section({ n, title, hint, children }: { n: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-5 pb-8">
      <div className="mb-4 flex items-baseline gap-3">
        <span className="label text-accent">{n}</span>
        <h2 className="text-[16px] font-semibold">{title}</h2>
      </div>
      {hint && <p className="-mt-2 mb-4 text-muted max-w-[65ch]">{hint}</p>}
      {children}
    </section>
  );
}

export function AgentForm({ agent, skills, connections, providers, probes }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState(agent?.name ?? "");
  const [description, setDescription] = useState(agent?.description ?? "");
  const [systemPrompt, setSystemPrompt] = useState(agent?.systemPrompt ?? "You are a helpful assistant.");
  const [provider, setProvider] = useState<ProviderId>(agent?.model.provider ?? "anthropic");
  const [modelId, setModelId] = useState(agent?.model.modelId ?? PROVIDERS[0].models[0]);
  const [temperature, setTemperature] = useState(agent?.model.temperature ?? 0.7);
  const [maxSteps, setMaxSteps] = useState(agent?.maxSteps ?? 10);
  const [skillSel, setSkillSel] = useState<string[]>(agent?.skills ?? []);
  const [connSel, setConnSel] = useState<string[]>(agent?.connectionIds ?? []);
  const [toolSettings, setToolSettings] = useState<Record<string, ToolSetting>>(agent?.toolSettings ?? {});

  const providerInfo = providers.find((p) => p.id === provider)!;
  const suggestions = PROVIDERS.find((p) => p.id === provider)!.models;

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const manifest = useMemo(() => {
    let enabled = 0;
    let approval = 0;
    for (const c of connections.filter((c) => connSel.includes(c.id))) {
      for (const t of c.tools) {
        const s = effectiveSetting(toolSettings, c.id, t);
        if (s.enabled) enabled++;
        if (s.enabled && s.requireApproval) approval++;
      }
    }
    return { enabled, approval };
  }, [connections, connSel, toolSettings]);

  function setTool(connId: string, tool: Connection["tools"][number], patch: Partial<ToolSetting>) {
    const key = toolKey(connId, tool.name);
    setToolSettings((prev) => ({ ...prev, [key]: { ...effectiveSetting(prev, connId, tool), ...patch } }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await saveAgentAction(agent?.id ?? null, {
        name, description, systemPrompt,
        model: { provider, modelId, temperature },
        skills: skillSel, connectionIds: connSel, toolSettings, maxSteps,
      });
      if (!res.ok) return setError(res.error);
      router.push(`/agents/${res.data!.id}/chat`);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <Section n="00" title="Identity">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="label">Name</span>
              <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            </label>
            <label className="block">
              <span className="label">Description</span>
              <input className="field mt-1" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
            </label>
          </div>
          <label className="mt-4 block">
            <span className="label">System prompt</span>
            <textarea className="field mt-1 min-h-32" value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} />
          </label>
        </Section>

        <Section n="01" title="Model">
          <div className="grid gap-4 md:grid-cols-[180px_1fr_140px_140px]">
            <label className="block">
              <span className="label">Provider</span>
              <select
                className="field mt-1"
                value={provider}
                onChange={(e) => {
                  const p = e.target.value as ProviderId;
                  setProvider(p);
                  setModelId(PROVIDERS.find((x) => x.id === p)!.models[0] ?? "");
                }}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}{p.configured ? "" : " (no key)"}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Model id</span>
              <input className="field mt-1 font-mono" list="model-suggestions" value={modelId} onChange={(e) => setModelId(e.target.value)} required />
              <datalist id="model-suggestions">{suggestions.map((m) => <option key={m} value={m} />)}</datalist>
            </label>
            <label className="block">
              <span className="label">Temperature {temperature.toFixed(1)}</span>
              <input type="range" min={0} max={1} step={0.1} className="mt-3 w-full accent-[var(--color-accent)]" value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className="label">Max tool steps</span>
              <input type="number" min={1} max={100} className="field mt-1 tabular" value={maxSteps} onChange={(e) => setMaxSteps(Number(e.target.value))} />
            </label>
          </div>
          {!providerInfo.configured && (
            <p className="mt-3 text-caution">Set <code className="font-mono">{providerInfo.envKey}</code> in <code className="font-mono">.env.local</code> and restart the dev server before chatting with this agent.</p>
          )}
          <div className="mt-4 rounded-md border border-line bg-surface p-3">
            <p className="label mb-1">Capability probe for this model</p>
            <ProbeCard probe={probes.find((p) => p.provider === provider && p.modelId === modelId) ?? null} />
            <Link href="/models" className="mt-1 inline-block text-[13px] text-accent underline">Probe models</Link>
          </div>
          {PROVIDERS.find((p) => p.id === provider)?.hint && <p className="mt-3 text-muted">{PROVIDERS.find((p) => p.id === provider)!.hint}</p>}
          {provider === "ollama" && <p className="mt-3 text-muted">Ollama must be running locally with this model pulled (<code className="font-mono">ollama pull {modelId}</code>). Tool calling needs a model that supports it.</p>}
        </Section>

        <Section n="02" title="Skills" hint="Only each skill's name and description go into the prompt. The agent calls load_skill to read the full instructions when it needs them.">
          {skills.length === 0 ? (
            <p className="text-muted">No skills yet. <Link href="/skills/new" className="text-accent underline">Create a skill</Link>.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {skills.map((s) => (
                <li key={s.name}>
                  <label className={`flex h-full cursor-pointer gap-3 rounded-md border p-3 ${skillSel.includes(s.name) ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
                    <input type="checkbox" className="mt-1 accent-[var(--color-accent)]" checked={skillSel.includes(s.name)} onChange={() => setSkillSel(toggle(skillSel, s.name))} />
                    <span className="min-w-0">
                      <span className="block font-mono text-[13px] font-semibold">{s.name}</span>
                      <span className="block text-muted">{s.description}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section n="03" title="Connections" hint="Attach MCP servers, then choose which of their tools this agent may use and which need your approval in chat. Defaults come from each tool's read-only annotation.">
          {connections.length === 0 ? (
            <p className="text-muted">No connections yet. <Link href="/connections" className="text-accent underline">Add an MCP server</Link>.</p>
          ) : (
            <ul className="space-y-3">
              {connections.map((c) => {
                const on = connSel.includes(c.id);
                return (
                  <li key={c.id} className={`rounded-md border ${on ? "border-accent" : "border-line"} bg-surface`}>
                    <label className="flex cursor-pointer items-center gap-3 p-3">
                      <input type="checkbox" className="accent-[var(--color-accent)]" checked={on} onChange={() => setConnSel(toggle(connSel, c.id))} />
                      <span className="font-semibold">{c.name}</span>
                      <span className="font-mono text-[12px] text-muted">{c.transport} · {c.tools.length} tools</span>
                    </label>
                    {on && (
                      c.tools.length === 0 ? (
                        <p className="border-t border-line p-3 text-caution">No tools known yet. Open <Link href="/connections" className="underline">Connections</Link> and press Test to discover them.</p>
                      ) : (
                        <table className="w-full border-t border-line text-left text-[13px]">
                          <thead>
                            <tr className="label"><th className="p-2 pl-3 font-normal">Tool</th><th className="p-2 font-normal w-20">Enabled</th><th className="p-2 font-normal w-32">Ask first</th></tr>
                          </thead>
                          <tbody>
                            {c.tools.map((t) => {
                              const s = effectiveSetting(toolSettings, c.id, t);
                              return (
                                <tr key={t.name} className="border-t border-line align-top">
                                  <td className="p-2 pl-3">
                                    <span className="font-mono">{t.name}</span>
                                    {t.annotations?.readOnlyHint ? <span className="ml-2 text-[12px] text-muted">read-only</span> : <span className="ml-2 text-[12px] text-caution">writes</span>}
                                    {t.description && <p className="text-muted line-clamp-2">{t.description}</p>}
                                  </td>
                                  <td className="p-2">
                                    <input type="checkbox" aria-label={`Enable ${t.name}`} className="accent-[var(--color-accent)]" checked={s.enabled} onChange={(e) => setTool(c.id, t, { enabled: e.target.checked })} />
                                  </td>
                                  <td className="p-2">
                                    <input type="checkbox" aria-label={`Require approval for ${t.name}`} className="accent-[var(--color-caution)]" disabled={!s.enabled} checked={s.requireApproval} onChange={(e) => setTool(c.id, t, { requireApproval: e.target.checked })} />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      {/* Manifest: a live summary of what is being assembled. */}
      <aside className="lg:sticky lg:top-8 self-start rounded-md border border-line-strong bg-surface p-4 font-mono text-[12px]">
        <p className="label mb-3">Manifest</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-muted">agent</dt><dd className="truncate">{name || "untitled"}</dd>
          <dt className="text-muted">model</dt><dd className="break-all">{provider}:{modelId}</dd>
          <dt className="text-muted">temp</dt><dd className="tabular">{temperature.toFixed(1)}</dd>
          <dt className="text-muted">steps</dt><dd className="tabular">≤ {maxSteps}</dd>
          <dt className="text-muted">skills</dt><dd>{skillSel.length ? skillSel.join(", ") : "none"}</dd>
          <dt className="text-muted">tools</dt>
          <dd className="tabular">
            {manifest.enabled + (skillSel.length ? 2 : 0)} total
            {manifest.approval > 0 && <span className="block text-caution">{manifest.approval} ask first</span>}
          </dd>
        </dl>
        {error && <p role="alert" className="mt-4 rounded border border-danger bg-danger-soft p-2 font-sans text-danger">{error}</p>}
        <button className="btn btn-primary mt-4 w-full justify-center" disabled={pending}>
          {pending ? "Saving…" : agent ? "Save and open chat" : "Create agent"}
        </button>
      </aside>
    </form>
  );
}
