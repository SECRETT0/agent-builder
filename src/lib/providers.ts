import type { ProviderId } from "./types";

/**
 * Provider catalog shared by server and browser. Model lists are suggestions for the dropdown;
 * any model id the provider accepts can be typed in. To add a provider, see README "Add a provider".
 */
export const PROVIDERS: { id: ProviderId; label: string; envKey: string | null; models: string[] }[] = [
  { id: "anthropic", label: "Anthropic", envKey: "ANTHROPIC_API_KEY", models: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] },
  { id: "openai", label: "OpenAI", envKey: "OPENAI_API_KEY", models: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.4-mini"] },
  { id: "ollama", label: "Ollama (local)", envKey: null, models: ["llama3.2", "qwen3", "mistral"] },
];
