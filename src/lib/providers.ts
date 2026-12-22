import type { ProviderId } from "./types";

/**
 * Provider catalog shared by server and browser. Model lists are suggestions for the dropdown
 * (checked against each provider's docs and AI SDK model catalog in December 2026); any model
 * id the provider accepts can be typed in. To add a provider, see README "Providers".
 * `local` providers run on this computer and need no key; offline mode allows them when their
 * address is a loopback one.
 */
export interface ProviderInfo {
  id: ProviderId; label: string; envKey: string | null; models: string[]; local?: boolean; hint?: string;
  /** Where you create a key (used by `agent-builder setup`). */
  keyUrl?: string;
  /** A free call that succeeds only with a valid key, to check one before saving it. */
  check?: { url: string; auth: "bearer" | "x-api-key" | "x-goog-api-key"; headers?: Record<string, string> };
  /** Shown in setup next to the name. */
  tagline?: string;
  /** A lighter, usually less busy model to offer when the chosen one is overloaded or rate-limited. */
  light?: string;
  /** Further light models to try in order after `light`, when that one is busy too. */
  lighter?: string[];
}

export const PROVIDERS: ProviderInfo[] = [
  { id: "anthropic", label: "Anthropic", light: "claude-haiku-5-5", envKey: "ANTHROPIC_API_KEY", tagline: "Claude models", keyUrl: "https://console.anthropic.com/settings/keys", check: { url: "https://api.anthropic.com/v1/models", auth: "x-api-key", headers: { "anthropic-version": "2023-06-01" } }, models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2"] },
  { id: "openai", label: "OpenAI", light: "gpt-5.4-mini", envKey: "OPENAI_API_KEY", tagline: "GPT models", keyUrl: "https://platform.openai.com/api-keys", check: { url: "https://api.openai.com/v1/models", auth: "bearer" }, models: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.4-mini"] },
  { id: "google", label: "Google Gemini", light: "gemini-3.5-flash-lite", lighter: ["gemini-3.1-flash-lite"], envKey: "GOOGLE_GENERATIVE_AI_API_KEY", tagline: "has a free tier", keyUrl: "https://aistudio.google.com/app/apikey", hint: "Free keys have small daily limits (reported as about 20 requests a day for gemini-3.8-flash in late 2026), and one message can use several requests when the agent calls tools. Free keys also leave out some models, such as pro previews.", check: { url: "https://generativelanguage.googleapis.com/v1beta/models", auth: "x-goog-api-key" }, models: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-pro-preview", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"] },
  { id: "xai", label: "xAI Grok", envKey: "XAI_API_KEY", keyUrl: "https://console.x.ai", check: { url: "https://api.x.ai/v1/models", auth: "bearer" }, models: ["grok-4.7", "grok-4.6", "grok-4.5"] },
  { id: "mistral", label: "Mistral", light: "mistral-small-latest", envKey: "MISTRAL_API_KEY", keyUrl: "https://console.mistral.ai/api-keys", check: { url: "https://api.mistral.ai/v1/models", auth: "bearer" }, models: ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "ministral-8b-latest"] },
  { id: "groq", label: "Groq", light: "openai/gpt-oss-20b", envKey: "GROQ_API_KEY", tagline: "fast open models, has a free tier", keyUrl: "https://console.groq.com/keys", check: { url: "https://api.groq.com/openai/v1/models", auth: "bearer" }, models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "moonshotai/kimi-k2-instruct-0905", "llama-3.3-70b-versatile", "qwen/qwen3.6-27b"] },
  { id: "deepseek", label: "DeepSeek", light: "deepseek-v4-flash", envKey: "DEEPSEEK_API_KEY", keyUrl: "https://platform.deepseek.com/api_keys", check: { url: "https://api.deepseek.com/models", auth: "bearer" }, models: ["deepseek-v4-flash", "deepseek-v4-pro"] },
  {
    id: "openrouter", label: "OpenRouter", envKey: "OPENROUTER_API_KEY", tagline: "one key for hundreds of models", keyUrl: "https://openrouter.ai/keys", check: { url: "https://openrouter.ai/api/v1/key", auth: "bearer" }, models: ["openai/gpt-oss-120b", "mistralai/mistral-medium-3-5"],
    hint: "One key for hundreds of models. Type any model id from openrouter.ai/models.",
  },
  { id: "ollama", label: "Ollama (local)", envKey: null, tagline: "free, runs on your computer, needs a strong machine", keyUrl: "https://ollama.com/download", models: ["llama3.2", "qwen3", "mistral"], local: true },
  {
    id: "openai-compatible", label: "OpenAI-compatible (local)", envKey: null, models: [], local: true,
    hint: "LM Studio, llama.cpp server, vLLM, LocalAI or Jan. Set OPENAI_COMPATIBLE_BASE_URL (default http://localhost:1234/v1, LM Studio).",
  },
];

export const PROVIDER_IDS = PROVIDERS.map((p) => p.id) as [ProviderId, ...ProviderId[]];
export const LOCAL_PROVIDERS = new Set<ProviderId>(PROVIDERS.filter((p) => p.local).map((p) => p.id));

/** Light models to fall back on from modelId, in order: none that is modelId or comes before it. */
export function lighterModels(provider: string, modelId: string): string[] {
  const p = PROVIDERS.find((x) => x.id === provider);
  const chain = [p?.light, ...(p?.lighter ?? [])].filter((m): m is string => Boolean(m));
  const at = chain.indexOf(modelId);
  return at >= 0 ? chain.slice(at + 1) : chain;
}

/** The first lighter model to suggest instead of modelId, or null. */
export function lighterModel(provider: string, modelId: string): string | null {
  return lighterModels(provider, modelId)[0] ?? null;
}
