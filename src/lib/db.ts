import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { seedIfEmpty } from "./seed";
import { moveConnectionSecrets } from "./secrets";

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  system_prompt TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.7,
  max_steps INTEGER NOT NULL DEFAULT 10,
  skills TEXT NOT NULL DEFAULT '[]',          -- JSON array of skill names
  connection_ids TEXT NOT NULL DEFAULT '[]',  -- JSON array of connection ids
  tool_settings TEXT NOT NULL DEFAULT '{}',   -- JSON map "connId:tool" -> {enabled, requireApproval}
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  transport TEXT NOT NULL CHECK (transport IN ('stdio','http')),
  command TEXT NOT NULL DEFAULT '',
  args TEXT NOT NULL DEFAULT '[]',
  env TEXT NOT NULL DEFAULT '{}',      -- values may be \${VAR} references, never resolved secrets
  url TEXT NOT NULL DEFAULT '',
  headers TEXT NOT NULL DEFAULT '{}',
  tools TEXT NOT NULL DEFAULT '[]',    -- cached from last successful test
  last_tested_at TEXT,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  messages TEXT NOT NULL DEFAULT '[]', -- AI SDK UIMessage[]
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  conversation_id TEXT,
  model TEXT NOT NULL,
  status TEXT NOT NULL,
  steps INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS run_events_run ON run_events(run_id, id);

-- Results of the model capability probe (probe.ts), latest per model.
CREATE TABLE IF NOT EXISTS model_probes (
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  results TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  probed_at TEXT NOT NULL,
  PRIMARY KEY (provider, model_id)
);

-- Tool definitions the user accepted, per connection (see tool-pins.ts).
CREATE TABLE IF NOT EXISTS tool_pins (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  hash TEXT NOT NULL,
  definition TEXT NOT NULL,
  pinned_at TEXT NOT NULL,
  PRIMARY KEY (connection_id, tool_name)
);

-- Saved chats used as regression tests (replay.ts), and each replay of them.
CREATE TABLE IF NOT EXISTS test_cases (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  conversation_id TEXT,
  model TEXT NOT NULL,              -- "provider:modelId" that produced the recording
  recording TEXT NOT NULL,          -- TestCase JSON: turns, calls, finalText
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  skill_versions TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  test_case_id TEXT NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  result TEXT NOT NULL,             -- ReplayResult JSON
  skill_versions TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS test_runs_case ON test_runs(test_case_id, created_at);

-- Approve/deny decisions as an HMAC hash chain (approval-log.ts).
CREATE TABLE IF NOT EXISTS approval_log (
  seq INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  run_id TEXT,
  tool_name TEXT NOT NULL,
  input TEXT NOT NULL,
  approved INTEGER NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);

-- Hosts the server sent requests to (egress.ts).
CREATE TABLE IF NOT EXISTS egress (
  host TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Prices the user entered, in USD per million tokens, for cost estimates.
CREATE TABLE IF NOT EXISTS model_prices (
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  input_per_mtok REAL NOT NULL,
  output_per_mtok REAL NOT NULL,
  PRIMARY KEY (provider, model_id)
);
`;

export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export const DATA_DIR = path.join(process.cwd(), "data");

// One connection per server process; survives Next.js dev hot reloads.
const g = globalThis as unknown as { __agentBuilderDb?: Db };
export function getDb(): Db {
  if (!g.__agentBuilderDb) {
    g.__agentBuilderDb = openDb(path.join(DATA_DIR, "agent-builder.db"));
    seedIfEmpty(g.__agentBuilderDb);
    moveConnectionSecrets(g.__agentBuilderDb); // older installs may have stored literal tokens
  }
  return g.__agentBuilderDb;
}

/** Additive migrations for databases created by earlier versions. */
function migrate(db: Db) {
  const has = (table: string, col: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
  if (!has("connections", "sandbox")) {
    db.exec(`ALTER TABLE connections ADD COLUMN sandbox TEXT NOT NULL DEFAULT '{"enabled":false,"network":false,"writablePaths":[]}'`);
  }
  if (!has("connections", "oauth")) db.exec("ALTER TABLE connections ADD COLUMN oauth TEXT");
}
