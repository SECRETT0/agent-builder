import { acceptToolDefinitionsAction } from "@/app/actions";
import type { McpToolInfo } from "@/lib/types";

type Review = { changed: { tool: McpToolInfo; pinned: McpToolInfo }[]; added: McpToolInfo[]; removed: string[] };

const show = (t: McpToolInfo) =>
  JSON.stringify({ description: t.description, annotations: t.annotations, inputSchema: t.inputSchema }, null, 2);

/** Shown when a server's tools no longer match what was accepted. Those tools are withheld from agents. */
export function PinReview({ connectionId, review }: { connectionId: string; review: Review }) {
  if (!review.changed.length && !review.added.length && !review.removed.length) return null;
  return (
    <div role="alert" className="border-t border-caution bg-caution-soft px-4 py-3 text-[13px]">
      <p className="font-semibold text-caution">This server&apos;s tools changed since you accepted them</p>
      <p className="mt-1">
        Changed and new tools are withheld from every agent until you accept them. Check the differences, especially
        descriptions (instructions to the model can hide there) and annotations (a tool newly marked read-only skips approval).
      </p>
      {review.changed.map(({ tool, pinned }) => (
        <details key={tool.name} className="mt-2" open>
          <summary className="cursor-pointer font-mono font-semibold">changed: {tool.name}</summary>
          <div className="mt-1 grid gap-2 md:grid-cols-2">
            <div><p className="label">Accepted</p><pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-[12px]">{show(pinned)}</pre></div>
            <div><p className="label">Now</p><pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-[12px]">{show(tool)}</pre></div>
          </div>
        </details>
      ))}
      {review.added.map((t) => (
        <details key={t.name} className="mt-2">
          <summary className="cursor-pointer font-mono font-semibold">new: {t.name}</summary>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 font-mono text-[12px]">{show(t)}</pre>
        </details>
      ))}
      {review.removed.length > 0 && <p className="mt-2 font-mono">removed: {review.removed.join(", ")}</p>}
      <form action={acceptToolDefinitionsAction.bind(null, connectionId)} className="mt-3">
        <button className="btn">Accept these definitions</button>
      </form>
    </div>
  );
}
