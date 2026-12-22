import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { effectiveSetting, toolKey } from "./tool-policy";
import type { Connection, ProviderId, ToolSetting } from "./types";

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

/**
 * Providers whose AI SDK adapter passes images in tool results to the model as images. The
 * others turn them into base64 text, which would flood the context, so they get a note instead.
 * Whether the chosen model can see is up to the model.
 */
export const IMAGE_RESULT_PROVIDERS = new Set<ProviderId>(["anthropic", "openai", "google", "xai"]);

type Part = { type?: string; text?: string; data?: string; mimeType?: string };
const isImage = (p: unknown): p is Part & { data: string } => (p as Part)?.type === "image" && typeof (p as Part).data === "string";
const hasImage = (content: unknown): content is Part[] => Array.isArray(content) && content.some(isImage);

/** Image results without the image data, for logs and for models that can't take them. */
export function withoutImages(content: unknown, note = "image not stored"): unknown {
  if (!hasImage(content)) return content;
  return content.map((p) => (isImage(p) ? { type: "text", text: `[${note}: ${p.mimeType ?? "image"}, ${Math.round((p.data.length * 3) / 4 / 1000)} KB]` } : p));
}

type McpResult = { isError?: boolean; content?: unknown[]; structuredContent?: unknown; toolResult?: unknown };

export function buildMcpTools(
  attached: { connection: Connection; client: ToolCaller }[],
  settings: Record<string, ToolSetting>,
  opts: { images?: boolean } = {},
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
          return opts.images ? content : withoutImages(content, "image left out: this model provider can't receive images from tools");
        },
        toModelOutput: ({ output }) =>
          hasImage(output)
            ? {
                type: "content",
                value: output.map((p) =>
                  isImage(p)
                    ? { type: "file" as const, mediaType: p.mimeType ?? "image/png", data: { type: "data" as const, data: p.data } }
                    : { type: "text" as const, text: p.text ?? JSON.stringify(p) },
                ),
              }
            : typeof output === "string"
              ? { type: "text", value: output }
              : { type: "json", value: (output ?? null) as never },
      });
      if (setting.requireApproval) approvalRequired.push(name);
    }
  }
  return { tools, approvalRequired };
}
