import { describe, it, expect } from "vitest";
import { tool } from "ai";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAgentMcpServer } from "@/lib/agent-mcp-server";
import { scriptedModel, memoryLogger } from "./helpers";

async function connect(model: ReturnType<typeof scriptedModel>, writes: string[]) {
  const logger = memoryLogger();
  const server = createAgentMcpServer({
    agent: { name: "Page Summarizer", description: "Summarizes pages", systemPrompt: "s", maxSteps: 5, model: { temperature: 0 } },
    prepare: async () => ({
      model, skills: [], approvalRequired: ["write"], logger,
      tools: {
        read: tool({ description: "read", inputSchema: z.object({}), execute: async () => "page text" }),
        write: tool({ description: "write", inputSchema: z.object({ p: z.string() }), execute: async ({ p }) => { writes.push(p); return "ok"; } }),
      },
    }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  return { client, logger };
}

describe("agent as an MCP server", () => {
  it("lists_one_tool_named_after_the_agent_and_answers_through_the_agent_loop", async () => {
    const { client, logger } = await connect(scriptedModel([{ toolCall: { name: "read", input: {} } }, { text: "Summary: page text" }]), []);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["ask_page_summarizer"]);
    expect(tools[0].description).toContain("Summarizes pages");
    const r = await client.callTool({ name: "ask_page_summarizer", arguments: { message: "summarize" } });
    expect(r.isError).toBeFalsy();
    expect((r.content as { text: string }[])[0].text).toBe("Summary: page text");
    expect(logger.finished).toMatchObject({ status: "completed" });
  });

  it("never_runs_tools_that_need_approval", async () => {
    const writes: string[] = [];
    const model = scriptedModel([{ toolCall: { name: "write", input: { p: "x" } } }, { text: "Could not write." }]);
    const { client } = await connect(model, writes);
    const r = await client.callTool({ name: "ask_page_summarizer", arguments: { message: "write x" } });
    expect(writes).toEqual([]);
    expect((r.content as { text: string }[])[0].text).toBe("Could not write.");
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toMatch(/needs your approval/);
  });
});
