import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { effectiveSetting, toolKey } from "./tool-policy";
import type { Connection, ToolSetting } from "./types";

export { toolKey };

/** The minimum of an MCP client this module needs; lets tests pass a fake. */
export interface ToolCaller {
  callTool(req: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>;
}

/** Model-facing tool names must match ^[a-zA-Z0-9_-]{1,64}$ for most providers. */
export function exposedToolName(connectionName: string, toolName: string) {
  const prefix = connectionName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "mcp";
  return `${prefix}__${toolName}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

type McpResult = { isError?: boolean; content?: unknown[]; structuredContent?: unknown; toolResult?: unknown };

export function buildMcpTools(
  attached: { connection: Connection; client: ToolCaller }[],
  settings: Record<string, ToolSetting>,
): { tools: ToolSet; approvalRequired: string[] } {
  const tools: ToolSet = {};
  const approvalRequired: string[] = [];

  for (const { connection, client } of attached) {
    for (const info of connection.tools) {
      const setting = effectiveSetting(settings, connection.id, info);
      if (!setting.enabled) continue;
      const name = exposedToolName(connection.name, info.name);
      tools[name] = dynamicTool({
        description: info.description ?? `${info.name} (from ${connection.name})`,
        inputSchema: jsonSchema(info.inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (input) => {
          const res = (await client.callTool({ name: info.name, arguments: (input ?? {}) as Record<string, unknown> })) as McpResult;
          const content = res.content ?? res.toolResult ?? res.structuredContent ?? null;
          if (res.isError) {
            const text = Array.isArray(content)
              ? content.map((c) => (c as { text?: string }).text ?? "").join("\n")
              : JSON.stringify(content);
            throw new Error(text || `MCP tool ${info.name} returned an error`);
          }
          return content;
        },
      });
      if (setting.requireApproval) approvalRequired.push(name);
    }
  }
  return { tools, approvalRequired };
}
