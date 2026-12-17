import { describe, it, expect } from "vitest";
import path from "node:path";
import { resolveEnvRefs, testConnection, defaultRequiresApproval } from "@/lib/mcp";

describe("resolveEnvRefs", () => {
  it("substitutes_env_references_without_storing_values", () => {
    expect(resolveEnvRefs({ TOKEN: "Bearer ${GH}" }, { GH: "abc" })).toEqual({ TOKEN: "Bearer abc" });
  });
  it("fails_clearly_on_a_missing_variable", () => {
    expect(() => resolveEnvRefs({ TOKEN: "${NOPE}" }, {})).toThrow(/NOPE.*\.env\.local/);
  });
});

describe("testConnection (real filesystem MCP server over stdio)", () => {
  const base = { name: "fs", transport: "stdio" as const, env: {}, url: "", headers: {} };

  it("lists_the_servers_tools_with_annotations", async () => {
    const tools = await testConnection({
      ...base,
      command: process.execPath,
      args: [path.resolve("node_modules/@modelcontextprotocol/server-filesystem/dist/index.js"), path.resolve("sandbox")],
    });
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.read_text_file ?? byName.read_file).toBeDefined();
    expect(defaultRequiresApproval(byName.write_file)).toBe(true);
    expect(defaultRequiresApproval(byName.list_directory)).toBe(false);
  }, 30_000);

  it("reports_a_clear_error_when_the_command_does_not_exist", async () => {
    await expect(testConnection({ ...base, command: "definitely-not-a-command-xyz", args: [] })).rejects.toThrow(/ENOENT|not found|closed/i);
  }, 30_000);
});
