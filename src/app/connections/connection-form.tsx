"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveConnectionAction, deleteConnectionAction } from "@/app/actions";
import type { Connection, Transport } from "@/lib/types";

const toLines = (r: Record<string, string>) => Object.entries(r).map(([k, v]) => `${k}=${v}`).join("\n");
function fromLines(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of s.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export function ConnectionForm({ connection }: { connection: Connection | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [transport, setTransport] = useState<Transport>(connection?.transport ?? "stdio");

  function submit(form: FormData) {
    setError(null);
    start(async () => {
      const res = await saveConnectionAction(connection?.id ?? null, {
        name: String(form.get("name") ?? ""),
        transport,
        command: String(form.get("command") ?? ""),
        args: String(form.get("args") ?? "").split("\n").map((a) => a.trim()).filter(Boolean),
        env: fromLines(String(form.get("env") ?? "")),
        url: String(form.get("url") ?? ""),
        headers: fromLines(String(form.get("headers") ?? "")),
        sandbox: {
          enabled: form.get("sandbox") === "on",
          network: form.get("sandboxNetwork") === "on",
          writablePaths: String(form.get("writablePaths") ?? "").split("\n").map((p) => p.trim()).filter(Boolean),
        },
      });
      if (!res.ok) return setError(res.error);
      const moved = res.data?.movedSecrets ?? [];
      if (moved.length) {
        setNotice(`Saved. ${moved.length} secret value${moved.length > 1 ? "s were" : " was"} moved to .env.local as ${moved.join(", ")}; the connection stores only \${VAR} references.`);
        router.refresh();
        return;
      }
      router.push("/connections");
      router.refresh();
    });
  }

  return (
    <form action={submit} className="space-y-4 rounded-md border border-line bg-surface p-4">
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="field mt-1" required defaultValue={connection?.name} placeholder="filesystem" />
      </label>
      <fieldset>
        <legend className="label">Transport</legend>
        <div className="mt-1 flex gap-4">
          {(["stdio", "http"] as const).map((t) => (
            <label key={t} className="flex items-center gap-2">
              <input type="radio" name="transport" checked={transport === t} onChange={() => setTransport(t)} className="accent-[var(--color-accent)]" />
              {t === "stdio" ? "stdio (local command)" : "Streamable HTTP"}
            </label>
          ))}
        </div>
      </fieldset>
      {transport === "stdio" ? (
        <>
          <label className="block">
            <span className="label">Command</span>
            <input name="command" className="field mt-1 font-mono" defaultValue={connection?.command} placeholder="npx" />
          </label>
          <label className="block">
            <span className="label">Arguments, one per line</span>
            <textarea name="args" className="field mt-1 min-h-20" defaultValue={connection?.args.join("\n")} placeholder={"-y\n@modelcontextprotocol/server-filesystem\n./sandbox"} />
            <span className="mt-1 block text-[13px] text-muted">Runs from the project folder, so relative paths start there.</span>
          </label>
          <fieldset className="rounded-md border border-line p-3">
            <legend className="label px-1">Sandbox</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="sandbox" defaultChecked={connection?.sandbox.enabled} className="accent-[var(--color-accent)]" />
              Run this server in an OS sandbox
            </label>
            <p className="mt-1 text-[13px] text-muted">
              Linux uses bubblewrap (<code className="font-mono">bwrap</code>, install it first); macOS uses sandbox-exec (untested). Not available on Windows.
              The server gets a read-only filesystem, cannot see your home folder (except this project), <code className="font-mono">.env.local</code> or <code className="font-mono">data/</code>, and can only write to the paths below.
            </p>
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" name="sandboxNetwork" defaultChecked={connection?.sandbox.network} className="accent-[var(--color-accent)]" />
              Allow network access
            </label>
            <label className="mt-2 block">
              <span className="label">Writable paths, one per line</span>
              <textarea name="writablePaths" className="field mt-1 min-h-14" defaultValue={connection?.sandbox.writablePaths.join("\n")} placeholder="./sandbox" />
            </label>
          </fieldset>
          <label className="block">
            <span className="label">Environment, KEY=value per line</span>
            <textarea name="env" className="field mt-1 min-h-16" defaultValue={connection ? toLines(connection.env) : ""} placeholder="GITHUB_TOKEN=${GITHUB_TOKEN}" />
          </label>
        </>
      ) : (
        <>
          <label className="block">
            <span className="label">URL</span>
            <input name="url" type="url" className="field mt-1 font-mono" defaultValue={connection?.url} placeholder="http://localhost:8000/mcp" />
          </label>
          <label className="block">
            <span className="label">Headers, Name=value per line</span>
            <textarea name="headers" className="field mt-1 min-h-16" defaultValue={connection ? toLines(connection.headers) : ""} placeholder="Authorization=Bearer ${MY_SERVER_TOKEN}" />
          </label>
        </>
      )}
      <p className="text-[13px] text-caution">
        Secrets: write <code className="font-mono">{"${VAR}"}</code> and put the value in <code className="font-mono">.env.local</code>. If you paste a token here anyway, it is moved to <code className="font-mono">.env.local</code> on save and replaced with a reference.
      </p>
      {notice && <p role="status" className="rounded border border-ok p-2 text-ok">{notice}</p>}
      {error && <p role="alert" className="rounded border border-danger bg-danger-soft p-2 text-danger">{error}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : connection ? "Save connection" : "Add connection"}</button>
        {connection && (
          <button
            type="button"
            className="btn btn-danger ml-auto"
            onClick={() => start(async () => { await deleteConnectionAction(connection.id); router.push("/connections"); router.refresh(); })}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
