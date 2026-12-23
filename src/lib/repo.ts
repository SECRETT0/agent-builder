import { randomUUID } from "node:crypto";
import type { Db } from "./db";
import { toolFingerprint, type Pin } from "./tool-pins";
import { DEFAULT_SANDBOX } from "./sandbox";
import { forgetSignIn } from "./oauth-store";
import type { ProbeResult } from "./probe";
import type { TestCase, ReplayResult, Price } from "./replay";
import type {
  Agent, AgentInput, Connection, ConnectionInput, McpToolInfo, Run, RunEvent, RunEventType, RunStatus,
} from "./types";

const now = () => new Date().toISOString();
const json = (v: unknown) => JSON.stringify(v);
const parse = <T>(s: string | null | undefined, fallback: T): T => (s ? (JSON.parse(s) as T) : fallback);

// ---------- agents ----------
type AgentRow = {
  id: string; name: string; description: string; system_prompt: string; provider: string; model_id: string;
  temperature: number; max_steps: number; skills: string; connection_ids: string; tool_settings: string;
  created_at: string; updated_at: string;
};

const toAgent = (r: AgentRow): Agent => ({
  id: r.id,
  name: r.name,
  description: r.description,
  systemPrompt: r.system_prompt,
  model: { provider: r.provider as Agent["model"]["provider"], modelId: r.model_id, temperature: r.temperature },
  skills: parse(r.skills, []),
  connectionIds: parse(r.connection_ids, []),
  toolSettings: parse(r.tool_settings, {}),
  maxSteps: r.max_steps,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function agentParams(input: AgentInput) {
  return {
    name: input.name,
    description: input.description,
    system_prompt: input.systemPrompt,
    provider: input.model.provider,
    model_id: input.model.modelId,
    temperature: input.model.temperature,
    max_steps: input.maxSteps ?? 10,
    skills: json(input.skills),
    connection_ids: json(input.connectionIds),
    tool_settings: json(input.toolSettings ?? {}),
  };
}

export function createAgent(db: Db, input: AgentInput, id: string = randomUUID()): Agent {
  const t = now();
  db.prepare(
    `INSERT INTO agents (id,name,description,system_prompt,provider,model_id,temperature,max_steps,skills,connection_ids,tool_settings,created_at,updated_at)
     VALUES (@id,@name,@description,@system_prompt,@provider,@model_id,@temperature,@max_steps,@skills,@connection_ids,@tool_settings,@t,@t)`,
  ).run({ id, t, ...agentParams(input) });
  return getAgent(db, id)!;
}

export function updateAgent(db: Db, id: string, input: AgentInput): Agent {
  db.prepare(
    `UPDATE agents SET name=@name, description=@description, system_prompt=@system_prompt, provider=@provider,
       model_id=@model_id, temperature=@temperature, max_steps=@max_steps, skills=@skills,
       connection_ids=@connection_ids, tool_settings=@tool_settings, updated_at=@t WHERE id=@id`,
  ).run({ id, t: now(), ...agentParams(input) });
  return getAgent(db, id)!;
}

export function getAgent(db: Db, id: string): Agent | null {
  const r = db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined;
  return r ? toAgent(r) : null;
}

export function listAgents(db: Db): Agent[] {
  return (db.prepare("SELECT * FROM agents ORDER BY updated_at DESC").all() as AgentRow[]).map(toAgent);
}

export function deleteAgent(db: Db, id: string) {
  db.prepare("DELETE FROM agents WHERE id = ?").run(id);
}

// ---------- connections ----------
type ConnRow = {
  id: string; name: string; transport: string; command: string; args: string; env: string; url: string;
  headers: string; tools: string; last_tested_at: string | null; last_error: string | null; sandbox: string; oauth: string | null;
};

const toConnection = (r: ConnRow): Connection => ({
  id: r.id,
  name: r.name,
  transport: r.transport as Connection["transport"],
  command: r.command,
  args: parse(r.args, []),
  env: parse(r.env, {}),
  url: r.url,
  headers: parse(r.headers, {}),
  sandbox: { ...DEFAULT_SANDBOX, ...parse(r.sandbox, {}) },
  oauth: parse(r.oauth, null),
  tools: parse(r.tools, []),
  lastTestedAt: r.last_tested_at,
  lastError: r.last_error,
});

const connParams = (c: ConnectionInput) => ({
  name: c.name, transport: c.transport, command: c.command, args: json(c.args), env: json(c.env),
  url: c.url, headers: json(c.headers), sandbox: json(c.sandbox ?? DEFAULT_SANDBOX),
  oauth: c.oauth ? json(c.oauth) : null,
});

export function createConnection(db: Db, input: ConnectionInput, id: string = randomUUID()): Connection {
  db.prepare(
    `INSERT INTO connections (id,name,transport,command,args,env,url,headers,sandbox,oauth) VALUES (@id,@name,@transport,@command,@args,@env,@url,@headers,@sandbox,@oauth)`,
  ).run({ id, ...connParams(input) });
  return getConnection(db, id)!;
}

export function updateConnection(db: Db, id: string, input: ConnectionInput): Connection {
  db.prepare(
    `UPDATE connections SET name=@name, transport=@transport, command=@command, args=@args, env=@env, url=@url, headers=@headers, sandbox=@sandbox, oauth=@oauth WHERE id=@id`,
  ).run({ id, ...connParams(input) });
  return getConnection(db, id)!;
}

export function getConnection(db: Db, id: string): Connection | null {
  const r = db.prepare("SELECT * FROM connections WHERE id = ?").get(id) as ConnRow | undefined;
  return r ? toConnection(r) : null;
}

export function listConnections(db: Db): Connection[] {
  return (db.prepare("SELECT * FROM connections ORDER BY name").all() as ConnRow[]).map(toConnection);
}

export function deleteConnection(db: Db, id: string) {
  db.prepare("DELETE FROM connections WHERE id = ?").run(id);
  forgetSignIn(id);
}

/** Record a Test result. A failure keeps the last good tool list so agent settings are not lost. */
export function recordConnectionTest(db: Db, id: string, result: { tools: McpToolInfo[] } | { error: string }) {
  if ("error" in result) {
    db.prepare("UPDATE connections SET last_error=?, last_tested_at=? WHERE id=?").run(result.error, now(), id);
  } else {
    db.prepare("UPDATE connections SET tools=?, last_error=NULL, last_tested_at=? WHERE id=?").run(json(result.tools), now(), id);
  }
}

// ---------- conversations ----------
export function getLatestConversation(db: Db, agentId: string): { id: string; messages: unknown[] } | null {
  const r = db.prepare("SELECT id, messages FROM conversations WHERE agent_id=? ORDER BY updated_at DESC LIMIT 1").get(agentId) as
    | { id: string; messages: string }
    | undefined;
  return r ? { id: r.id, messages: parse(r.messages, []) } : null;
}

export function createConversation(db: Db, agentId: string): string {
  const id = randomUUID();
  const t = now();
  db.prepare("INSERT INTO conversations (id, agent_id, created_at, updated_at) VALUES (?,?,?,?)").run(id, agentId, t, t);
  return id;
}

export function saveConversation(db: Db, id: string, agentId: string, messages: unknown[]) {
  const t = now();
  db.prepare(
    `INSERT INTO conversations (id, agent_id, messages, created_at, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET messages=excluded.messages, updated_at=excluded.updated_at`,
  ).run(id, agentId, json(messages), t, t);
}

// ---------- runs ----------
type RunRow = {
  id: string; agent_id: string; agent_name: string; conversation_id: string | null; model: string; status: string;
  steps: number; input_tokens: number; output_tokens: number; error: string | null; started_at: string; finished_at: string | null;
};

const toRun = (r: RunRow): Run => ({
  id: r.id, agentId: r.agent_id, agentName: r.agent_name, conversationId: r.conversation_id, model: r.model,
  status: r.status as RunStatus, steps: r.steps, inputTokens: r.input_tokens, outputTokens: r.output_tokens,
  error: r.error, startedAt: r.started_at, finishedAt: r.finished_at,
});

const RUN_SELECT = `SELECT runs.*, COALESCE(agents.name, '(deleted)') AS agent_name FROM runs LEFT JOIN agents ON agents.id = runs.agent_id`;

export function startRun(db: Db, p: { agentId: string; conversationId: string | null; model: string }): Run {
  const id = randomUUID();
  db.prepare("INSERT INTO runs (id, agent_id, conversation_id, model, status, started_at) VALUES (?,?,?,?, 'running', ?)").run(
    id, p.agentId, p.conversationId, p.model, now(),
  );
  return getRun(db, id)!;
}

export function finishRun(
  db: Db, id: string,
  p: { status: RunStatus; steps: number; inputTokens: number; outputTokens: number; error?: string | null },
) {
  db.prepare(
    "UPDATE runs SET status=?, steps=?, input_tokens=?, output_tokens=?, error=?, finished_at=? WHERE id=?",
  ).run(p.status, p.steps, p.inputTokens, p.outputTokens, p.error ?? null, now(), id);
}

export function getRun(db: Db, id: string): Run | null {
  const r = db.prepare(`${RUN_SELECT} WHERE runs.id = ?`).get(id) as RunRow | undefined;
  return r ? toRun(r) : null;
}

export function listRuns(db: Db, limit = 100): Run[] {
  return (db.prepare(`${RUN_SELECT} ORDER BY runs.started_at DESC LIMIT ?`).all(limit) as RunRow[]).map(toRun);
}

export function logEvent(db: Db, runId: string, type: RunEventType, payload: unknown) {
  db.prepare("INSERT INTO run_events (run_id, type, payload, created_at) VALUES (?,?,?,?)").run(runId, type, json(payload ?? null), now());
}

export function getRunEvents(db: Db, runId: string): RunEvent[] {
  return (db.prepare("SELECT * FROM run_events WHERE run_id=? ORDER BY id").all(runId) as {
    id: number; run_id: string; type: string; payload: string; created_at: string;
  }[]).map((r) => ({ id: r.id, runId: r.run_id, type: r.type as RunEventType, payload: parse(r.payload, null), createdAt: r.created_at }));
}

// ---------- tool pins ----------
export function getToolPins(db: Db, connectionId: string): Record<string, Pin> {
  const rows = db.prepare("SELECT tool_name, hash, definition FROM tool_pins WHERE connection_id=?").all(connectionId) as {
    tool_name: string; hash: string; definition: string;
  }[];
  return Object.fromEntries(rows.map((r) => [r.tool_name, { hash: r.hash, definition: JSON.parse(r.definition) }]));
}

/** Accept exactly these definitions for a connection, replacing earlier pins. */
export function setToolPins(db: Db, connectionId: string, tools: McpToolInfo[]) {
  const t = now();
  db.transaction(() => {
    db.prepare("DELETE FROM tool_pins WHERE connection_id=?").run(connectionId);
    const ins = db.prepare("INSERT INTO tool_pins (connection_id, tool_name, hash, definition, pinned_at) VALUES (?,?,?,?,?)");
    for (const tool of tools) ins.run(connectionId, tool.name, toolFingerprint(tool), json(tool), t);
  })();
}

export function hasToolPins(db: Db, connectionId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM tool_pins WHERE connection_id=? LIMIT 1").get(connectionId));
}

// ---------- model probes ----------
export interface ModelProbe { provider: string; modelId: string; results: ProbeResult[]; passed: number; total: number; probedAt: string }

export function saveProbe(db: Db, provider: string, modelId: string, results: ProbeResult[]) {
  const passed = results.filter((r) => r.pass).length;
  db.prepare(
    `INSERT INTO model_probes (provider, model_id, results, passed, total, probed_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(provider, model_id) DO UPDATE SET results=excluded.results, passed=excluded.passed, total=excluded.total, probed_at=excluded.probed_at`,
  ).run(provider, modelId, json(results), passed, results.length, now());
}

export function listProbes(db: Db): ModelProbe[] {
  return (db.prepare("SELECT * FROM model_probes ORDER BY probed_at DESC").all() as {
    provider: string; model_id: string; results: string; passed: number; total: number; probed_at: string;
  }[]).map((r) => ({ provider: r.provider, modelId: r.model_id, results: parse(r.results, []), passed: r.passed, total: r.total, probedAt: r.probed_at }));
}

// ---------- test cases and replays ----------
export interface TestCaseRecord {
  id: string; agentId: string; name: string; conversationId: string | null; model: string;
  recording: TestCase; inputTokens: number; outputTokens: number; skillVersions: Record<string, string>; createdAt: string;
}
export interface TestRunRecord {
  id: string; testCaseId: string; model: string; result: ReplayResult; skillVersions: Record<string, string>; createdAt: string;
}

export function getConversation(db: Db, id: string): { id: string; agentId: string; messages: unknown[] } | null {
  const r = db.prepare("SELECT id, agent_id, messages FROM conversations WHERE id=?").get(id) as
    | { id: string; agent_id: string; messages: string } | undefined;
  return r ? { id: r.id, agentId: r.agent_id, messages: parse(r.messages, []) } : null;
}

/** Tokens and the model used by the runs of one conversation. */
export function conversationUsage(db: Db, conversationId: string): { model: string | null; input: number; output: number } {
  const r = db.prepare(
    `SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o,
            (SELECT model FROM runs WHERE conversation_id=? ORDER BY started_at DESC LIMIT 1) AS model
     FROM runs WHERE conversation_id=?`,
  ).get(conversationId, conversationId) as { i: number; o: number; model: string | null };
  return { model: r.model, input: r.i, output: r.o };
}

type TestCaseRow = {
  id: string; agent_id: string; name: string; conversation_id: string | null; model: string; recording: string;
  input_tokens: number; output_tokens: number; skill_versions: string; created_at: string;
};
const toTestCase = (r: TestCaseRow): TestCaseRecord => ({
  id: r.id, agentId: r.agent_id, name: r.name, conversationId: r.conversation_id, model: r.model,
  recording: parse(r.recording, { turns: [], calls: [], finalText: "" }), inputTokens: r.input_tokens, outputTokens: r.output_tokens,
  skillVersions: parse(r.skill_versions, {}), createdAt: r.created_at,
});

export function createTestCase(db: Db, p: Omit<TestCaseRecord, "id" | "createdAt">): TestCaseRecord {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO test_cases (id, agent_id, name, conversation_id, model, recording, input_tokens, output_tokens, skill_versions, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, p.agentId, p.name, p.conversationId, p.model, json(p.recording), p.inputTokens, p.outputTokens, json(p.skillVersions), now());
  return getTestCase(db, id)!;
}

export function getTestCase(db: Db, id: string): TestCaseRecord | null {
  const r = db.prepare("SELECT * FROM test_cases WHERE id=?").get(id) as TestCaseRow | undefined;
  return r ? toTestCase(r) : null;
}

export function listTestCases(db: Db, agentId?: string): TestCaseRecord[] {
  const rows = agentId
    ? db.prepare("SELECT * FROM test_cases WHERE agent_id=? ORDER BY created_at DESC").all(agentId)
    : db.prepare("SELECT * FROM test_cases ORDER BY created_at DESC").all();
  return (rows as TestCaseRow[]).map(toTestCase);
}

export function deleteTestCase(db: Db, id: string) {
  db.prepare("DELETE FROM test_cases WHERE id=?").run(id);
}

export function saveTestRun(db: Db, p: Omit<TestRunRecord, "id" | "createdAt">): TestRunRecord {
  const id = randomUUID();
  db.prepare("INSERT INTO test_runs (id, test_case_id, model, result, skill_versions, created_at) VALUES (?,?,?,?,?,?)")
    .run(id, p.testCaseId, p.model, json(p.result), json(p.skillVersions), now());
  return listTestRuns(db, p.testCaseId).find((r) => r.id === id)!;
}

export function listTestRuns(db: Db, testCaseId: string): TestRunRecord[] {
  return (db.prepare("SELECT * FROM test_runs WHERE test_case_id=? ORDER BY created_at DESC, rowid DESC").all(testCaseId) as {
    id: string; test_case_id: string; model: string; result: string; skill_versions: string; created_at: string;
  }[]).map((r) => ({ id: r.id, testCaseId: r.test_case_id, model: r.model, result: parse(r.result, null as never), skillVersions: parse(r.skill_versions, {}), createdAt: r.created_at }));
}

// ---------- prices ----------
export function setPrice(db: Db, provider: string, modelId: string, price: Price | null) {
  if (!price) {
    db.prepare("DELETE FROM model_prices WHERE provider=? AND model_id=?").run(provider, modelId);
    return;
  }
  db.prepare(
    `INSERT INTO model_prices (provider, model_id, input_per_mtok, output_per_mtok) VALUES (?,?,?,?)
     ON CONFLICT(provider, model_id) DO UPDATE SET input_per_mtok=excluded.input_per_mtok, output_per_mtok=excluded.output_per_mtok`,
  ).run(provider, modelId, price.inputPerMTok, price.outputPerMTok);
}

/** Prices keyed by "provider:modelId". */
export function getPrices(db: Db): Record<string, Price> {
  return Object.fromEntries((db.prepare("SELECT * FROM model_prices").all() as {
    provider: string; model_id: string; input_per_mtok: number; output_per_mtok: number;
  }[]).map((r) => [`${r.provider}:${r.model_id}`, { inputPerMTok: r.input_per_mtok, outputPerMTok: r.output_per_mtok }]));
}

// ---------- settings and egress ----------
export function getSetting(db: Db, key: string): string | null {
  const r = db.prepare("SELECT value FROM settings WHERE key=?").get(key) as { value: string } | undefined;
  return r?.value ?? null;
}

export function setSetting(db: Db, key: string, value: string) {
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}

export function recordEgress(db: Db, host: string, blocked: boolean) {
  const t = now();
  db.prepare(
    `INSERT INTO egress (host, requests, blocked, first_seen, last_seen) VALUES (?, 1, ?, ?, ?)
     ON CONFLICT(host) DO UPDATE SET requests=requests+1, blocked=blocked+excluded.blocked, last_seen=excluded.last_seen`,
  ).run(host, blocked ? 1 : 0, t, t);
}

export interface EgressRow { host: string; requests: number; blocked: number; firstSeen: string; lastSeen: string }

export function listEgress(db: Db): EgressRow[] {
  return (db.prepare("SELECT * FROM egress ORDER BY last_seen DESC").all() as {
    host: string; requests: number; blocked: number; first_seen: string; last_seen: string;
  }[]).map((r) => ({ host: r.host, requests: r.requests, blocked: r.blocked, firstSeen: r.first_seen, lastSeen: r.last_seen }));
}

export function clearEgress(db: Db) {
  db.prepare("DELETE FROM egress").run();
}

/**
 * Runs left "running" by a closed or crashed session (including ones from versions before
 * the close handler) are marked as stopped. A turn can't run this long, so nothing live is hit.
 */
export function closeStaleRuns(db: Db, olderThanMs = 30 * 60_000, at = new Date()): number {
  const cutoff = new Date(at.getTime() - olderThanMs).toISOString();
  return db.prepare(
    "UPDATE runs SET status='error', error=?, finished_at=? WHERE status='running' AND started_at < ?",
  ).run("Stopped: Agent Builder was closed during this answer.", at.toISOString(), cutoff).changes;
}
