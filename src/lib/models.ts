import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOllama } from "ollama-ai-provider-v2";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createXai } from "@ai-sdk/xai";
import { createMistral } from "@ai-sdk/mistral";
import { createGroq } from "@ai-sdk/groq";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { ModelConfig } from "./types";
import { PROVIDERS } from "./providers";

/** Server-only: turns an agent's model config into an AI SDK model. Keys come from .env.local. */
export function getModel(cfg: ModelConfig): LanguageModel {
  switch (cfg.provider) {
    case "anthropic":
      return createAnthropic({ apiKey: requireKey("ANTHROPIC_API_KEY") })(cfg.modelId);
    case "openai":
      return createOpenAI({ apiKey: requireKey("OPENAI_API_KEY") })(cfg.modelId);
    case "google":
      // GOOGLE_GENERATIVE_AI_BASE_URL: optional, for a proxy or a local stand-in when testing.
      return createGoogleGenerativeAI({ apiKey: requireKey("GOOGLE_GENERATIVE_AI_API_KEY"), baseURL: process.env.GOOGLE_GENERATIVE_AI_BASE_URL || undefined })(cfg.modelId);
    case "xai":
      return createXai({ apiKey: requireKey("XAI_API_KEY") })(cfg.modelId);
    case "mistral":
      return createMistral({ apiKey: requireKey("MISTRAL_API_KEY") })(cfg.modelId);
    case "groq":
      return createGroq({ apiKey: requireKey("GROQ_API_KEY") })(cfg.modelId);
    case "deepseek":
      return createDeepSeek({ apiKey: requireKey("DEEPSEEK_API_KEY") })(cfg.modelId);
    case "openrouter":
      return createOpenAICompatible({ name: "openrouter", baseURL: "https://openrouter.ai/api/v1", apiKey: requireKey("OPENROUTER_API_KEY") })(cfg.modelId);
    case "ollama":
      return createOllama({ baseURL: ollamaBaseUrl() })(cfg.modelId);
    case "openai-compatible":
      return createOpenAICompatible({ name: "openai-compatible", baseURL: compatibleBaseUrl(), apiKey: process.env.OPENAI_COMPATIBLE_API_KEY || undefined })(cfg.modelId);
    default:
      throw new Error(`Unknown provider "${(cfg as ModelConfig).provider}"`);
  }
}

function requireKey(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Add it to .env.local (see .env.example).`);
  return v;
}

/** Safe to send to the browser: only whether each provider is configured, never the key. */
export function providerStatus() {
  return PROVIDERS.map((p) => ({ ...p, configured: p.envKey ? Boolean(process.env[p.envKey]) : true }));
}

export const ollamaBaseUrl = () => process.env.OLLAMA_BASE_URL || "http://localhost:11434/api";
export const compatibleBaseUrl = () => (process.env.OPENAI_COMPATIBLE_BASE_URL || "http://localhost:1234/v1").replace(/\/+$/, "");

/** Where a local provider's server lives, or null for cloud providers. */
export function localProviderUrl(provider: string): string | null {
  if (provider === "ollama") return ollamaBaseUrl();
  if (provider === "openai-compatible") return compatibleBaseUrl();
  return null;
}

/** Models served by an OpenAI-compatible local server (GET /models), or an error message. */
export async function listCompatibleModels(): Promise<{ models: string[]; error: string | null }> {
  try {
    const key = process.env.OPENAI_COMPATIBLE_API_KEY;
    const res = await fetch(`${compatibleBaseUrl()}/models`, { signal: AbortSignal.timeout(3000), headers: key ? { authorization: `Bearer ${key}` } : {} });
    if (!res.ok) return { models: [], error: `${compatibleBaseUrl()} answered ${res.status}` };
    const j = (await res.json()) as { data?: { id: string }[] };
    return { models: (j.data ?? []).map((m) => m.id), error: null };
  } catch {
    return { models: [], error: `No OpenAI-compatible server at ${compatibleBaseUrl()}` };
  }
}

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
  const [ollama, compatible] = await Promise.all([listOllamaModels(), listCompatibleModels()]);
  const choices: ModelChoice[] = [
    ...ollama.models.map((m) => ({ provider: "ollama", label: "Ollama", modelId: m, ready: true })),
    ...compatible.models.map((m) => ({ provider: "openai-compatible", label: "OpenAI-compatible", modelId: m, ready: true })),
    ...providerStatus().filter((p) => !p.local && p.configured).flatMap((p) => p.models.map((m) => ({ provider: p.id, label: p.label, modelId: m, ready: true }))),
  ];
  return { choices, ollamaError: ollama.error ?? null };
}
