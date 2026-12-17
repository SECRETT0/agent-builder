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
