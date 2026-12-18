/**
 * Replay end to end: a saved conversation becomes a test case, then replays against the real
 * filesystem MCP server with a scripted model. Writes must never reach the disk.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { seed, SEED_AGENT_ID } from "@/lib/seed";
import { scriptedModel } from "./helpers";

const db = openDb(":memory:");
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "replay-sbx-"));
let model = scriptedModel([{ text: "unused" }]);

vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), getDb: () => db }));
vi.mock("@/lib/models", () => ({ getModel: () => model, ollamaBaseUrl: () => "http://localhost:11434/api", localProviderUrl: (p: string) => (p === "ollama" ? "http://localhost:11434/api" : null) }));

const { saveConversationAsTest, replayTestCase } = await import("@/lib/replay-service");

beforeAll(() => {
  seed(db);
  const conn = repo.getConnection(db, "seed-filesystem")!;
  repo.updateConnection(db, conn.id, { ...conn, args: [path.resolve(conn.args[0]), sandbox] });
});

describe("replay service", () => {
  it("saves_a_chat_as_a_test_and_replays_it_without_writing_to_disk", async () => {
    const saved = path.join(sandbox, "saved.txt");
    const other = path.join(sandbox, "other.txt");
    fs.writeFileSync(path.join(sandbox, "in.txt"), "hello");
    const conv = repo.createConversation(db, SEED_AGENT_ID);
    repo.saveConversation(db, conv, SEED_AGENT_ID, [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Copy in.txt to saved.txt" }] },
      { id: "a1", role: "assistant", parts: [
        { type: "dynamic-tool", toolName: "filesystem__write_file", toolCallId: "c1", state: "output-available", input: { path: saved, content: "hello" }, output: { content: [{ type: "text", text: "Successfully wrote" }] } },
        { type: "text", text: "Done." },
      ] },
    ]);
    const run = repo.startRun(db, { agentId: SEED_AGENT_ID, conversationId: conv, model: "ollama:qwen3" });
    repo.finishRun(db, run.id, { status: "completed", steps: 2, inputTokens: 100, outputTokens: 20 });

    const tc = saveConversationAsTest(db, conv);
    expect(tc).toMatchObject({ name: "Copy in.txt to saved.txt", model: "ollama:qwen3", inputTokens: 100 });
    expect(Object.keys(tc.skillVersions)).toEqual(["summarize-webpage"]);

    model = scriptedModel([
      { toolCall: { name: "filesystem__read_text_file", input: { path: path.join(sandbox, "in.txt") } } },
      { toolCall: { name: "filesystem__write_file", input: { path: saved, content: "hello" } } },
      { toolCall: { name: "filesystem__write_file", input: { path: other, content: "x" } } },
      { text: "Done again." },
    ]);
    const tr = await replayTestCase(db, tc.id, "ollama:other-model");

    expect(tr.result.error).toBeNull();
    expect(tr.result.text).toBe("Done again.");
    expect(tr.result.calls.map((c) => [c.toolName, c.source, c.outcome])).toEqual([
      ["filesystem__read_text_file", "live", "ok"],
      ["filesystem__write_file", "recorded", "ok"],
      ["filesystem__write_file", "blocked", "error"],
    ]);
    expect(fs.existsSync(saved)).toBe(false);
    expect(fs.existsSync(other)).toBe(false);
    expect(repo.listTestRuns(db, tc.id)).toHaveLength(1);
  });

  it("refuses_to_save_an_empty_conversation", () => {
    const conv = repo.createConversation(db, SEED_AGENT_ID);
    expect(() => saveConversationAsTest(db, conv)).toThrow(/no user message/i);
  });
});
