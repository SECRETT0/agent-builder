"use client";
import { useActionState } from "react";
import Link from "next/link";
import { importPluginAction } from "@/app/actions";

export function ImportPlugin() {
  const [state, action, pending] = useActionState(importPluginAction, null);
  return (
    <section className="mb-8 rounded border border-line bg-surface p-4" aria-labelledby="imp-h">
      <h2 id="imp-h" className="font-semibold">Import an Agent Plugin</h2>
      <p className="mt-1 max-w-[70ch] text-[14px] text-muted">
        Point at a plugin folder on this computer (the one with plugin.json), unzipped if you downloaded it. Its skills are copied into skills/ and its MCP servers added as connections. Nothing runs until you use them.
      </p>
      <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-[13px]">
          <span className="label mb-1 block">Folder</span>
          <input name="dir" autoFocus className="field w-full font-mono" placeholder="/path/to/plugin" required />
        </label>
        <button className="btn btn-primary" disabled={pending}>{pending ? "Importing…" : "Import"}</button>
      </form>
      {state && !state.ok && <p role="alert" className="mt-2 text-[13px] text-danger">{state.error}</p>}
      {state?.ok && state.data && (
        <div role="status" className="mt-3 text-[14px]">
          <p>
            Imported {state.data.skills.length} skill{state.data.skills.length === 1 ? "" : "s"} and {state.data.connections.length} connection{state.data.connections.length === 1 ? "" : "s"}
            {state.data.agentId && <> and created an <Link className="underline" href={`/agents/${state.data.agentId}`}>agent</Link></>}.
          </p>
          {state.data.notes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-caution">{state.data.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}
