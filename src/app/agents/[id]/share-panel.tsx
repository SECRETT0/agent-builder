"use client";
import { useState, useTransition } from "react";
import { exportAgentAction } from "@/app/actions";

export function SharePanel({ agentId, mcpConfig }: { agentId: string; mcpConfig: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ dir: string; warnings: string[] } | { error: string } | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <section className="mt-12 border-t border-line pt-6" aria-labelledby="share-h">
      <h2 id="share-h" className="label mb-4">Take this agent elsewhere</h2>
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h3 className="font-semibold">Export as an Agent Plugin</h3>
          <p className="mt-1 text-[14px] text-muted">
            A folder in the <a className="underline" href="https://agent-plugins.org/specification" target="_blank" rel="noreferrer">Agent Plugins 1.1</a> format: plugin.json, its skills and an mcp.json for its connections.
            Other clients pick up the skills and servers; the prompt, model and tool settings travel in an Agent Builder extension that only this app reads. Secrets are left out.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={pending} onClick={() => start(async () => {
              const r = await exportAgentAction(agentId);
              setResult(r.ok ? r.data! : { error: r.error });
            })}>{pending ? "Exporting…" : "Export to folder"}</button>
            <a className="btn" href={`/api/agents/${agentId}/plugin`} download>Download .zip</a>
          </div>
          {result && "error" in result && <p role="alert" className="mt-2 text-[13px] text-danger">{result.error}</p>}
          {result && "dir" in result && (
            <div role="status" className="mt-3 text-[13px]">
              <p>Written to <code className="font-mono break-all">{result.dir}</code></p>
              {result.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-caution">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              )}
            </div>
          )}
        </div>
        <div>
          <h3 className="font-semibold">Use it from another MCP client</h3>
          <p className="mt-1 text-[14px] text-muted">
            Add this to Claude Code, Cursor or any client that runs stdio servers. The agent appears as one tool that takes a task and returns the answer. Tools that ask first can’t run this way, because nobody is there to approve them. Runs show up on the Runs page.
          </p>
          <pre className="mt-3 max-h-64 overflow-auto rounded border border-line bg-surface p-3 font-mono text-[12px]">{mcpConfig}</pre>
          <button type="button" className="btn mt-2" onClick={async () => { await navigator.clipboard.writeText(mcpConfig); setCopied(true); }}>
            {copied ? "Copied" : "Copy config"}
          </button>
        </div>
      </div>
    </section>
  );
}
