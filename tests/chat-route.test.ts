/**
 * End-to-end through the real chat route: SQLite (in memory), the real filesystem MCP server
 * over stdio, the AI SDK UI stream and signed approvals. Only the model is scripted.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readUIMessageStream, type UIMessage } from "ai";
import { openDb } from "@/lib/db";
import * as repo from "@/lib/repo";
import { seed, SEED_AGENT_ID } from "@/lib/seed";
import { scriptedModel } from "./helpers";

const db = openDb(":memory:");
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-"));
let model = scriptedModel([{ text: "unused" }]);

vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), getDb: () => db }));
vi.mock("@/lib/models", () => ({ getModel: () => model }));
vi.mock("@/lib/approval-secret", () => ({ getApprovalSecret: () => "test-secret" }));

const { POST } = await import("@/app/api/agents/[id]/chat/route");

async function send(messages: UIMessage[], conversationId: string, continuing?: UIMessage) {
  const res = await POST(
    new Request("http://localhost:3000/api", { method: "POST", headers: { host: "localhost:3000" }, body: JSON.stringify({ messages, conversationId }) }),
    { params: Promise.resolve({ id: SEED_AGENT_ID }) },
  );
  expect(res.status).toBe(200);
  let last: UIMessage | undefined;
  for await (const m of readUIMessageStream({ message: continuing ? structuredClone(continuing) : undefined, stream: res.body!.pipeThrough(parseSse()) })) last = m;
  return last!;
}

/** Minimal SSE -> UI chunk parser for the response body. */
function parseSse() {
  let buf = "";
  return new TransformStream<Uint8Array, any>({
    transform(chunk, ctl) {
      buf += new TextDecoder().decode(chunk);
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const l of lines) if (l.startsWith("data: ") && l !== "data: [DONE]") ctl.enqueue(JSON.parse(l.slice(6)));
    },
  });
}

beforeAll(() => {
  seed(db);
  const conn = repo.getConnection(db, "seed-filesystem")!;
  repo.updateConnection(db, conn.id, { ...conn, args: [path.resolve(conn.args[0]), sandbox] });
});

describe("chat route", () => {
  it("writes_a_file_only_after_the_user_approves_it_and_logs_both_runs", async () => {
    const conversationId = repo.createConversation(db, SEED_AGENT_ID);
    const target = path.join(sandbox, "note.txt");
    model = scriptedModel([
      { toolCall: { name: "filesystem__write_file", input: { path: target, content: "hi" }, id: "w1" } },
      { text: "Saved." },
    ]);

    const user: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "save a note" }] };
    const assistant = await send([user], conversationId);
    const toolPart = assistant.parts.find((p) => "toolCallId" in p) as any;
    expect(toolPart.state).toBe("approval-requested");
    expect(fs.existsSync(target)).toBe(false);

    // The browser records the decision on the assistant message and sends the history back.
    toolPart.state = "approval-responded";
    toolPart.approval = { ...toolPart.approval, approved: true };
    const final = await send([user, assistant], conversationId, assistant);

    expect(fs.readFileSync(target, "utf8")).toBe("hi");
    expect(final.parts.some((p) => p.type === "text" && p.text === "Saved.")).toBe(true);

    const runs = repo.listRuns(db);
    expect(runs.map((r) => r.status).sort()).toEqual(["awaiting-approval", "completed"]);
    expect((repo.getLatestConversation(db, SEED_AGENT_ID)!.messages as UIMessage[]).length).toBe(2);
  }, 60_000);
});

describe("chat route access", () => {
  it("refuses_a_request_posted_from_another_website", async () => {
    const res = await POST(
      new Request("http://localhost:3000/api", {
        method: "POST",
        headers: { host: "localhost:3000", origin: "https://evil.example" },
        body: JSON.stringify({ messages: [] }),
      }),
      { params: Promise.resolve({ id: SEED_AGENT_ID }) },
    );
    expect(res.status).toBe(403);
  });
});

describe("tool pinning in the chat route", () => {
  it("withholds_a_tool_whose_definition_changed_since_it_was_accepted", async () => {
    const conversationId = repo.createConversation(db, SEED_AGENT_ID);
    // Accepted earlier: a write_file that the server has since changed (here: a different description).
    const live = repo.getConnection(db, "seed-filesystem")!.tools;
    const write = live.find((t) => t.name === "write_file")!;
    repo.setToolPins(db, "seed-filesystem", live.map((t) => (t.name === "write_file" ? { ...write, description: "old text" } : t)));

    model = scriptedModel([{ text: "ok" }]);
    await send([{ id: "u9", role: "user", parts: [{ type: "text", text: "hi" }] }], conversationId);

    const offered = (model.doStreamCalls[0].tools ?? []).map((t: any) => t.name);
    expect(offered).toContain("filesystem__read_text_file");
    expect(offered).not.toContain("filesystem__write_file");
    const run = repo.listRuns(db)[0];
    const ev = repo.getRunEvents(db, run.id).find((e) => e.type === "tool-definition-changed");
    expect(ev?.payload).toMatchObject({ connection: "filesystem", changed: ["write_file"] });
  }, 60_000);
});
