import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { Db } from "./db";
import { DATA_DIR } from "./db";
import * as repo from "./repo";
import { buildPlugin, readPlugin } from "./plugin";
import { defaultSkillsDir, readSkillMdRaw } from "./skills";
import { envFilePath, extractSecrets, upsertEnvFile } from "./secrets";
import type { ToolSetting } from "./types";

export const EXPORT_DIR = path.join(process.cwd(), "exports");

export function exportAgent(db: Db, agentId: string) {
  const agent = repo.getAgent(db, agentId);
  if (!agent) throw new Error("Agent not found.");
  return buildPlugin({ agent, connections: repo.listConnections(db), skillsDir: defaultSkillsDir(), outDir: EXPORT_DIR });
}

export interface ImportReport { agentId: string | null; skills: string[]; connections: string[]; notes: string[] }

/**
 * Install a plugin folder: copy its skills into skills/, add its MCP servers as connections
 * (literal secrets go to .env.local, as with any connection), and create the agent if the
 * plugin carries Agent Builder's extension. Nothing runs during import.
 */
export function importPlugin(db: Db, dir: string): ImportReport {
  const p = readPlugin(dir, path.join(DATA_DIR, "plugins"));
  const notes = [...p.problems];
  const skillsDir = defaultSkillsDir();

  const skills: string[] = [];
  for (const s of p.skills) {
    const target = path.join(skillsDir, s.name);
    if (fs.existsSync(target)) {
      const same = readSkillMdRaw(skillsDir, s.name) === fs.readFileSync(path.join(s.dir, "SKILL.md"), "utf8");
      notes.push(same ? `Skill "${s.name}" is already installed.` : `Skill "${s.name}" already exists with different content and was not replaced.`);
      if (same) skills.push(s.name);
      continue;
    }
    fs.cpSync(s.dir, target, { recursive: true, filter: (src) => !fs.lstatSync(src).isSymbolicLink() });
    skills.push(s.name);
  }

  const idByServer = new Map<string, string>();
  const connections: string[] = [];
  for (const s of p.servers) {
    const env = extractSecrets(s.connection.name, "env", s.connection.env);
    const headers = extractSecrets(s.connection.name, "header", s.connection.headers);
    const moved = [...env.moved, ...headers.moved];
    if (moved.length) {
      upsertEnvFile(envFilePath(), Object.fromEntries(moved.map((m) => [m.name, m.value])));
      notes.push(`Moved ${moved.map((m) => m.name).join(", ")} from "${s.name}" to .env.local.`);
    }
    const taken = new Set(repo.listConnections(db).map((x) => x.name.toLowerCase()));
    let name = s.connection.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${s.connection.name} ${n}`;
    if (name !== s.connection.name) notes.push(`A connection called "${s.connection.name}" already exists, so this one is "${name}".`);
    const c = repo.createConnection(db, { ...s.connection, name, env: env.values, headers: headers.values });
    idByServer.set(s.name, c.id);
    connections.push(c.name);
    if (c.transport === "stdio" && !c.sandbox.enabled) notes.push(`"${c.name}" runs ${c.command} as you. If you don't fully trust it, run: agent-builder sandbox "${c.name}" on`);
  }

  let agentId: string | null = null;
  if (p.agent) {
    const toolSettings: Record<string, ToolSetting> = {};
    for (const [k, v] of Object.entries(p.agent.toolSettingsByName)) {
      const i = k.indexOf(":");
      const id = idByServer.get(k.slice(0, i));
      if (id) toolSettings[`${id}:${k.slice(i + 1)}`] = v;
    }
    agentId = repo.createAgent(db, {
      name: p.agent.name, description: p.agent.description, systemPrompt: p.agent.systemPrompt,
      model: p.agent.model, maxSteps: p.agent.maxSteps, skills, connectionIds: [...idByServer.values()], toolSettings,
    }).id;
  } else {
    notes.push("This plugin has no agent settings (prompt, model). Its skills and connections were added; attach them to an agent to use them.");
  }
  return { agentId, skills, connections, notes };
}
