import { PROVIDERS, type ProviderInfo } from "../providers";
import type { ProviderId } from "../types";
import { parseChoice, type PromptIO } from "./wizard";

/**
 * `agent-builder setup`: pick a model provider, open the page where you get a key, check the
 * key with a free call (listing models), and save it to .env.local. Local Ollama needs no key.
 */
const dim = (s: string) => `\x1b[2m${s}\x1b[22m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[22m`;

/** The order setup offers providers in: the common ones first, then local, then the rest. */
export const SETUP_ORDER: ProviderId[] = ["anthropic", "openai", "google", "groq", "openrouter", "ollama", "mistral", "xai", "deepseek", "openai-compatible"];

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
export type KeyCheck = { ok: true } | { ok: false; refused: boolean; message: string };

export async function checkKey(provider: ProviderId, key: string, fetchFn: FetchFn = fetch): Promise<KeyCheck> {
  const p = PROVIDERS.find((x) => x.id === provider);
  if (!p?.check) return { ok: true };
  const headers: Record<string, string> = { ...p.check.headers };
  if (p.check.auth === "bearer") headers.Authorization = `Bearer ${key}`;
  else headers[p.check.auth] = key;
  try {
    const res = await fetchFn(p.check.url, { headers, signal: AbortSignal.timeout(15_000) });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403 || res.status === 400) return { ok: false, refused: true, message: `${p.label} refused this key (HTTP ${res.status}).` };
    return { ok: false, refused: false, message: `${p.label} answered HTTP ${res.status}, so the key couldn't be checked.` };
  } catch (e) {
    return { ok: false, refused: false, message: `Couldn't reach ${p.label}: ${(e as Error).message}` };
  }
}

export interface SetupContext {
  fetch: FetchFn;
  saveKey: (envKey: string, value: string) => void;
  openUrl: (url: string) => void;
  ollamaModels: () => Promise<{ models: string[]; error: string | null }>;
}

/** Returns the model to use, or null when nothing could be set up yet (with steps printed). */
export async function setupWizard(io: PromptIO, ctx: SetupContext): Promise<{ provider: ProviderId; modelId: string } | null> {
  const list = SETUP_ORDER.map((id) => PROVIDERS.find((p) => p.id === id)!).filter(Boolean);
  io.write(`\n${bold("Which AI model do you want to use?")}\n`);
  list.forEach((p, i) => io.write(`  ${dim(`${i + 1}.`)} ${p.label}${p.tagline ? dim(` - ${p.tagline}`) : ""}\n`));
  let pick: number[] | null = null;
  while (!pick) {
    pick = parseChoice((await io.ask("Choose [1]: ")).trim() || "1", list.length);
    if (!pick) io.write(`  Enter a number from 1 to ${list.length}.\n`);
  }
  const p = list[pick[0]];
  return p.local ? setupLocal(io, ctx, p) : setupKey(io, ctx, p);
}

async function setupKey(io: PromptIO, ctx: SetupContext, p: ProviderInfo) {
  io.write(`\nGet a key from ${p.label} here (opening it in your browser):\n  ${p.keyUrl}\n`);
  if (p.keyUrl) ctx.openUrl(p.keyUrl);
  if (p.hint) io.write(dim(`${p.hint}\n`));
  io.write(dim("Create a key, copy it, and paste it below. It's saved only in .env.local on this computer.\n"));
  for (;;) {
    const key = (await (io.askSecret ?? io.ask)(`${p.label} key: `)).trim();
    if (!key) continue;
    io.write(dim("Checking… "));
    const r = await checkKey(p.id, key, ctx.fetch);
    if (r.ok) {
      io.write("works.\n");
      ctx.saveKey(p.envKey!, key);
      return { provider: p.id, modelId: p.models[0] };
    }
    io.write(`${r.message}\n`);
    if (r.refused) { io.write("Check you copied the whole key, then paste it again.\n"); continue; }
    const yes = (await io.ask("Save it anyway? [y/N] ")).trim().toLowerCase();
    if (yes === "y" || yes === "yes") { ctx.saveKey(p.envKey!, key); return { provider: p.id, modelId: p.models[0] }; }
  }
}

async function setupLocal(io: PromptIO, ctx: SetupContext, p: ProviderInfo) {
  if (p.id !== "ollama") {
    io.write(`\n${p.hint ?? ""}\nStart your server, then run ${bold("agent-builder new")} and pick it.\n`);
    return null;
  }
  const { models, error } = await ctx.ollamaModels();
  if (error) {
    io.write(`\nOllama isn't running on this computer (${error}).\n`);
    io.write(`  1. Install it from ${p.keyUrl}\n  2. In a new terminal run: ollama pull qwen3\n  3. Run ${bold("agent-builder setup")} again.\n`);
    io.write(dim("Small local models are less reliable with tools than cloud ones; 8B or larger works best.\n"));
    if (p.keyUrl) ctx.openUrl(p.keyUrl);
    return null;
  }
  if (!models.length) {
    io.write(`\nOllama is running but has no models yet. In a new terminal run: ${bold("ollama pull qwen3")}\nThen run ${bold("agent-builder setup")} again.\n`);
    return null;
  }
  io.write(`\n${bold("Installed models")}\n`);
  models.forEach((m, i) => io.write(`  ${dim(`${i + 1}.`)} ${m}\n`));
  for (;;) {
    const c = parseChoice((await io.ask("Choose [1]: ")).trim() || "1", models.length);
    if (c) return { provider: p.id, modelId: models[c[0]] };
  }
}
