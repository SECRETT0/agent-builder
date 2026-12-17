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
      return createOllama({ baseURL: process.env.OLLAMA_BASE_URL || "http://localhost:11434/api" })(cfg.modelId);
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
