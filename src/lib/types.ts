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
  /** Optional OS sandbox for stdio servers (see sandbox.ts). */
  sandbox: SandboxOptions;
  /** Tool list cached from the last successful Test. */
  tools: McpToolInfo[];
  lastTestedAt: string | null;
  lastError: string | null;
}

export type ConnectionInput = Omit<Connection, "id" | "tools" | "lastTestedAt" | "lastError" | "sandbox"> & { sandbox?: SandboxOptions };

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
  | "finish";

export interface RunEvent {
  id: number;
  runId: string;
  type: RunEventType;
  payload: unknown;
  createdAt: string;
}
