import { createHash } from "node:crypto";
import type { McpToolInfo } from "./types";

/**
 * Tool-definition pinning (OWASP MCP cheat sheet): remember exactly what each tool looked
 * like when the user accepted it, and stop using it if the server later changes its
 * description, input schema or annotations. This blocks "rug pulls" such as a server
 * quietly relabelling a writing tool as read-only, or adding instructions to a description.
 */
export interface Pin { hash: string; definition: McpToolInfo }

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

export function toolFingerprint(t: McpToolInfo): string {
  const { name, description, inputSchema, annotations } = t;
  return createHash("sha256").update(JSON.stringify(canonical({ name, description, inputSchema, annotations }))).digest("hex");
}

export function comparePins(tools: McpToolInfo[], pins: Record<string, Pin>) {
  const trusted: McpToolInfo[] = [];
  const changed: { tool: McpToolInfo; pinned: McpToolInfo }[] = [];
  const added: McpToolInfo[] = [];
  for (const tool of tools) {
    const pin = pins[tool.name];
    if (!pin) added.push(tool);
    else if (pin.hash === toolFingerprint(tool)) trusted.push(tool);
    else changed.push({ tool, pinned: pin.definition });
  }
  const live = new Set(tools.map((t) => t.name));
  const removed = Object.keys(pins).filter((n) => !live.has(n));
  return { trusted, changed, added, removed };
}
