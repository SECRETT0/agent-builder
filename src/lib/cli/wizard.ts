import type { Db } from "../db";
import * as repo from "../repo";
import { extractSecrets } from "../secrets";
import { DEFAULT_SANDBOX } from "../sandbox";
import { effectiveSetting, toolKey } from "../tool-policy";
import type { Agent, Connection, ModelConfig, ProviderId, ToolSetting } from "../types";

/** Short terminal prompts for creating an agent and adding an MCP connection. */
export interface PromptIO {
  write(s: string): void;
  ask(question: string): Promise<string>;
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
export async function editAgentWizard(io: PromptIO, agent: Agent, ctx: WizardContext): Promise<Agent> {
  const a = structuredClone(agent);
  for (;;) {
    io.write(`\n${bold(`Edit ${a.name}`)}\n`);
    list(io, [
      `Name ${dim(a.name)}`,
      `Model ${dim(`${a.model.provider}:${a.model.modelId}`)}`,
      `Skills ${dim(a.skills.join(", ") || "none")}`,
      `Instructions ${dim(a.systemPrompt.length > 60 ? `${a.systemPrompt.slice(0, 59)}…` : a.systemPrompt)}`,
      `Connections ${dim(a.connectionIds.map((id) => repo.getConnection(ctx.db, id)?.name ?? "missing").join(", ") || "none")}`,
      "Tool permissions",
      `Max steps per turn ${dim(String(a.maxSteps))}`,
    ]);
    io.write(`  ${dim("0.")} Save and finish\n`);
    const choice = (await io.ask("Change [0]: ")).trim() || "0";
    if (choice === "0") break;
    switch (choice) {
      case "1": a.name = await askRequired(io, "Name: "); break;
      case "2": a.model = await pickModel(io, ctx, a.model); break;
      case "3": {
        const cur = a.skills.map((n) => ctx.skills.findIndex((s) => s.name === n)).filter((i) => i >= 0);
        a.skills = (await pickMany(io, "Skills", ctx.skills, skillLabel, cur)).map((i) => ctx.skills[i].name);
        break;
      }
      case "4": a.systemPrompt = (await io.ask("Instructions (one line, blank to keep): ")).trim() || a.systemPrompt; break;
      case "5": {
        const conns = repo.listConnections(ctx.db);
        const cur = a.connectionIds.map((id) => conns.findIndex((c) => c.id === id)).filter((i) => i >= 0);
        a.connectionIds = (await pickMany(io, "Connections", conns, connLabel, cur)).map((i) => conns[i].id);
        break;
      }
      case "6": await editToolPermissions(io, a, ctx.db); break;
      case "7": {
        const n = Number((await io.ask(`Max steps [${a.maxSteps}]: `)).trim() || a.maxSteps);
        if (Number.isInteger(n) && n >= 1 && n <= 100) a.maxSteps = n; else io.write("  Enter a whole number from 1 to 100.\n");
        break;
      }
      default: io.write("  Enter a number from the list.\n");
    }
  }
  return repo.updateAgent(ctx.db, a.id, a);
}

const describeSetting = (s: ToolSetting) => (!s.enabled ? "off" : s.requireApproval ? "asks first" : "runs without asking");

async function editToolPermissions(io: PromptIO, a: Agent, db: Db) {
  for (;;) {
    const rows = a.connectionIds.flatMap((id) => {
      const c = repo.getConnection(db, id);
      return c ? c.tools.map((t) => ({ c, t })) : [];
    });
    if (!rows.length) { io.write(dim("  No tools known yet. Attach a connection and test it (npm run cli -- connect).\n")); return; }
    io.write(`\n${bold("Tool permissions")}\n`);
    list(io, rows.map(({ c, t }) => `${c.name}: ${t.name} ${dim(describeSetting(effectiveSetting(a.toolSettings, c.id, t)))}`));
    const pick = (await io.ask("Tool to change (blank to go back): ")).trim();
    if (!pick) return;
    const i = parseChoice(pick, rows.length);
    if (!i) { io.write("  Enter a number from the list.\n"); continue; }
    const { c, t } = rows[i[0]];
    io.write(`  ${dim("1.")} Runs without asking\n  ${dim("2.")} Asks first\n  ${dim("3.")} Off\n`);
    const mode = parseChoice(await io.ask("Setting: "), 3);
    if (!mode) continue;
    a.toolSettings = { ...a.toolSettings, [toolKey(c.id, t.name)]: [
      { enabled: true, requireApproval: false }, { enabled: true, requireApproval: true }, { enabled: false, requireApproval: true },
    ][mode[0]] };
  }
}

export async function connectWizard(io: PromptIO, ctx: { db: Db; saveSecrets: (vars: Record<string, string>) => void; sandboxAvailable: boolean }): Promise<Connection> {
  io.write(`\n${bold("New connection")} ${dim("(an MCP server)")}\n`);
  const name = await askRequired(io, "Name: ");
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
