import type { McpToolInfo, ToolSetting } from "./types";

/** Browser-safe helpers shared by the agent form and the runtime. */
export const toolKey = (connectionId: string, toolName: string) => `${connectionId}:${toolName}`;

/**
 * Default approval policy for an MCP tool: anything not explicitly declared read-only
 * (or declared destructive) asks first. Servers that omit annotations are treated as writing.
 */
export function defaultRequiresApproval(tool: McpToolInfo): boolean {
  return tool.annotations?.destructiveHint === true || tool.annotations?.readOnlyHint !== true;
}

/** Effective setting for a tool on an agent: stored toggle, or defaults from the server's annotations. */
export function effectiveSetting(settings: Record<string, ToolSetting>, connectionId: string, tool: McpToolInfo): ToolSetting {
  return settings[toolKey(connectionId, tool.name)] ?? { enabled: true, requireApproval: defaultRequiresApproval(tool) };
}
