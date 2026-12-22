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

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { connectMcp } from "@/lib/mcp";
const hasBwrap = process.platform === "linux" && spawnSync("bwrap", ["--version"]).status === 0;

describe.runIf(hasBwrap)("sandboxed stdio server (bwrap)", () => {
  it("still_works_for_its_allowed_folder_but_cannot_write_elsewhere", async () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), "sandbox", ".t-"));
    const { client } = await connectMcp({
      name: "fs", transport: "stdio", env: {}, url: "", headers: {},
      command: process.execPath,
      args: [path.resolve("node_modules/@modelcontextprotocol/server-filesystem/dist/index.js"), "/"],
      sandbox: { enabled: true, network: false, writablePaths: [dir] },
    });
    try {
      const ok: any = await client.callTool({ name: "write_file", arguments: { path: path.join(dir, "a.txt"), content: "hi" } });
      expect(ok.isError).toBeFalsy();
      const bad: any = await client.callTool({ name: "write_file", arguments: { path: path.join(process.cwd(), "README.md"), content: "pwned" } });
      expect(bad.isError).toBe(true); // server allows "/", the sandbox does not
      expect(fs.readFileSync("README.md", "utf8")).not.toBe("pwned");
    } finally {
      await client.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("proxy settings for local servers", () => {
  it("passes_proxy_variables_and_nothing_else", async () => {
    const { proxyEnvironment } = await import("@/lib/mcp");
    expect(proxyEnvironment({ HTTPS_PROXY: "http://p:3128", no_proxy: "localhost", ANTHROPIC_API_KEY: "sk-x", PATH: "/bin" })).toEqual({ HTTPS_PROXY: "http://p:3128", no_proxy: "localhost" });
  });
});

describe("paths to Agent Builder's own files in server arguments", () => {
  it("finds_packages_beside_agent_builder_as_npx_installs_them", async () => {
    const { expandArgs, packageReadRoot } = await import("@/lib/mcp");
    const fsm = await import("node:fs"), osm = await import("node:os"), pm = await import("node:path");
    const root = fsm.mkdtempSync(pm.join(osm.tmpdir(), "npx-"));
    const pkg = pm.join(root, "node_modules", "agent-builder");
    const dep = pm.join(root, "node_modules", "@modelcontextprotocol", "server-filesystem");
    fsm.mkdirSync(pkg, { recursive: true });
    fsm.mkdirSync(dep, { recursive: true });
    fsm.writeFileSync(pm.join(dep, "package.json"), "{}");
    const home = fsm.mkdtempSync(pm.join(osm.tmpdir(), "home-"));
    expect(expandArgs(["${module:@modelcontextprotocol/server-filesystem}/dist/index.js", "${AGENT_BUILDER_PACKAGE}/scripts/x.ts", "./sandbox"], pkg, home))
      .toEqual([`${dep}/dist/index.js`, `${pkg}/scripts/x.ts`, "./sandbox"]);
    expect(expandArgs(["node_modules/@modelcontextprotocol/server-filesystem/dist/index.js"], pkg, home)).toEqual([pm.join(dep, "dist", "index.js")]);
    expect(() => expandArgs(["${module:not-installed}/x"], pkg, home)).toThrow(/not-installed/);
    expect(packageReadRoot(pkg)).toBe(root);
  });
});
