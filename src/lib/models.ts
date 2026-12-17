import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOllama } from "ollama-ai-provider-v2";
import type { LanguageModel } from "ai";
import type { ModelConfig } from "./types";
import { PROVIDERS } from "./providers";

/** Server-only: turns an agent's model config into an AI SDK model. Keys come from .env.local. */
export function getModel(cfg: ModelConfig): LanguageModel {
  switch (cfg.provider) {
    case "anthropic":
      requireKey("ANTHROPIC_API_KEY");
      return createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })(cfg.modelId);
    case "openai":
      requireKey("OPENAI_API_KEY");
      return createOpenAI({ apiKey: process.env.OPENAI_API_KEY })(cfg.modelId);
    case "ollama":
      return createOllama({ baseURL: ollamaBaseUrl() })(cfg.modelId);
    default:
      throw new Error(`Unknown provider "${(cfg as ModelConfig).provider}"`);
  }
}

function requireKey(name: string) {
  if (!process.env[name]) throw new Error(`${name} is not set. Add it to .env.local and restart \`npm run dev\`.`);
}

/** Safe to send to the browser: only whether each provider is configured, never the key. */
export function providerStatus() {
  return PROVIDERS.map((p) => ({ ...p, configured: p.envKey ? Boolean(process.env[p.envKey]) : true }));
}

export const ollamaBaseUrl = () => process.env.OLLAMA_BASE_URL || "http://localhost:11434/api";

/** Models installed in the local Ollama, or an error message if Ollama isn't reachable. */
export async function listOllamaModels(): Promise<{ models: string[]; error: string | null }> {
  try {
    const res = await fetch(`${ollamaBaseUrl()}/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { models: [], error: `Ollama answered ${res.status}` };
    const body = (await res.json()) as { models?: { name: string }[] };
    return { models: (body.models ?? []).map((m) => m.name).sort(), error: null };
  } catch (e) {
    return { models: [], error: `Ollama isn't reachable at ${ollamaBaseUrl()} (${(e as Error).message})` };
  }
}

export interface ModelChoice { provider: string; label: string; modelId: string; ready: boolean }

/** Installed Ollama models first, then the cloud catalog (ready = key present). */
export async function listModelChoices(): Promise<{ choices: ModelChoice[]; ollamaError: string | null }> {
  const ollama = await listOllamaModels();
  const choices: ModelChoice[] = [
    ...ollama.models.map((m) => ({ provider: "ollama", label: "Ollama", modelId: m, ready: true })),
    ...providerStatus().filter((p) => p.id !== "ollama").flatMap((p) => p.models.map((m) => ({ provider: p.id, label: p.label, modelId: m, ready: p.configured }))),
  ];
  return { choices, ollamaError: ollama.error ?? null };
}
