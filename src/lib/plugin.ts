import fs from "node:fs";
import path from "node:path";
import { parseSkillMd } from "./skills";
import { DEFAULT_SANDBOX, type SandboxOptions } from "./sandbox";
import { isLoopbackUrl } from "./offline";
import type { Agent, Connection, ConnectionInput, ModelConfig, ToolSetting } from "./types";

/**
 * Agent Plugins (agent-plugins.org, AAIF) export and import. A plugin is a folder with
 * plugin.json, skills/<name>/SKILL.md and mcp.json. The spec has no place for an agent's
 * prompt, model or tool settings, so those go under our own namespace in `extensions`, which
 * other clients ignore. Secrets are never exported: ${VAR} references are dropped with a warning.
 */
export const SPEC_VERSION = "1.1.0";
export const PLUGIN_SCHEMA = `https://agent-plugins.org/schemas/${SPEC_VERSION}/plugin.schema.json`;
export const MCP_SCHEMA = `https://agent-plugins.org/schemas/${SPEC_VERSION}/mcp.schema.json`;
export const EXT = "io.github.secrett0.agent-builder";
const SUPPORTED = ["1.0.0", "1.1.0"];
const PLUGIN_FIELDS = new Set(["$schema", "name", "displayName", "version", "description", "author", "homepage", "repository", "license", "privacyPolicyUrl", "termsOfServiceUrl", "keywords", "extensions"]);

export function isValidPluginName(n: string): boolean {
  return /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/.test(n) && !n.includes("--") && !n.includes("..");
}

export function pluginSlug(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/-{2,}/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+|[-.]+$/g, "").slice(0, 64).replace(/[-.]+$/, "");
  return s || "agent";
}

const hasRef = (v: string) => /\$\{[^}]+\}/.test(v);
const noSymlinks = (src: string) => !fs.lstatSync(src).isSymbolicLink();

interface AgentExtension {
  systemPrompt: string;
  model: ModelConfig;
  maxSteps: number;
  /** Keyed "<server name in mcp.json>:<tool>". */
  toolSettings: Record<string, ToolSetting>;
}

export function buildPlugin(o: { agent: Agent; connections: Connection[]; skillsDir: string; outDir: string }): { dir: string; warnings: string[] } {
  const warnings: string[] = [];
  const name = pluginSlug(o.agent.name);
  const dir = path.join(o.outDir, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const serverName = new Map<string, string>();
  const mcpServers: Record<string, unknown> = {};
  for (const c of o.connections.filter((c) => o.agent.connectionIds.includes(c.id))) {
    let key = pluginSlug(c.name);
    while (mcpServers[key]) key = `${key}-2`;
    serverName.set(c.id, key);
    if (c.transport === "stdio") {
      const env = Object.fromEntries(Object.entries(c.env).filter(([k, v]) => {
        if (k === "PLUGIN_ROOT" || k === "PLUGIN_DATA") return false; // the installing client sets these
        if (hasRef(v)) warnings.push(`"${c.name}": left out env ${k}, which refers to a secret in .env.local. Whoever installs the plugin must set it.`);
        return !hasRef(v);
      }));
      if (/\s/.test(c.command)) warnings.push(`"${c.name}": the command "${c.command}" has spaces; the spec wants a single program name.`);
      if (c.args.some((a) => a.startsWith("./") || a.startsWith("../"))) {
        warnings.push(`"${c.name}": relative paths in its arguments (${c.args.filter((a) => a.startsWith(".")).join(", ")}) will resolve from the plugin folder, not from Agent Builder's.`);
      }
      mcpServers[key] = {
        type: "stdio", command: c.command, ...(c.args.length ? { args: c.args } : {}), ...(Object.keys(env).length ? { env } : {}),
        ...(c.sandbox.enabled ? { extensions: { [EXT]: { sandbox: c.sandbox } } } : {}),
      };
    } else {
      const headers = Object.fromEntries(Object.entries(c.headers).filter(([k, v]) => {
        if (hasRef(v)) warnings.push(`"${c.name}": left out header ${k}, which refers to a secret in .env.local.`);
        return !hasRef(v);
      }));
      if (!isLoopbackUrl(c.url) && !c.url.startsWith("https://")) warnings.push(`"${c.name}": ${c.url} is not HTTPS, so other clients will reject it.`);
      if (c.oauth) warnings.push(`"${c.name}": its sign-in is not exported. Whoever installs the plugin must sign in themselves${c.oauth.clientId ? ", with their own OAuth app" : ""}.`);
      mcpServers[key] = { type: "streamable-http", url: c.url, ...(Object.keys(headers).length ? { headers } : {}) };
    }
  }

  const toolSettings: Record<string, ToolSetting> = {};
  for (const [k, v] of Object.entries(o.agent.toolSettings)) {
    const i = k.indexOf(":");
    const server = serverName.get(k.slice(0, i));
    if (server) toolSettings[`${server}:${k.slice(i + 1)}`] = v;
  }
  const ext: AgentExtension = { systemPrompt: o.agent.systemPrompt, model: o.agent.model, maxSteps: o.agent.maxSteps, toolSettings };
  const manifest = {
    $schema: PLUGIN_SCHEMA, name, displayName: o.agent.name,
    ...(o.agent.description ? { description: o.agent.description } : {}),
    extensions: { [EXT]: ext },
  };
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
  if (Object.keys(mcpServers).length) fs.writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({ $schema: MCP_SCHEMA, mcpServers }, null, 2) + "\n");

  for (const s of o.agent.skills) {
    const src = path.join(o.skillsDir, s);
    if (!fs.existsSync(path.join(src, "SKILL.md"))) { warnings.push(`Skill "${s}" is missing on disk and was left out.`); continue; }
    fs.cpSync(src, path.join(dir, "skills", s), { recursive: true, filter: noSymlinks });
  }
  return { dir, warnings };
}

export interface ReadPlugin {
  name: string;
  displayName: string;
  description: string;
  root: string;
  skills: { name: string; dir: string }[];
  servers: { name: string; connection: ConnectionInput }[];
  agent: (AgentExtension & { name: string; description: string; toolSettingsByName: Record<string, ToolSetting> }) | null;
  problems: string[];
}

const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Parse and validate a plugin folder. Fatal manifest problems throw; anything else is reported. */
export function readPlugin(dir: string, dataDir?: string): ReadPlugin {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`There is no folder at ${abs}.`);
  const root = fs.realpathSync(abs);
  const problems: string[] = [];
  const manifestFile = path.join(root, "plugin.json");
  if (!fs.existsSync(manifestFile)) throw new Error(`No plugin.json in ${root}.`);
  let m: Record<string, unknown>;
  try { m = readJson(manifestFile); } catch (e) { throw new Error(`plugin.json is not valid JSON: ${(e as Error).message}`); }
  const version = SUPPORTED.find((v) => m.$schema === `https://agent-plugins.org/schemas/${v}/plugin.schema.json`);
  if (!version) throw new Error(`plugin.json has an unsupported $schema (${JSON.stringify(m.$schema)}). Supported: Agent Plugins ${SUPPORTED.join(", ")}.`);
  if (typeof m.name !== "string" || !isValidPluginName(m.name)) throw new Error(`plugin.json has an invalid name ${JSON.stringify(m.name)}: use 1-64 of a-z, 0-9, "-" and ".".`);
  for (const k of Object.keys(m)) if (!PLUGIN_FIELDS.has(k)) problems.push(`plugin.json: unknown field "${k}" ignored.`);
  const name = m.name;
  const pluginData = dataDir ? path.join(dataDir, name) : path.join(root, ".plugin-data");
  const expand = (s: string) => s.replaceAll("${PLUGIN_ROOT}", root).replaceAll("${PLUGIN_DATA}", pluginData);

  // Skills: immediate children of skills/ with a SKILL.md, valid per the Agent Skills rules we enforce.
  const skills: ReadPlugin["skills"] = [];
  const skillsRoot = path.join(root, "skills");
  if (fs.existsSync(skillsRoot) && fs.statSync(skillsRoot).isDirectory()) {
    for (const d of fs.readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const file = path.join(skillsRoot, d.name, "SKILL.md");
      if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) continue;
      try {
        const parsed = parseSkillMd(fs.readFileSync(file, "utf8"));
        if (parsed.name !== d.name) throw new Error(`name "${parsed.name}" does not match its folder`);
        skills.push({ name: parsed.name, dir: path.join(skillsRoot, d.name) });
      } catch (e) {
        problems.push(`Skill "${d.name}" skipped: ${(e as Error).message}`);
      }
    }
  }

  // MCP servers.
  const ext = ((m.extensions as Record<string, unknown> | undefined)?.[EXT] ?? null) as AgentExtension | null;
  const servers: ReadPlugin["servers"] = [];
  const mcpFile = path.join(root, "mcp.json");
  if (fs.existsSync(mcpFile)) {
    let cfg: { $schema?: unknown; mcpServers?: Record<string, Record<string, unknown>> } | null = null;
    try { cfg = readJson(mcpFile); } catch { problems.push("mcp.json is not valid JSON; no servers imported."); }
    if (cfg && cfg.$schema !== `https://agent-plugins.org/schemas/${version}/mcp.schema.json`) { problems.push("mcp.json $schema does not match plugin.json's version; no servers imported."); cfg = null; }
    if (cfg && (typeof cfg.mcpServers !== "object" || cfg.mcpServers === null)) { problems.push("mcp.json has no mcpServers object; no servers imported."); cfg = null; }
    for (const [sname, s] of Object.entries(cfg?.mcpServers ?? {})) {
      const bad = (why: string) => problems.push(`Server "${sname}" skipped: ${why}`);
      const strRecord = (v: unknown) => v === undefined || (typeof v === "object" && v !== null && Object.values(v).every((x) => typeof x === "string"));
      if (s.type === "stdio") {
        const allowed = new Set(["type", "command", "args", "env", "cwd", "extensions"]);
        const extra = Object.keys(s).find((k) => !allowed.has(k));
        if (extra) { bad(`unknown field "${extra}".`); continue; }
        if (typeof s.command !== "string" || !s.command || /\s/.test(s.command)) { bad("command must be a single program name."); continue; }
        if (s.args !== undefined && !(Array.isArray(s.args) && s.args.every((a) => typeof a === "string"))) { bad("args must be strings."); continue; }
        if (!strRecord(s.env)) { bad("env values must be strings."); continue; }
        const env = (s.env ?? {}) as Record<string, string>;
        if ("PLUGIN_ROOT" in env || "PLUGIN_DATA" in env) { bad("env must not set PLUGIN_ROOT or PLUGIN_DATA."); continue; }
        let command = s.command;
        if (command.startsWith("./")) {
          command = path.resolve(root, command);
          if (!command.startsWith(root + path.sep)) { bad("command points outside the plugin."); continue; }
        }
        if (s.cwd !== undefined) problems.push(`Server "${sname}": cwd is not supported here and was ignored; the server starts in Agent Builder's folder.`);
        const sandbox = ((s.extensions as Record<string, { sandbox?: SandboxOptions }> | undefined)?.[EXT]?.sandbox) ?? DEFAULT_SANDBOX;
        servers.push({
          name: sname,
          connection: {
            name: sname, transport: "stdio", command, args: ((s.args as string[]) ?? []).map(expand),
            env: { PLUGIN_ROOT: root, PLUGIN_DATA: pluginData, ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, expand(v)])) },
            url: "", headers: {}, sandbox,
          },
        });
      } else if (s.type === "streamable-http") {
        const allowed = new Set(["type", "url", "headers", "extensions"]);
        const extra = Object.keys(s).find((k) => !allowed.has(k));
        if (extra) { bad(`unknown field "${extra}".`); continue; }
        let url: URL;
        try { url = new URL(String(s.url)); } catch { bad("url is not an absolute URL."); continue; }
        if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash) { bad("url must be http(s) with no user info or fragment."); continue; }
        if (url.protocol === "http:" && !isLoopbackUrl(url.href)) { bad("remote servers must use HTTPS."); continue; }
        if (!strRecord(s.headers)) { bad("header values must be strings."); continue; }
        servers.push({ name: sname, connection: { name: sname, transport: "http", command: "", args: [], env: {}, url: url.href, headers: (s.headers ?? {}) as Record<string, string>, sandbox: DEFAULT_SANDBOX } });
      } else if (s.type === "sse") {
        bad("legacy HTTP+SSE is not supported.");
      } else {
        bad(`unknown type ${JSON.stringify(s.type)}.`);
      }
    }
  }

  const agent = ext && typeof ext.systemPrompt === "string" && ext.model
    ? { ...ext, name: typeof m.displayName === "string" ? m.displayName : name, description: typeof m.description === "string" ? m.description : "", toolSettingsByName: ext.toolSettings ?? {} }
    : null;
  return {
    name, displayName: typeof m.displayName === "string" ? m.displayName : name, description: typeof m.description === "string" ? m.description : "",
    root, skills, servers, agent, problems,
  };
}
