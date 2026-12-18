import type { ProviderId } from "./types";

/**
 * Provider catalog shared by server and browser. Model lists are suggestions for the dropdown
 * (checked against each provider's docs and AI SDK model catalog in December 2026); any model
 * id the provider accepts can be typed in. To add a provider, see README "Providers".
 * `local` providers run on this computer and need no key; offline mode allows them when their
 * address is a loopback one.
 */
export interface ProviderInfo { id: ProviderId; label: string; envKey: string | null; models: string[]; local?: boolean; hint?: string }

export const PROVIDERS: ProviderInfo[] = [
  { id: "anthropic", label: "Anthropic", envKey: "ANTHROPIC_API_KEY", models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2"] },
  { id: "openai", label: "OpenAI", envKey: "OPENAI_API_KEY", models: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.4-mini"] },
  { id: "google", label: "Google Gemini", envKey: "GOOGLE_GENERATIVE_AI_API_KEY", models: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-pro-preview", "gemini-3.5-flash-lite"] },
  { id: "xai", label: "xAI Grok", envKey: "XAI_API_KEY", models: ["grok-4.7", "grok-4.6", "grok-4.5"] },
  { id: "mistral", label: "Mistral", envKey: "MISTRAL_API_KEY", models: ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "ministral-8b-latest"] },
  { id: "groq", label: "Groq", envKey: "GROQ_API_KEY", models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "moonshotai/kimi-k2-instruct-0905", "llama-3.3-70b-versatile", "qwen/qwen3.6-27b"] },
  { id: "deepseek", label: "DeepSeek", envKey: "DEEPSEEK_API_KEY", models: ["deepseek-v4-flash", "deepseek-v4-pro"] },
  {
    id: "openrouter", label: "OpenRouter", envKey: "OPENROUTER_API_KEY", models: ["openai/gpt-oss-120b", "mistralai/mistral-medium-3-5"],
    hint: "One key for hundreds of models. Type any model id from openrouter.ai/models.",
  },
  { id: "ollama", label: "Ollama (local)", envKey: null, models: ["llama3.2", "qwen3", "mistral"], local: true },
  {
    id: "openai-compatible", label: "OpenAI-compatible (local)", envKey: null, models: [], local: true,
    hint: "LM Studio, llama.cpp server, vLLM, LocalAI or Jan. Set OPENAI_COMPATIBLE_BASE_URL (default http://localhost:1234/v1, LM Studio).",
  },
];

export const PROVIDER_IDS = PROVIDERS.map((p) => p.id) as [ProviderId, ...ProviderId[]];
export const LOCAL_PROVIDERS = new Set<ProviderId>(PROVIDERS.filter((p) => p.local).map((p) => p.id));
