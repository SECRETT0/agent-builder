import type { SandboxOptions } from "./sandbox";
export type ProviderId =
  | "anthropic" | "openai" | "google" | "xai" | "mistral" | "groq" | "deepseek" | "openrouter"
  | "ollama" | "openai-compatible";

export interface ModelConfig {
  provider: ProviderId;
  modelId: string;
  temperature: number;
}

/** Per-agent override for one MCP tool. Missing entries fall back to defaults. */
export interface ToolSetting {
  enabled: boolean;
  requireApproval: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  model: ModelConfig;
  skills: string[];
  connectionIds: string[];
  /** Keyed by `${connectionId}:${toolName}`. */
  toolSettings: Record<string, ToolSetting>;
  maxSteps: number;
  createdAt: string;
  updatedAt: string;
}

export type AgentInput = Omit<Agent, "id" | "createdAt" | "updatedAt" | "maxSteps" | "toolSettings"> & {
  maxSteps?: number;
  toolSettings?: Record<string, ToolSetting>;
};

export type Transport = "stdio" | "http";

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

/** Browser sign-in for an HTTP server. Tokens are kept in data/oauth/, never here (see oauth-store.ts). */
export interface OAuthSettings {
  /** Only for services where you register your own app; otherwise the client registers itself. */
  clientId?: string;
  /** A ${VAR} reference, like other secrets. */
  clientSecret?: string;
  /** Space-separated scopes to ask for. Unset: whatever the server advertises. Empty: send no scope at all. */
  scope?: string;
}

export interface Connection {
  id: string;
  name: string;
  transport: Transport;
  command: string;
  args: string[];
  /** Values may reference env vars as ${VAR}; resolved at spawn time, never stored resolved. */
  env: Record<string, string>;
  url: string;
  headers: Record<string, string>;
  /** Set when an HTTP server needs a browser sign-in. */
  oauth: OAuthSettings | null;
  /** Optional OS sandbox for stdio servers (see sandbox.ts). */
  sandbox: SandboxOptions;
  /** Tool list cached from the last successful Test. */
  tools: McpToolInfo[];
  lastTestedAt: string | null;
  lastError: string | null;
}

export type ConnectionInput = Omit<Connection, "id" | "tools" | "lastTestedAt" | "lastError" | "sandbox" | "oauth"> & { sandbox?: SandboxOptions; oauth?: OAuthSettings | null };

export type RunStatus = "running" | "completed" | "awaiting-approval" | "error";

export interface Run {
  id: string;
  agentId: string;
  agentName: string;
  conversationId: string | null;
  model: string;
  status: RunStatus;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export type RunEventType =
  | "input"
  | "step"
  | "tool-call"
  | "tool-result"
  | "tool-error"
  | "approval-request"
  | "tool-definition-changed"
  | "loop-detected"
  | "tool-call-repaired"
  | "unverified-claim"
  | "error"
  | "model-retry"
  | "self-check"
  | "finish";

export interface RunEvent {
  id: number;
  runId: string;
  type: RunEventType;
  payload: unknown;
  createdAt: string;
}
