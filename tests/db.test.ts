import { describe, it, expect, beforeEach } from "vitest";
import { openDb, type Db } from "@/lib/db";
import * as repo from "@/lib/repo";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
});

const agentInput = {
  name: "Researcher",
  description: "Reads pages",
  systemPrompt: "Be brief.",
  model: { provider: "anthropic" as const, modelId: "claude-sonnet-5-5", temperature: 0.3 },
  skills: ["summarize-webpage"],
  connectionIds: [],
};

describe("agents", () => {
  it("creates an agent with max steps defaulting to 10 and reads it back", () => {
    const created = repo.createAgent(db, agentInput);
    const loaded = repo.getAgent(db, created.id);
    expect(loaded).toMatchObject({ ...agentInput, maxSteps: 10, toolSettings: {} });
  });

  it("updates an agent and lists agents", () => {
    const a = repo.createAgent(db, agentInput);
    repo.updateAgent(db, a.id, { ...agentInput, name: "Renamed", maxSteps: 3 });
    expect(repo.listAgents(db).map((x) => [x.name, x.maxSteps])).toEqual([["Renamed", 3]]);
  });
});

describe("connections", () => {
  it("stores tools discovered by a test and the last error", () => {
    const c = repo.createConnection(db, {
      name: "fs", transport: "stdio", command: "node", args: ["x.js"], env: {}, url: "", headers: {},
    });
    repo.recordConnectionTest(db, c.id, { tools: [{ name: "read_file", inputSchema: { type: "object" } }] });
    expect(repo.getConnection(db, c.id)?.tools.map((t) => t.name)).toEqual(["read_file"]);
    repo.recordConnectionTest(db, c.id, { error: "spawn ENOENT" });
    const after = repo.getConnection(db, c.id)!;
    expect(after.lastError).toBe("spawn ENOENT");
    expect(after.tools.map((t) => t.name)).toEqual(["read_file"]); // keeps last good list
  });
});

describe("runs", () => {
  it("logs events and token usage for a run", () => {
    const a = repo.createAgent(db, agentInput);
    const run = repo.startRun(db, { agentId: a.id, conversationId: null, model: "anthropic:claude-sonnet-5-5" });
    repo.logEvent(db, run.id, "tool-call", { toolName: "load_skill" });
    repo.finishRun(db, run.id, { status: "completed", steps: 2, inputTokens: 100, outputTokens: 20 });
    const [listed] = repo.listRuns(db);
    expect(listed).toMatchObject({ status: "completed", steps: 2, inputTokens: 100, outputTokens: 20, agentName: "Researcher" });
    expect(repo.getRunEvents(db, run.id).map((e) => [e.type, e.payload])).toEqual([["tool-call", { toolName: "load_skill" }]]);
  });
});

import { seed, seedIfEmpty, SEED_AGENT_ID } from "@/lib/seed";
describe("seed", () => {
  it("creates_the_example_agent_wired_to_the_skill_and_filesystem_connection_once", () => {
    seedIfEmpty(db);
    seed(db); // idempotent
    const agent = repo.getAgent(db, SEED_AGENT_ID)!;
    expect(agent.skills).toEqual(["summarize-webpage"]);
    expect(repo.listConnections(db).map((c) => c.args.at(-1))).toEqual(["./sandbox"]);
    expect(repo.listAgents(db)).toHaveLength(1);
  });
  it("does_not_reseed_a_database_the_user_has_emptied_of_agents_but_not_connections", () => {
    repo.createConnection(db, { name: "x", transport: "http", command: "", args: [], env: {}, url: "http://x", headers: {} });
    seedIfEmpty(db);
    expect(repo.listAgents(db)).toHaveLength(0);
  });
});

describe("test cases and prices", () => {
  it("stores_a_test_case_with_its_replays_newest_first_and_deletes_them_with_the_agent", () => {
    const a = repo.createAgent(db, agentInput);
    const tc = repo.createTestCase(db, {
      agentId: a.id, name: "lists files", conversationId: null, model: "ollama:qwen3",
      recording: { turns: ["hi"], calls: [], finalText: "hello" }, inputTokens: 10, outputTokens: 5, skillVersions: { x: "abc" },
    });
    expect(repo.getTestCase(db, tc.id)).toMatchObject({ name: "lists files", recording: { turns: ["hi"] }, skillVersions: { x: "abc" } });
    const result = { calls: [], text: "t", usage: { input: 1, output: 1 }, steps: 1, error: null, events: [] };
    repo.saveTestRun(db, { testCaseId: tc.id, model: "ollama:a", result, skillVersions: {} });
    repo.saveTestRun(db, { testCaseId: tc.id, model: "ollama:b", result, skillVersions: {} });
    expect(repo.listTestRuns(db, tc.id).map((r) => r.model)).toEqual(["ollama:b", "ollama:a"]);
    repo.deleteAgent(db, a.id);
    expect(repo.listTestCases(db)).toEqual([]);
  });

  it("sums_a_conversations_run_tokens", () => {
    const a = repo.createAgent(db, agentInput);
    const conv = repo.createConversation(db, a.id);
    for (const n of [1, 2]) {
      const r = repo.startRun(db, { agentId: a.id, conversationId: conv, model: "ollama:qwen3" });
      repo.finishRun(db, r.id, { status: "completed", steps: 1, inputTokens: 10 * n, outputTokens: n });
    }
    expect(repo.conversationUsage(db, conv)).toEqual({ model: "ollama:qwen3", input: 30, output: 3 });
  });

  it("sets_and_clears_prices", () => {
    repo.setPrice(db, "anthropic", "m", { inputPerMTok: 3, outputPerMTok: 15 });
    expect(repo.getPrices(db)).toEqual({ "anthropic:m": { inputPerMTok: 3, outputPerMTok: 15 } });
    repo.setPrice(db, "anthropic", "m", null);
    expect(repo.getPrices(db)).toEqual({});
  });
});

describe("runs left running", () => {
  it("marks_old_running_runs_stopped_and_leaves_recent_ones", () => {
    const a = repo.createAgent(db, agentInput);
    const old = repo.startRun(db, { agentId: a.id, conversationId: null, model: "m" });
    db.prepare("UPDATE runs SET started_at=? WHERE id=?").run(new Date(Date.now() - 3 * 3600_000).toISOString(), old.id);
    const recent = repo.startRun(db, { agentId: a.id, conversationId: null, model: "m" });
    expect(repo.closeStaleRuns(db)).toBe(1);
    const runs = repo.listRuns(db);
    expect(runs.find((r) => r.id === old.id)!.status).toBe("error");
    expect(runs.find((r) => r.id === old.id)!.error).toMatch(/closed during this answer/);
    expect(runs.find((r) => r.id === recent.id)!.status).toBe("running");
  });
});
