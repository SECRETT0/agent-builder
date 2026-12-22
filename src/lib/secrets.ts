import fs from "node:fs";
import path from "node:path";

/**
 * Keep secrets out of the database. Connection env values and headers that look like
 * credentials are written to .env.local and replaced with ${VAR} references, so the DB
 * (and anything that copies it) never holds them. .env.local is plaintext too, with file
 * mode 600; this is the same place the provider API keys already live, not an OS keychain.
 */

const SECRET_NAME = /(token|secret|passw(or)?d|api[_-]?key|auth|bearer|credential|private[_-]?key|cookie|session|connection[_-]?string|database[_-]?url|\bdsn\b)/i;
const SECRET_VALUE = /^(Bearer\s+\S{8,}|Basic\s+\S{8,}|sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{6,}|github_pat_\S+|xox[abprs]-\S+|AKIA[0-9A-Z]{12,}|eyJ[A-Za-z0-9_-]{6,}\.\S+|[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@\S+)$/;
const ONLY_REFS = /^(\$\{[A-Za-z_][A-Za-z0-9_]*\}|\s)*$/;

export const envFilePath = () => path.join(process.cwd(), ".env.local");

const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");

export function looksSecret(key: string, value: string): boolean {
  if (!value || ONLY_REFS.test(value) || value.includes("${")) return false;
  return SECRET_NAME.test(key) || SECRET_VALUE.test(value.trim());
}

export function extractSecrets(connectionName: string, kind: "env" | "header", record: Record<string, string>) {
  const values: Record<string, string> = {};
  const moved: { name: string; value: string }[] = [];
  for (const [k, v] of Object.entries(record)) {
    if (looksSecret(k, v)) {
      const name = `AB_${slug(connectionName) || "MCP"}_${kind.toUpperCase()}_${slug(k)}`;
      moved.push({ name, value: v });
      values[k] = `\${${name}}`;
    } else {
      values[k] = v;
    }
  }
  return { values, moved };
}

const quote = (v: string) => (/^[^\s"'#\\]*$/.test(v) ? v : JSON.stringify(v));

function unquote(v: string) {
  const t = v.trim();
  if (t.startsWith('"') && t.endsWith('"')) {
    try { return JSON.parse(t) as string; } catch { return t.slice(1, -1); }
  }
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1);
  return t;
}

export function parseEnvFile(file: string): Record<string, string> {
  if (!fs.existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m) out[m[1]] = unquote(m[2]);
  }
  return out;
}

/** Set variables in an env file, replacing existing lines for those names and keeping everything else. */
export function upsertEnvFile(file: string, vars: Record<string, string>) {
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\n$/, "").split(/\r?\n/) : [];
  const pending = new Map(Object.entries(vars));
  const next = lines.map((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && pending.has(m[1])) {
      const v = pending.get(m[1])!;
      pending.delete(m[1]);
      return `${m[1]}=${quote(v)}`;
    }
    return line;
  });
  if (pending.size) {
    next.push("# Added by Agent Builder: secrets moved out of connection settings");
    for (const [k, v] of pending) next.push(`${k}=${quote(v)}`);
  }
  fs.writeFileSync(file, next.join("\n") + "\n", { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/** Current env for ${VAR} resolution: .env.local is re-read so moved secrets work without a restart. */
export function currentEnv(): Record<string, string | undefined> {
  return { ...process.env, ...parseEnvFile(envFilePath()) };
}

import type { Db } from "./db";
import type { ConnectionInput } from "./types";
import * as repo from "./repo";

/**
 * Write every literal credential in a connection (env, headers, OAuth client secret) to the
 * env file and return the connection with ${VAR} references instead. Call this before saving.
 */
export function secureConnectionInput<T extends ConnectionInput>(input: T, file: string = envFilePath()): { input: T; moved: string[] } {
  const env = extractSecrets(input.name, "env", input.env);
  const headers = extractSecrets(input.name, "header", input.headers);
  const moved = [...env.moved, ...headers.moved];
  let oauth = input.oauth;
  // Always a secret, whatever it looks like.
  if (oauth?.clientSecret && !ONLY_REFS.test(oauth.clientSecret)) {
    const name = `AB_${slug(input.name) || "MCP"}_OAUTH_CLIENT_SECRET`;
    moved.push({ name, value: oauth.clientSecret });
    oauth = { ...oauth, clientSecret: `\${${name}}` };
  }
  if (moved.length) upsertEnvFile(file, Object.fromEntries(moved.map((m) => [m.name, m.value])));
  return { input: { ...input, env: env.values, headers: headers.values, oauth }, moved: moved.map((m) => m.name) };
}

/** Move literal secrets in all stored connections to the env file. Returns the variable names written. */
export function moveConnectionSecrets(db: Db, file: string = envFilePath()): string[] {
  const names: string[] = [];
  for (const c of repo.listConnections(db)) {
    const { input, moved } = secureConnectionInput(c, file);
    if (!moved.length) continue;
    repo.updateConnection(db, c.id, input);
    names.push(...moved);
  }
  return names;
}
