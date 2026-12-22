import { describe, it, expect } from "vitest";
import { buildMcpTools, toolKey } from "@/lib/mcp-tools";
import type { Connection } from "@/lib/types";

const conn: Connection = {
  id: "c1", name: "My Files", transport: "stdio", command: "x", args: [], env: {}, url: "", headers: {},
  oauth: null, lastTestedAt: null, lastError: null, sandbox: { enabled: false, network: false, writablePaths: [] },
  tools: [
    { name: "read_file", inputSchema: { type: "object", properties: { path: { type: "string" } } }, annotations: { readOnlyHint: true } },
    { name: "write_file", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true } },
    { name: "mystery", inputSchema: { type: "object" } },
  ],
};

function fakeClient(result: any) {
  const calls: any[] = [];
  return { calls, callTool: async (req: any) => { calls.push(req); return result; } };
}

describe("buildMcpTools", () => {
  it("prefixes_tool_names_with_the_connection_and_marks_non_read_only_tools_for_approval", () => {
    const { tools, approvalRequired } = buildMcpTools([{ connection: conn, client: fakeClient({}) }], {});
    expect(Object.keys(tools).sort()).toEqual(["my_files__mystery", "my_files__read_file", "my_files__write_file"]);
    expect(approvalRequired.sort()).toEqual(["my_files__mystery", "my_files__write_file"]);
  });

  it("applies_per_agent_toggles_for_enabled_and_approval", () => {
    const { tools, approvalRequired } = buildMcpTools([{ connection: conn, client: fakeClient({}) }], {
      [toolKey("c1", "mystery")]: { enabled: false, requireApproval: true },
      [toolKey("c1", "read_file")]: { enabled: true, requireApproval: true },
    });
    expect(Object.keys(tools)).not.toContain("my_files__mystery");
    expect(approvalRequired.sort()).toEqual(["my_files__read_file", "my_files__write_file"]);
  });

  it("calls_the_mcp_server_and_returns_its_content", async () => {
    const client = fakeClient({ content: [{ type: "text", text: "hello" }] });
    const { tools } = buildMcpTools([{ connection: conn, client }], {});
    const out = await (tools.my_files__read_file as any).execute({ path: "a.txt" }, { toolCallId: "1", messages: [] });
    expect(client.calls[0]).toMatchObject({ name: "read_file", arguments: { path: "a.txt" } });
    expect(out).toEqual([{ type: "text", text: "hello" }]);
  });

  it("turns_an_mcp_isError_result_into_a_tool_error", async () => {
    const client = fakeClient({ isError: true, content: [{ type: "text", text: "Access denied" }] });
    const { tools } = buildMcpTools([{ connection: conn, client }], {});
    await expect((tools.my_files__read_file as any).execute({ path: "/etc" }, { toolCallId: "1", messages: [] })).rejects.toThrow("Access denied");
  });
});

describe("pictures in tool results", () => {
  const result = { content: [{ type: "text", text: "Checked." }, { type: "image", data: "QUJD", mimeType: "image/jpeg" }] };
  const run = async (images: boolean) => {
    const { tools } = buildMcpTools([{ connection: conn, client: fakeClient(result) }], {}, { images });
    const tool = tools.my_files__read_file as any;
    const output = await tool.execute({}, {});
    return { output, sent: await tool.toModelOutput({ output }) };
  };

  it("reach_the_model_as_files_when_its_provider_takes_them", async () => {
    const { sent } = await run(true);
    expect(sent.type).toBe("content");
    expect(sent.value).toEqual([{ type: "text", text: "Checked." }, { type: "file", mediaType: "image/jpeg", data: { type: "data", data: "QUJD" } }]);
  });

  it("are_replaced_by_a_note_otherwise_so_base64_never_fills_the_context", async () => {
    const { output, sent } = await run(false);
    expect(JSON.stringify([output, sent])).not.toContain("QUJD");
    expect(JSON.stringify(sent)).toContain("image left out");
  });
});
