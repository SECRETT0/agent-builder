import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { parseChoice, splitCommand, createAgentWizard, connectWizard, type PromptIO } from "@/lib/cli/wizard";

function scripted(answers: string[]) {
  const out: string[] = [];
  const io: PromptIO = {
    write: (s) => { out.push(s); },
    ask: async (q) => { out.push(q); const a = answers.shift(); if (a === undefined) throw new Error(`no answer for: ${q}`); return a; },
  };
  return { io, out };
}

describe("choices", () => {
  it("parses_numbers_ranges_all_and_blank", () => {
    expect(parseChoice("2", 3)).toEqual([1]);
    expect(parseChoice("1, 3", 3, true)).toEqual([0, 2]);
    expect(parseChoice("1-3", 4, true)).toEqual([0, 1, 2]);
    expect(parseChoice("all", 2, true)).toEqual([0, 1]);
    expect(parseChoice("", 2, true)).toEqual([]);
    expect(parseChoice("5", 3)).toBeNull();
    expect(parseChoice("1,2", 3)).toBeNull(); // single choice
    expect(parseChoice("x", 3)).toBeNull();
  });

  it("splits_a_command_line_respecting_quotes", () => {
    expect(splitCommand(`npx -y @modelcontextprotocol/server-filesystem "/my docs" './a b'`)).toEqual(["npx", "-y", "@modelcontextprotocol/server-filesystem", "/my docs", "./a b"]);
  });
});

const providers = [
  { id: "anthropic" as const, label: "Anthropic", envKey: "ANTHROPIC_API_KEY", models: ["claude-sonnet-5-5"], configured: false },
  { id: "ollama" as const, label: "Ollama (local)", envKey: null, models: ["llama3.2"], configured: true, local: true },
];

describe("create agent wizard", () => {
  it("creates_an_agent_from_short_answers", async () => {
    const db = openDb(":memory:");
    const conn = repo.createConnection(db, { name: "filesystem", transport: "stdio", command: "node", args: [], env: {}, url: "", headers: {} });
    const { io, out } = scripted(["Notes helper", "", "2", "1,3", "1", ""]);
    const agent = await createAgentWizard(io, {
      db, providers,
      skills: [{ name: "meeting-notes", description: "Notes" }, { name: "proofread", description: "Fix" }, { name: "todo-list", description: "Tasks" }],
      localModels: async () => ["qwen3:8b", "llama3.2"],
    });
    expect(agent).toMatchObject({
      name: "Notes helper",
      model: { provider: "ollama", modelId: "llama3.2" },
      skills: ["meeting-notes", "todo-list"],
      connectionIds: [conn.id],
    });
    expect(agent.systemPrompt.length).toBeGreaterThan(10);
    expect(out.join("")).toContain("qwen3:8b");
    expect(repo.getAgent(db, agent.id)).not.toBeNull();
  });

  it("asks_again_after_an_invalid_answer_and_accepts_a_typed_model_id", async () => {
    const db = openDb(":memory:");
    const { io, out } = scripted(["", "Typist", "9", "1", "my-custom-model", "Be terse."]);
    const agent = await createAgentWizard(io, { db, providers, skills: [], localModels: async () => [] });
    expect(agent.model).toMatchObject({ provider: "anthropic", modelId: "my-custom-model" });
    expect(agent.systemPrompt).toBe("Be terse.");
    expect(out.join("")).toMatch(/ANTHROPIC_API_KEY/);
  });
});

describe("connect wizard", () => {
  it("adds_a_stdio_server_and_moves_a_pasted_token_out_of_the_database", async () => {
    const db = openDb(":memory:");
    const moved: Record<string, string> = {};
    const { io } = scripted(["github", "1", "npx -y @modelcontextprotocol/server-github", "GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789", "", "n"]);
    const c = await connectWizard(io, { db, saveSecrets: (v) => Object.assign(moved, v), sandboxAvailable: true });
    expect(c).toMatchObject({ name: "github", transport: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] });
    expect(c.env.GITHUB_TOKEN).toMatch(/^\$\{AB_GITHUB_ENV_GITHUB_TOKEN\}$/);
    expect(Object.values(moved)).toEqual(["ghp_abcdefghijklmnopqrstuvwxyz0123456789"]);
    expect(JSON.stringify(repo.getConnection(db, c.id))).not.toContain("ghp_");
  });

  it("adds_an_http_server", async () => {
    const db = openDb(":memory:");
    const { io } = scripted(["docs", "2", "https://docs.example.com/mcp", ""]);
    const c = await connectWizard(io, { db, saveSecrets: () => {}, sandboxAvailable: false });
    expect(c).toMatchObject({ transport: "http", url: "https://docs.example.com/mcp", headers: {} });
  });
});

describe("connectors from the catalogue", () => {
  it("refuses_a_name_already_in_use", async () => {
    const db = openDb(":memory:");
    repo.createConnection(db, { name: "github", transport: "http", command: "", args: [], env: {}, url: "https://x.example/mcp", headers: {} });
    const { io, out } = scripted(["GitHub", "gh2", "2", "https://docs.example.com/mcp", ""]);
    const c = await connectWizard(io, { db, saveSecrets: () => {}, sandboxAvailable: false });
    expect(c.name).toBe("gh2");
    expect(out.join("")).toMatch(/already/);
  });

  it("asks_what_an_entry_needs_and_keeps_secrets_out_of_the_database", async () => {
    const { catalogWizard, saveCatalogConnection } = await import("@/lib/cli/wizard");
    const { findConnector } = await import("@/lib/connector-catalog");
    const db = openDb(":memory:");
    const entry = findConnector("github")!;
    const answers = ["", ...(entry.params ?? []).map(() => ""), ...[...(entry.env ?? []), ...(entry.headers ?? [])].map((f) => (f.secret ? "ghp_abcdefghijklmnopqrstuvwxyz0123456789" : ""))];
    const { io, out } = scripted(answers);
    const input = await catalogWizard(io, db, entry);
    expect(input.name).toBe("github");
    expect(out.join("")).toContain(entry.docs);
    const envFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cat-")), ".env.local");
    const { connection } = saveCatalogConnection(db, input, envFile);
    expect(JSON.stringify(repo.getConnection(db, connection.id))).not.toContain("ghp_");
    expect(fs.readFileSync(envFile, "utf8")).toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("asks_for_your_own_app_client_for_google", async () => {
    const { catalogWizard } = await import("@/lib/cli/wizard");
    const { findConnector } = await import("@/lib/connector-catalog");
    const db = openDb(":memory:");
    const { io, out } = scripted(["", "client-123", "secret-456"]);
    const input = await catalogWizard(io, db, findConnector("google-sheets")!);
    expect(input.oauth).toMatchObject({ clientId: "client-123", clientSecret: "secret-456" });
    expect(out.join("")).toMatch(/console\.cloud\.google\.com/);
  });
});

describe("plain edit commands", () => {
  function setupAgent() {
    const db = openDb(":memory:");
    const conn = repo.createConnection(db, { name: "filesystem", transport: "stdio", command: "node", args: [], env: {}, url: "", headers: {} });
    repo.recordConnectionTest(db, conn.id, { tools: [
      { name: "read_text_file", inputSchema: {}, annotations: { readOnlyHint: true } },
      { name: "write_file", inputSchema: {} },
    ] });
    const agent = repo.createAgent(db, { name: "A", description: "", systemPrompt: "old", model: { provider: "ollama", modelId: "llama3.2", temperature: 0.3 }, skills: ["proofread"], connectionIds: [] });
    return { db, conn, agent };
  }
  const skills = [{ name: "proofread", description: "" }, { name: "todo-list", description: "" }];

  it("parses_flags_and_positionals", async () => {
    const { parseArgs } = await import("@/lib/cli/wizard");
    expect(parseArgs(["edit", "My agent", "--model", "groq:openai/gpt-oss-120b", "--skills=a,b", "--yes"])).toEqual({
      positional: ["edit", "My agent"], flags: { model: "groq:openai/gpt-oss-120b", skills: "a,b", yes: true },
    });
  });

  it("applies_edits_and_rejects_unknown_skills_connections_and_providers", async () => {
    const { applyAgentEdits } = await import("@/lib/cli/wizard");
    const { db, conn, agent } = setupAgent();
    const saved = applyAgentEdits(db, agent, { model: "groq:openai/gpt-oss-120b", "add-skill": "todo-list", "remove-skill": "proofread", connections: "filesystem", instructions: "Be kind.", "max-steps": "4", temperature: "0" }, skills);
    expect(saved).toMatchObject({ systemPrompt: "Be kind.", maxSteps: 4, skills: ["todo-list"], connectionIds: [conn.id], model: { provider: "groq", modelId: "openai/gpt-oss-120b", temperature: 0 } });
    expect(() => applyAgentEdits(db, saved, { skills: "nope" }, skills)).toThrow(/nope/);
    expect(() => applyAgentEdits(db, saved, { connections: "gone" }, skills)).toThrow(/gone/);
    expect(() => applyAgentEdits(db, saved, { model: "acme:x" }, skills)).toThrow(/acme/);
    expect(() => applyAgentEdits(db, saved, { colour: "red" }, skills)).toThrow(/colour/);
  });

  it("sets_one_tool_permission", async () => {
    const { applyAgentEdits, setToolPermission } = await import("@/lib/cli/wizard");
    const { db, conn, agent } = setupAgent();
    const a = applyAgentEdits(db, agent, { connections: "filesystem" }, skills);
    const saved = setToolPermission(db, a, "filesystem/write_file", "off");
    expect(saved.toolSettings[`${conn.id}:write_file`]).toEqual({ enabled: false, requireApproval: true });
    expect(setToolPermission(db, saved, "write_file", "run").toolSettings[`${conn.id}:write_file`]).toEqual({ enabled: true, requireApproval: false });
    expect(() => setToolPermission(db, saved, "filesystem/nope", "ask")).toThrow(/nope/);
  });
});
