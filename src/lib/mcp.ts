import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Connection, McpToolInfo, OAuthSettings } from "./types";
import { isSignedIn } from "./oauth-store";
import { SignInRequiredError, StoredSignIn } from "./oauth-provider";
import { currentEnv } from "./secrets";
import { sandboxCommand, type SandboxOptions } from "./sandbox";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

function sandboxContext() {
  const cwd = process.cwd();
  const hideFiles = fs.readdirSync(cwd).filter((f) => f.startsWith(".env") && f !== ".env.example").map((f) => path.join(cwd, f));
  const data = path.join(cwd, "data");
  const pkg = packageDir();
  return { cwd, home: os.homedir(), execDir: path.dirname(process.execPath), packageDir: path.resolve(pkg) === path.resolve(cwd) ? undefined : packageReadRoot(pkg), hideFiles, hideDirs: fs.existsSync(data) ? [data] : [] };
}

/** Proofhand's own folder (code and bundled scripts), which may differ from the data folder. */
export const packageDir = () => process.env.AGENT_BUILDER_PACKAGE || process.cwd();

/**
 * Where an installed package is, found the way Node finds it (node_modules here, then in each
 * parent folder). Under `npx` dependencies sit beside Proofhand, not inside it.
 */
export function findModuleDir(name: string, from = packageDir()): string | null {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "node_modules", ...name.split("/"));
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    if (path.dirname(dir) === dir) return null;
  }
}

/** The folder a sandbox must let a server read so Proofhand's own files and dependencies load. */
export function packageReadRoot(pkg = packageDir()): string {
  const parts = path.resolve(pkg).split(path.sep);
  const i = parts.indexOf("node_modules");
  return i > 0 ? parts.slice(0, i).join(path.sep) || path.sep : path.resolve(pkg);
}

/**
 * Arguments of a local server may use ${AGENT_BUILDER_PACKAGE} (Proofhand's folder) and
 * ${module:name} (an installed package's folder). Older connections wrote node_modules/…
 * relative to the project folder; those still resolve after the data folder moved out.
 */
export function expandArgs(args: string[], pkg = packageDir(), cwd = process.cwd()): string[] {
  return args.map((a) => {
    let v = a.replaceAll("${AGENT_BUILDER_PACKAGE}", pkg).replace(/\$\{module:([@\w./-]+)\}/g, (whole, name: string) => {
      const dir = findModuleDir(name, pkg);
      if (!dir) throw new Error(`The package ${name} isn't installed. Reinstall Proofhand (npm install).`);
      return dir;
    });
    const legacy = /^(?:\.\/)?node_modules[\\/](.+)$/.exec(v);
    if (legacy && !fs.existsSync(path.resolve(cwd, v))) {
      const [scopeOrName, maybeName, ...rest] = legacy[1].split(/[\\/]/);
      const name = scopeOrName.startsWith("@") ? `${scopeOrName}/${maybeName}` : scopeOrName;
      const tail = scopeOrName.startsWith("@") ? rest : [maybeName, ...rest].filter(Boolean);
      const dir = findModuleDir(name, pkg);
      if (dir) v = path.join(dir, ...tail);
    }
    return v;
  });
}

export { defaultRequiresApproval } from "./tool-policy";

/** Replace ${VAR} with process.env.VAR. Unknown variables are an error so misconfigurations show up in Test. */
export function resolveEnvRefs(values: Record<string, string>, env: Record<string, string | undefined> = currentEnv()): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    out[k] = v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => {
      const val = env[name];
      if (val === undefined) throw new Error(`Environment variable ${name} (used by ${k}) is not set in .env.local`);
      return val;
    });
  }
  return out;
}

type ConnectionConfig = Pick<Connection, "name" | "transport" | "command" | "args" | "env" | "url" | "headers"> & {
  sandbox?: SandboxOptions;
  /** Needed for connections that sign in: tokens are stored under the connection's id. */
  id?: string;
  oauth?: OAuthSettings | null;
};

const CONNECT_TIMEOUT_MS = 20_000;
/** The first `npx` run downloads the server before it can answer. */
const NPX_TIMEOUT_MS = 90_000;

/**
 * The SDK's default environment leaves out proxy settings, so behind a proxy `npx` waits for
 * the registry forever and the server never starts. Pass those (and only those) through.
 */
const PROXY_VARS = ["HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "npm_config_registry", "npm_config_cafile", "npm_config_proxy", "npm_config_https_proxy"];
export function proxyEnvironment(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return Object.fromEntries(PROXY_VARS.flatMap((k) => (env[k] ? [[k, env[k]!]] : [])));
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Open a fresh MCP client. Caller owns it and must close it. */
export async function connectMcp(conn: ConnectionConfig): Promise<{ client: Client; stderr: () => string }> {
  const client = new Client({ name: "proofhand", version: "0.1.0" });
  let stderrBuf = "";

  let transport;
  if (conn.transport === "stdio") {
    if (!conn.command.trim()) throw new Error("A stdio connection needs a command");
    const { command, args } = conn.sandbox?.enabled
      ? sandboxCommand(process.platform, conn.command, expandArgs(conn.args), conn.sandbox, sandboxContext())
      : { command: conn.command, args: expandArgs(conn.args) };
    const stdio = new StdioClientTransport({
      command,
      args,
      env: { ...getDefaultEnvironment(), ...proxyEnvironment(), ...resolveEnvRefs(conn.env) },
      cwd: process.cwd(),
      stderr: "pipe",
    });
    stdio.stderr?.on("data", (d: Buffer) => {
      stderrBuf = (stderrBuf + d.toString()).slice(-4000);
    });
    transport = stdio;
  } else {
    let url: URL;
    try {
      url = new URL(conn.url);
    } catch {
      throw new Error(`"${conn.url}" is not a valid URL`);
    }
    let authProvider;
    if (conn.oauth) {
      if (!conn.id || !isSignedIn(conn.id, conn.url)) throw new SignInRequiredError(conn.name);
      authProvider = new StoredSignIn({ id: conn.id, name: conn.name, url: conn.url, oauth: conn.oauth });
    }
    transport = new StreamableHTTPClientTransport(url, {
      authProvider,
      requestInit: { headers: resolveEnvRefs(conn.headers) },
    });
  }

  try {
    await withTimeout(client.connect(transport), conn.transport === "stdio" && conn.command === "npx" ? NPX_TIMEOUT_MS : CONNECT_TIMEOUT_MS, `Connecting to "${conn.name}"`);
  } catch (e) {
    await client.close().catch(() => {});
    if (e instanceof SignInRequiredError) throw e;
    const detail = stderrBuf.trim() ? `\n\nServer stderr:\n${stderrBuf.trim()}` : "";
    throw new Error(`${(e as Error).message}${detail}`);
  }
  return { client, stderr: () => stderrBuf };
}

export async function listMcpTools(client: Client): Promise<McpToolInfo[]> {
  const tools: McpToolInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const t of page.tools) {
      tools.push({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as Record<string, unknown>,
        annotations: t.annotations,
      });
    }
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

/** Connect, list tools, disconnect. Used by `proofhand connect` and `proofhand test`. */
export async function testConnection(conn: ConnectionConfig): Promise<McpToolInfo[]> {
  const { client } = await connectMcp(conn);
  try {
    return await listMcpTools(client);
  } finally {
    await client.close().catch(() => {});
  }
}


// ---------- process-wide pool, so chat turns don't respawn servers ----------
type Pooled = { key: string; client: Client; lastUsed: number; inUse: number };
const g = globalThis as unknown as { __mcpPool?: Map<string, Pooled> };
const pool = (g.__mcpPool ??= new Map());
const IDLE_MS = Number(process.env.AGENT_BUILDER_MCP_IDLE_MS) || 5 * 60_000; // the variable is for tests

const configKey = (c: Connection) => JSON.stringify([c.transport, c.command, c.args, c.env, c.url, c.headers, c.sandbox, c.oauth]);

export async function getPooledClient(conn: Connection): Promise<Client> {
  const key = configKey(conn);
  const existing = pool.get(conn.id);
  if (existing && existing.key === key) {
    existing.lastUsed = Date.now();
    return existing.client;
  }
  if (existing) await existing.client.close().catch(() => {});
  const { client } = await connectMcp(conn);
  const entry: Pooled = { key, client, lastUsed: Date.now(), inUse: 0 };
  client.onclose = () => {
    if (pool.get(conn.id) === entry) pool.delete(conn.id);
  };
  pool.set(conn.id, entry);
  return client;
}

export async function dropPooledClient(connectionId: string) {
  const e = pool.get(connectionId);
  pool.delete(connectionId);
  await e?.client.close().catch(() => {});
}

const sweeper = setInterval(() => {
  for (const [id, e] of pool) if (e.inUse === 0 && Date.now() - e.lastUsed > IDLE_MS) void dropPooledClient(id);
}, Math.min(60_000, IDLE_MS));
sweeper.unref?.();

/** Run the idle check now (tests). */
export function sweepIdleClients(now = Date.now()) {
  for (const [id, e] of pool) if (e.inUse === 0 && now - e.lastUsed > IDLE_MS) void dropPooledClient(id);
}

const closedConnection = (e: unknown) => /not connected|connection closed|closed|EPIPE|ECONNRESET|socket hang up/i.test((e as Error)?.message ?? "");

/**
 * A tool caller for a connection that goes through the pool on every call, so a chat that
 * lasts longer than the idle timeout, or a server that was closed or crashed in between, gets
 * a live client. A call in progress keeps its client from being closed. Only a call that never
 * reached the server ("Not connected") is retried, once, so nothing can run twice.
 */
/**
 * Smooth over a fault models make often: asking the file server for both the first and the
 * last lines of a file, which it refuses. Keep the head, and say so in the result.
 */
export function fixHeadAndTail(req: { name: string; arguments?: Record<string, unknown> }): { req: typeof req; note: string | null } {
  const a = req.arguments;
  if (!a || !/(^|_)read(_text)?_file$/.test(req.name) || a.head == null || a.tail == null) return { req, note: null };
  const { tail, ...rest } = a;
  return { req: { ...req, arguments: rest }, note: `(Only the first ${a.head} lines are shown: head and tail can't be used together. Call again with tail: ${tail} for the last lines.)` };
}

function withNote(result: unknown, note: string | null): unknown {
  const r = result as { content?: { type: string; text?: string }[] };
  if (!note || !Array.isArray(r?.content)) return result;
  return { ...r, content: [{ type: "text", text: note }, ...r.content] };
}

export function pooledToolCaller(conn: Connection, o: { timeoutMs?: number } = {}) {
  return {
    async callTool(asked: { name: string; arguments?: Record<string, unknown> }): Promise<unknown> {
      const { req, note } = fixHeadAndTail(asked);
      for (let attempt = 0; ; attempt++) {
        const client = await getPooledClient(conn);
        const entry = pool.get(conn.id);
        if (entry) entry.inUse++;
        try {
          return withNote(await client.callTool(req, undefined, { timeout: o.timeoutMs ?? 10 * 60_000, resetTimeoutOnProgress: true }), note);
        } catch (e) {
          if (attempt === 0 && /not connected/i.test((e as Error)?.message ?? "")) { await dropPooledClient(conn.id); continue; }
          if (closedConnection(e)) await dropPooledClient(conn.id); // start afresh next time
          throw e;
        } finally {
          if (entry) { entry.inUse = Math.max(0, entry.inUse - 1); entry.lastUsed = Date.now(); }
        }
      }
    },
  };
}

/** Close every pooled client (used by the terminal app on exit so stdio servers stop). */
export async function closeAllPooledClients() {
  await Promise.all([...pool.keys()].map((id) => dropPooledClient(id)));
}
