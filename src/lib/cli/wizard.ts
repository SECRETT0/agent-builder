import type { Db } from "../db";
import * as repo from "../repo";
import { extractSecrets } from "../secrets";
import { DEFAULT_SANDBOX } from "../sandbox";
import { effectiveSetting, toolKey } from "../tool-policy";
import type { Agent, Connection, ModelConfig, ProviderId, ToolSetting } from "../types";
import { PROVIDER_IDS } from "../providers";
import { catalogConnection, CONNECTOR_CATALOG, type CatalogEntry, type CatalogField } from "../connector-catalog";
import { secureConnectionInput } from "../secrets";
import type { ConnectionInput } from "../types";

/** Short terminal prompts for creating an agent and adding an MCP connection. */
export interface PromptIO {
  write(s: string): void;
  ask(question: string): Promise<string>;
  /** Like ask, but what's typed or pasted isn't shown (API keys). */
  askSecret?(question: string): Promise<string>;
}

const dim = (s: string) => `\x1b[2m${s}\x1b[22m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[22m`;

/** "2" → [1]; with multi: "1,3", "1-3", "all", "" (none). Null when invalid. */
export function parseChoice(input: string, count: number, multi = false): number[] | null {
  const t = input.trim().toLowerCase();
  if (multi && t === "") return [];
  if (multi && t === "all") return Array.from({ length: count }, (_, i) => i);
  const out: number[] = [];
  for (const part of t.split(/[\s,]+/).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(part);
    const nums = range ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i) : /^\d+$/.test(part) ? [Number(part)] : null;
    if (!nums || nums.length === 0) return null;
    for (const n of nums) {
      if (n < 1 || n > count) return null;
      if (!out.includes(n - 1)) out.push(n - 1);
    }
  }
  if (out.length === 0 || (!multi && out.length > 1)) return null;
  return out;
}

/** Split a command line into program and arguments, honouring single and double quotes. */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let cur = "", quote: string | null = null, any = false;
  for (const ch of line.trim()) {
    if (quote) {
      if (ch === quote) quote = null; else cur += ch;
    } else if (ch === '"' || ch === "'") { quote = ch; any = true; }
    else if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ""; any = false; }
    else cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}

async function askRequired(io: PromptIO, q: string): Promise<string> {
  for (;;) {
    const a = (await io.ask(q)).trim();
    if (a) return a;
    io.write("  Please enter a value.\n");
  }
}

async function askYesNo(io: PromptIO, q: string, def = false): Promise<boolean> {
  const a = (await io.ask(`${q} ${def ? "[Y/n]" : "[y/N]"} `)).trim().toLowerCase();
  return a === "" ? def : a.startsWith("y");
}

function list(io: PromptIO, items: string[]) {
  items.forEach((s, i) => io.write(`  ${dim(`${i + 1}.`)} ${s}\n`));
}

export interface WizardContext {
  db: Db;
  providers: { id: ProviderId; label: string; envKey: string | null; models: string[]; configured: boolean; local?: boolean }[];
  skills: { name: string; description: string }[];
  /** Installed models for a local provider (Ollama, OpenAI-compatible); [] otherwise. */
  localModels: (provider: ProviderId) => Promise<string[]>;
}

async function pickModel(io: PromptIO, ctx: WizardContext, current?: ModelConfig): Promise<ModelConfig> {
  io.write(`\n${bold("Model provider")}\n`);
  list(io, ctx.providers.map((p) => `${p.label}${p.configured ? "" : dim(` (needs ${p.envKey} in .env.local)`)}`));
  const firstCloud = ctx.providers.findIndex((p) => p.configured && !p.local);
  const def = current ? Math.max(0, ctx.providers.findIndex((p) => p.id === current.provider))
    : Math.max(0, firstCloud >= 0 ? firstCloud : ctx.providers.findIndex((p) => p.configured));
  let pi: number[] | null = null;
  while (!pi) {
    const a = await io.ask(`Provider [${def + 1}]: `);
    pi = a.trim() === "" ? [def] : parseChoice(a, ctx.providers.length);
    if (!pi) io.write(`  Enter a number from 1 to ${ctx.providers.length}.\n`);
  }
  const provider = ctx.providers[pi[0]];
  if (!provider.configured) io.write(dim(`  Add ${provider.envKey}=… to .env.local before chatting with this agent.\n`));

  const installed = provider.local ? await ctx.localModels(provider.id) : [];
  const models = [...installed, ...provider.models.filter((m) => !installed.includes(m))];
  if (current && current.provider === provider.id && !models.includes(current.modelId)) models.unshift(current.modelId);
  const defModel = current && current.provider === provider.id ? models.indexOf(current.modelId) + 1 : 1;
  io.write(`\n${bold("Model")}${installed.length ? dim(" (installed models first)") : ""}\n`);
  list(io, models);
  let modelId = "";
  while (!modelId) {
    const a = (await io.ask(models.length ? `Model number or id [${defModel}]: ` : "Model id: ")).trim();
    if (a === "" && models.length) modelId = models[defModel - 1];
    else if (/^\d+$/.test(a)) { const c = parseChoice(a, models.length); if (c) modelId = models[c[0]]; else io.write(`  Enter 1 to ${models.length}, or type a model id.\n`); }
    else modelId = a;
  }
  return { provider: provider.id, modelId, temperature: current?.temperature ?? 0.3 };
}

async function pickMany<T>(io: PromptIO, title: string, items: T[], label: (t: T) => string, current: number[] = []): Promise<number[]> {
  io.write(`\n${bold(title)} ${dim("(numbers like 1,3 or 1-4, 'all', or blank for none)")}\n`);
  list(io, items.map(label));
  const def = current.map((i) => i + 1).join(",");
  for (;;) {
    const a = await io.ask(def ? `${title} [${def}]: ` : `${title}: `);
    const c = a.trim() === "" && def ? current : parseChoice(a, items.length, true);
    if (c) return c;
    io.write("  Use numbers from the list.\n");
  }
}

const skillLabel = (s: { name: string; description: string }) => `${s.name} ${dim(`- ${s.description.length > 90 ? `${s.description.slice(0, 89)}…` : s.description}`)}`;
const connLabel = (c: Connection) => `${c.name} ${dim(c.transport === "stdio" ? `${c.command} ${c.args.join(" ")}` : c.url)}`;
const DEFAULT_PROMPT = "You are a helpful assistant. Use your skills and tools when they fit the request, and say plainly when you can't do something.";

export async function createAgentWizard(io: PromptIO, ctx: WizardContext): Promise<Agent> {
  io.write(`\n${bold("New agent")}\n`);
  const name = await askRequired(io, "Name: ");
  const model = await pickModel(io, ctx);

  let skills: string[] = [];
  if (ctx.skills.length) skills = (await pickMany(io, "Skills", ctx.skills, skillLabel)).map((i) => ctx.skills[i].name);

  const connections = repo.listConnections(ctx.db);
  let connectionIds: string[] = [];
  if (connections.length) connectionIds = (await pickMany(io, "Connections", connections, connLabel)).map((i) => connections[i].id);
  else io.write(dim("\nNo connections yet. Add one later with: npm run cli -- connect\n"));

  const prompt = (await io.ask(`\nInstructions for the agent ${dim("(one line, blank for a sensible default)")}: `)).trim();
  return repo.createAgent(ctx.db, { name, description: "", systemPrompt: prompt || DEFAULT_PROMPT, model, skills, connectionIds });
}

/** Menu to change one part of an agent at a time, including per-tool permissions. Saves on 0. */
/** `edit <agent> --model provider:model …` and friends: split words into positionals and --flags. */
export function parseArgs(words: string[]): { positional: string[]; flags: Record<string, string | true> } {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("--")) { positional.push(w); continue; }
    const eq = w.indexOf("=");
    if (eq > 0) flags[w.slice(2, eq)] = w.slice(eq + 1);
    else if (i + 1 < words.length && !words[i + 1].startsWith("--")) flags[w.slice(2)] = words[++i];
    else flags[w.slice(2)] = true;
  }
  return { positional, flags };
}

export const EDIT_FLAGS = ["name", "model", "temperature", "instructions", "description", "skills", "add-skill", "remove-skill",
  "connections", "add-connection", "remove-connection", "max-steps"] as const;

const csv = (v: string | true | undefined) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);

/** Apply edit flags to an agent and save it. Throws with a plain message on anything unknown. */
export function applyAgentEdits(db: Db, agent: Agent, flags: Record<string, string | true>, skills: { name: string }[]): Agent {
  const unknown = Object.keys(flags).filter((f) => !(EDIT_FLAGS as readonly string[]).includes(f));
  if (unknown.length) throw new Error(`Unknown option --${unknown[0]}. Options: ${EDIT_FLAGS.map((f) => `--${f}`).join(" ")}`);
  for (const [k, v] of Object.entries(flags)) if (v === true) throw new Error(`--${k} needs a value.`);
  const a = structuredClone(agent);
  const str = (k: string) => flags[k] as string | undefined;

  if (str("name")?.trim()) a.name = str("name")!.trim();
  if (str("description") !== undefined) a.description = str("description")!;
  if (str("instructions")?.trim()) a.systemPrompt = str("instructions")!.trim();
  if (str("model")) {
    const m = str("model")!;
    const i = m.indexOf(":");
    const provider = m.slice(0, i) as ProviderId;
    if (i < 1 || !PROVIDER_IDS.includes(provider) || !m.slice(i + 1)) {
      throw new Error(`Model must look like provider:model, e.g. ollama:llama3.2. "${m.slice(0, Math.max(i, 0)) || m}" is not one of: ${PROVIDER_IDS.join(", ")}`);
    }
    a.model = { ...a.model, provider, modelId: m.slice(i + 1) };
  }
  if (str("temperature") !== undefined) {
    const t = Number(str("temperature"));
    if (!Number.isFinite(t) || t < 0 || t > 2) throw new Error("--temperature must be a number from 0 to 2.");
    a.model.temperature = t;
  }
  if (str("max-steps") !== undefined) {
    const n = Number(str("max-steps"));
    if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("--max-steps must be a whole number from 1 to 100.");
    a.maxSteps = n;
  }

  const skillName = (n: string) => {
    if (!skills.some((s) => s.name === n)) throw new Error(`No skill named "${n}". See: agent-builder skills`);
    return n;
  };
  if (flags.skills !== undefined) a.skills = csv(flags.skills).map(skillName);
  for (const n of csv(flags["add-skill"]).map(skillName)) if (!a.skills.includes(n)) a.skills.push(n);
  const drop = csv(flags["remove-skill"]);
  a.skills = a.skills.filter((n) => !drop.includes(n));

  const conns = repo.listConnections(db);
  const connId = (n: string) => {
    const c = conns.find((x) => x.name.toLowerCase() === n.toLowerCase() || x.id === n);
    if (!c) throw new Error(`No connection named "${n}". See: agent-builder connections`);
    return c.id;
  };
  if (flags.connections !== undefined) a.connectionIds = csv(flags.connections).map(connId);
  for (const id of csv(flags["add-connection"]).map(connId)) if (!a.connectionIds.includes(id)) a.connectionIds.push(id);
  const dropC = csv(flags["remove-connection"]).map(connId);
  a.connectionIds = a.connectionIds.filter((id) => !dropC.includes(id));

  return repo.updateAgent(db, a.id, a);
}

export const describeSetting = (s: ToolSetting) => (!s.enabled ? "off" : s.requireApproval ? "asks first" : "runs without asking");

const MODES: Record<string, ToolSetting> = {
  run: { enabled: true, requireApproval: false },
  ask: { enabled: true, requireApproval: true },
  off: { enabled: false, requireApproval: true },
};

/** `tool <agent> <connection>/<tool> run|ask|off`. The connection part may be left out when the tool name is unique. */
export function setToolPermission(db: Db, agent: Agent, ref: string, mode: string): Agent {
  const setting = MODES[mode];
  if (!setting) throw new Error("The setting must be run, ask or off.");
  const slash = ref.lastIndexOf("/");
  const connName = slash > 0 ? ref.slice(0, slash).toLowerCase() : null;
  const toolName = slash > 0 ? ref.slice(slash + 1) : ref;
  const matches = agent.connectionIds.flatMap((id) => {
    const c = repo.getConnection(db, id);
    if (!c || (connName && c.name.toLowerCase() !== connName)) return [];
    return c.tools.filter((t) => t.name === toolName).map((t) => ({ c, t }));
  });
  if (!matches.length) throw new Error(`${agent.name} has no tool "${ref}". See: agent-builder show "${agent.name}"`);
  if (matches.length > 1) throw new Error(`More than one connection has "${toolName}". Write it as connection/${toolName}.`);
  const { c, t } = matches[0];
  return repo.updateAgent(db, agent.id, { ...agent, toolSettings: { ...agent.toolSettings, [toolKey(c.id, t.name)]: setting } });
}

export async function connectWizard(io: PromptIO, ctx: { db: Db; saveSecrets: (vars: Record<string, string>) => void; sandboxAvailable: boolean }): Promise<Connection> {
  io.write(`\n${bold("New connection")} ${dim("(an MCP server)")}\n`);
  const name = await askUniqueName(io, ctx.db, "Name: ");
  io.write(`  ${dim("1.")} A program on this computer (stdio)\n  ${dim("2.")} A server at a URL (Streamable HTTP)\n`);
  let t: number[] | null = null;
  while (!t) { t = parseChoice(await io.ask("Type [1]: ") || "1", 2); if (!t) io.write("  Enter 1 or 2.\n"); }

  if (t[0] === 0) {
    let argv: string[] = [];
    while (!argv.length) argv = splitCommand(await askRequired(io, "Command (e.g. npx -y @modelcontextprotocol/server-filesystem ./sandbox): "));
    const env: Record<string, string> = {};
    for (;;) {
      const line = (await io.ask(`Environment variable ${dim("NAME=value, blank to finish")}: `)).trim();
      if (!line) break;
      const i = line.indexOf("=");
      if (i < 1) { io.write("  Use NAME=value.\n"); continue; }
      env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    const ex = extractSecrets(name, "env", env);
    if (ex.moved.length) {
      ctx.saveSecrets(Object.fromEntries(ex.moved.map((m) => [m.name, m.value])));
      io.write(dim(`  Moved ${ex.moved.map((m) => m.name).join(", ")} to .env.local; the database keeps only a reference.\n`));
    }
    let sandbox = DEFAULT_SANDBOX;
    if (ctx.sandboxAvailable && await askYesNo(io, "Run it in the OS sandbox (read-only system, no home folder, no network)?")) {
      const network = await askYesNo(io, "Allow network access?");
      const writable = (await io.ask(`Folders it may write to ${dim("(comma separated, blank for none)")}: `)).split(",").map((s) => s.trim()).filter(Boolean);
      sandbox = { enabled: true, network, writablePaths: writable };
    }
    return repo.createConnection(ctx.db, { name, transport: "stdio", command: argv[0], args: argv.slice(1), env: ex.values, url: "", headers: {}, sandbox });
  }

  let url = "";
  while (!url) {
    const a = await askRequired(io, "URL: ");
    try { url = new URL(a).href; } catch { io.write("  That isn't a full URL (https://…).\n"); }
  }
  const headers: Record<string, string> = {};
  for (;;) {
    const line = (await io.ask(`Header ${dim("Name: value, blank to finish")}: `)).trim();
    if (!line) break;
    const i = line.indexOf(":");
    if (i < 1) { io.write("  Use Name: value.\n"); continue; }
    headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const ex = extractSecrets(name, "header", headers);
  if (ex.moved.length) {
    ctx.saveSecrets(Object.fromEntries(ex.moved.map((m) => [m.name, m.value])));
    io.write(dim(`  Moved ${ex.moved.map((m) => m.name).join(", ")} to .env.local.\n`));
  }
  return repo.createConnection(ctx.db, { name, transport: "http", command: "", args: [], env: {}, url, headers: ex.values });
}

/** Connection names must be unique: tools are prefixed with them and .env.local names come from them. */
export function connectionNameTaken(db: Db, name: string) {
  return repo.listConnections(db).some((c) => c.name.toLowerCase() === name.trim().toLowerCase());
}

async function askUniqueName(io: PromptIO, db: Db, q: string, def?: string): Promise<string> {
  for (;;) {
    const name = (await io.ask(q)).trim() || def || "";
    if (!name) { io.write("  This one is required.\n"); continue; }
    if (connectionNameTaken(db, name)) { io.write(`  A connection called "${name}" already exists. Pick another name.\n`); continue; }
    return name;
  }
}

const NEEDS: Record<string, string> = { none: "nothing", "api-key": "key" };
/** What an entry asks of you, in a few words. */
export function catalogNeeds(e: CatalogEntry) {
  if (e.auth === "oauth") return e.oauth?.client === "own-app" ? "your own app, then sign in" : "sign in";
  if (e.category === "Microsoft") return "Microsoft sign-in";
  return NEEDS[e.auth] ?? e.auth;
}

export function searchCatalog(word?: string) {
  const w = word?.trim().toLowerCase();
  return CONNECTOR_CATALOG.filter((e) => !w || [e.id, e.name, e.category, e.description].some((x) => x.toLowerCase().includes(w)));
}

/** `connect <catalogue id>`: show the entry's steps, then ask only for what it needs. Saves nothing. */
export async function catalogWizard(io: PromptIO, db: Db, entry: CatalogEntry): Promise<ConnectionInput> {
  io.write(`\n${bold(entry.name)} ${dim(`${entry.maintainer === "vendor" ? "by the vendor" : "community-made"} · needs ${catalogNeeds(entry)}`)}\n${entry.description}\n`);
  if (entry.setup?.length) {
    io.write(`\n${bold("First")}\n`);
    entry.setup.forEach((step, i) => io.write(`  ${i + 1}. ${step}\n`));
  }
  if (entry.note) io.write(`\n${dim(`Note: ${entry.note}`)}\n`);
  io.write(dim(`Docs: ${entry.docs}\n\n`));

  const name = await askUniqueName(io, db, `Connection name [${entry.id}]: `, entry.id);
  const params: Record<string, string> = {};
  for (const p of entry.params ?? []) {
    const v = (await io.ask(`${p.label}${p.default ? ` [${p.default}]` : ""}: `)).trim();
    if (v) params[p.key] = v;
  }
  const ask = async (fields: CatalogField[] | undefined) => {
    const out: Record<string, string> = {};
    for (const f of fields ?? []) {
      if (f.help) io.write(dim(`  ${f.help}\n`));
      const q = `${f.label}${f.required ? "" : dim(" (optional, blank to skip)")}${f.secret ? dim(" (saved to .env.local)") : ""}: `;
      for (;;) {
        const v = (await io.ask(q)).trim();
        if (v || !f.required) { if (v) out[f.name] = v; break; }
        io.write("  This one is required.\n");
      }
    }
    return out;
  };
  const env = await ask(entry.env);
  const headers = await ask(entry.headers);
  let clientId: string | undefined, clientSecret: string | undefined;
  if (entry.oauth?.client === "own-app") {
    clientId = await askRequired(io, "Client ID: ");
    if (entry.oauth.clientSecret !== false) clientSecret = await askRequired(io, `Client secret ${dim("(saved to .env.local)")}: `);
  }
  return catalogConnection(entry, { name, params, env, headers, clientId, clientSecret });
}

/** Move literal secrets to .env.local, then store the connection. */
export function saveCatalogConnection(db: Db, input: ConnectionInput, envFile?: string) {
  if (connectionNameTaken(db, input.name)) throw new Error(`A connection called "${input.name}" already exists.`);
  const { input: safe, moved } = secureConnectionInput(input, envFile);
  return { connection: repo.createConnection(db, safe), moved };
}
