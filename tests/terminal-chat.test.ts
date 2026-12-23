/**
 * End to end in the terminal flow: SQLite (in memory), the real filesystem MCP server over
 * stdio, signed approvals answered y/n, then save-as-test and replay. Only the model is scripted.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelMessage } from "ai";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { seed, SEED_AGENT_ID } from "@/lib/seed";
import { chatTurn } from "@/lib/cli/chat-session";
import { assembleAgentTools } from "@/lib/agent-tools";
import { assertOfflineAllowed } from "@/lib/offline-service";
import { listApprovals, appendApproval, verifyApprovalLog } from "@/lib/approval-log";
import { scriptedModel, memoryLogger } from "./helpers";

const db = openDb(":memory:");
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "term-sbx-"));
let model = scriptedModel([{ text: "unused" }]);

vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), getDb: () => db }));
vi.mock("@/lib/models", () => ({
  getModel: () => model,
  ollamaBaseUrl: () => "http://localhost:11434/api",
  localProviderUrl: (p: string) => (p === "ollama" ? "http://localhost:11434/api" : null),
}));
const { saveHistoryAsTest, replayTestCase } = await import("@/lib/replay-service");

beforeAll(() => {
  seed(db);
  const conn = repo.getConnection(db, "seed-filesystem")!;
  repo.updateConnection(db, conn.id, { ...conn, args: [path.resolve("node_modules/@modelcontextprotocol/server-filesystem/dist/index.js"), sandbox] });
});

async function turn(text: string, answers: boolean[], history: ModelMessage[]) {
  const agent = repo.getAgent(db, SEED_AGENT_ID)!;
  const logger = memoryLogger();
  const kit = await assembleAgentTools(db, agent, logger);
  const out: string[] = [];
  const r = await chatTurn({
    model, agent, skills: kit.skills, tools: kit.tools, approvalRequired: kit.approvalRequired, approvalSecret: "s",
    newLogger: () => memoryLogger(), onDecision: (d) => appendApproval(db, "s", { runId: null, ...d }),
  }, history, text, { write: (s) => { out.push(s); }, confirm: async () => answers.shift() ?? false });
  return { r, out: out.join(""), kit, logger };
}

describe("terminal chat with the real filesystem server", () => {
  it("writes_only_after_approval_logs_the_decision_and_replays_without_writing", async () => {
    const target = path.join(sandbox, "note.txt");
    const history: ModelMessage[] = [];
    model = scriptedModel([{ toolCall: { name: "filesystem__write_file", input: { path: target, content: "hi" } } }, { text: "Saved." }]);
    const { r } = await turn("save a note", [true], history);
    expect(r.text).toBe("Saved.");
    expect(fs.readFileSync(target, "utf8")).toBe("hi");
    expect(listApprovals(db)).toMatchObject([{ toolName: "filesystem__write_file", approved: true }]);
    expect(verifyApprovalLog(db, "s").ok).toBe(true);

    // Save the conversation as a test, then replay it: the recorded write is not executed again.
    fs.rmSync(target);
    const tc = saveHistoryAsTest(db, { agentId: SEED_AGENT_ID, history, model: "ollama:qwen3", usage: r.usage });
    expect(tc.recording.calls).toMatchObject([{ toolName: "filesystem__write_file", outcome: "ok" }]);
    model = scriptedModel([
      { toolCall: { name: "filesystem__write_file", input: { path: target, content: "hi" } } },
      { toolCall: { name: "filesystem__write_file", input: { path: path.join(sandbox, "other.txt"), content: "x" } } },
      { text: "Done again." },
    ]);
    const tr = await replayTestCase(db, tc.id, "ollama:other");
    expect(tr.result.calls.map((c) => c.source)).toEqual(["recorded", "blocked"]);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.existsSync(path.join(sandbox, "other.txt"))).toBe(false);
  }, 60_000);

  it("does_not_write_when_the_user_says_no", async () => {
    const target = path.join(sandbox, "denied.txt");
    model = scriptedModel([{ toolCall: { name: "filesystem__write_file", input: { path: target, content: "x" } } }, { text: "Okay." }]);
    await turn("save", [false], []);
    expect(fs.existsSync(target)).toBe(false);
  }, 60_000);

  it("withholds_a_tool_whose_definition_changed_since_it_was_accepted", async () => {
    const live = repo.getConnection(db, "seed-filesystem")!.tools;
    const write = live.find((t) => t.name === "write_file")!;
    repo.setToolPins(db, "seed-filesystem", live.map((t) => (t.name === "write_file" ? { ...write, description: "old text" } : t)));
    model = scriptedModel([{ text: "ok" }]);
    const { kit, logger } = await turn("hi", [], []);
    expect(Object.keys(kit.tools)).toContain("filesystem__read_text_file");
    expect(Object.keys(kit.tools)).not.toContain("filesystem__write_file");
    expect(logger.events.find((e) => e.type === "tool-definition-changed")?.payload).toMatchObject({ changed: ["write_file"] });
    repo.setToolPins(db, "seed-filesystem", live);
  }, 60_000);

  it("refuses_a_cloud_model_in_offline_mode", () => {
    repo.setSetting(db, "offline", "1");
    try {
      const agent = repo.getAgent(db, SEED_AGENT_ID)!;
      expect(() => assertOfflineAllowed(db, { provider: agent.model.provider, connectionIds: agent.connectionIds })).toThrow(/Offline mode is on.*anthropic/s);
    } finally {
      repo.setSetting(db, "offline", "0");
    }
  });
});

describe("a connection that can't start", () => {
  it("is_left_out_with_a_note_instead_of_stopping_the_chat", async () => {
    const broken = repo.createConnection(db, { name: "broken", transport: "stdio", command: "definitely-not-a-program-xyz", args: [], env: {}, url: "", headers: {} });
    const agent = repo.getAgent(db, SEED_AGENT_ID)!;
    const withBroken = { ...agent, connectionIds: [...agent.connectionIds, broken.id] };
    const kit = await assembleAgentTools(db, withBroken, memoryLogger());
    expect(Object.keys(kit.tools)).toContain("filesystem__read_text_file");
    expect(kit.unavailable).toMatchObject([{ name: "broken" }]);
  }, 60_000);
});

describe("a long chat", () => {
  it("keeps_working_after_the_pool_closed_an_idle_server", async () => {
    const { sweepIdleClients } = await import("@/lib/mcp");
    const agent = repo.getAgent(db, SEED_AGENT_ID)!;
    const kit = await assembleAgentTools(db, agent, memoryLogger()); // assembled once, as the chat does
    const run = async (file: string) => {
      model = scriptedModel([{ toolCall: { name: "filesystem__write_file", input: { path: path.join(sandbox, file), content: file } } }, { text: "ok" }]);
      const out: string[] = [];
      const logger = memoryLogger();
      const r = await chatTurn({
        model, agent, skills: kit.skills, tools: kit.tools, approvalRequired: kit.approvalRequired, approvalSecret: "s", newLogger: () => logger,
      }, [], "write", { write: (s) => { out.push(s); }, confirm: async () => true });
      return { r, out: out.join(""), logger };
    };
    expect((await run("first.txt")).r.error).toBeNull();
    sweepIdleClients(Date.now() + 6 * 60_000); // as if the person waited 6 minutes
    await new Promise((r) => setTimeout(r, 200));
    const second = await run("second.txt");
    expect(second.out).not.toMatch(/not connected/i);
    expect(fs.readFileSync(path.join(sandbox, "second.txt"), "utf8")).toBe("second.txt");
  }, 30_000);
});
