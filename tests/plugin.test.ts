import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPlugin, readPlugin, PLUGIN_SCHEMA, MCP_SCHEMA, EXT } from "@/lib/plugin";
import { saveSkill } from "@/lib/skills";
import { DEFAULT_SANDBOX } from "@/lib/sandbox";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

function setup() {
  const skillsDir = tmp("skills-");
  saveSkill(skillsDir, { name: "summarize-webpage", description: "Summarize a page.", instructions: "Steps" });
  fs.mkdirSync(path.join(skillsDir, "summarize-webpage", "templates"));
  fs.writeFileSync(path.join(skillsDir, "summarize-webpage", "templates", "brief.md"), "# Brief");
  const agent = {
    id: "a1", name: "Page Summarizer!", description: "Reads pages", systemPrompt: "Be brief.",
    model: { provider: "ollama" as const, modelId: "qwen3", temperature: 0.3 }, maxSteps: 7,
    skills: ["summarize-webpage"], connectionIds: ["c1", "c2"],
    toolSettings: { "c1:write_file": { enabled: true, requireApproval: true } },
    createdAt: "", updatedAt: "",
  };
  const connections: import("@/lib/types").Connection[] = [
    { id: "c1", name: "filesystem", transport: "stdio" as const, command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "./sandbox"],
      env: { LOG: "1", TOKEN: "${AB_FILESYSTEM_ENV_TOKEN}" }, url: "", headers: {}, sandbox: { enabled: true, network: false, writablePaths: ["./sandbox"] },
      tools: [], oauth: null, lastTestedAt: null, lastError: null },
    { id: "c2", name: "Remote Docs", transport: "http" as const, command: "", args: [], env: {}, url: "https://docs.example.com/mcp",
      headers: { Authorization: "${AB_REMOTE_DOCS_HEADER_AUTHORIZATION}", "X-Team": "blue" }, sandbox: DEFAULT_SANDBOX,
      tools: [], oauth: null, lastTestedAt: null, lastError: null },
  ];
  return { skillsDir, agent, connections };
}

describe("plugin export", () => {
  it("writes_a_valid_manifest_skills_and_mcp_config_and_keeps_secrets_out", () => {
    const { skillsDir, agent, connections } = setup();
    const out = tmp("out-");
    const r = buildPlugin({ agent, connections, skillsDir, outDir: out });
    const root = r.dir;
    expect(path.basename(root)).toBe("page-summarizer");

    const manifest = JSON.parse(fs.readFileSync(path.join(root, "plugin.json"), "utf8"));
    expect(manifest).toMatchObject({ $schema: PLUGIN_SCHEMA, name: "page-summarizer", displayName: "Page Summarizer!", description: "Reads pages" });
    expect(manifest.extensions[EXT]).toMatchObject({
      systemPrompt: "Be brief.", maxSteps: 7, model: { provider: "ollama", modelId: "qwen3", temperature: 0.3 },
      toolSettings: { "filesystem:write_file": { enabled: true, requireApproval: true } },
    });
    expect(fs.readFileSync(path.join(root, "skills/summarize-webpage/templates/brief.md"), "utf8")).toBe("# Brief");

    const mcp = JSON.parse(fs.readFileSync(path.join(root, "mcp.json"), "utf8"));
    expect(mcp.$schema).toBe(MCP_SCHEMA);
    expect(mcp.mcpServers.filesystem).toMatchObject({ type: "stdio", command: "npx", env: { LOG: "1" } });
    expect(mcp.mcpServers.filesystem.extensions[EXT].sandbox).toMatchObject({ enabled: true });
    expect(mcp.mcpServers["remote-docs"]).toEqual({ type: "streamable-http", url: "https://docs.example.com/mcp", headers: { "X-Team": "blue" } });

    const all = fs.readFileSync(path.join(root, "mcp.json"), "utf8") + fs.readFileSync(path.join(root, "plugin.json"), "utf8");
    expect(all).not.toMatch(/AB_/);
    expect(r.warnings.join("\n")).toMatch(/TOKEN/);
    expect(r.warnings.join("\n")).toMatch(/Authorization/);
  });
});

describe("plugin import", () => {
  it("round_trips_an_exported_plugin", () => {
    const { skillsDir, agent, connections } = setup();
    const { dir } = buildPlugin({ agent, connections, skillsDir, outDir: tmp("out-") });
    const p = readPlugin(dir);
    expect(p.name).toBe("page-summarizer");
    expect(p.skills.map((s) => s.name)).toEqual(["summarize-webpage"]);
    expect(p.servers.map((s) => [s.name, s.connection.transport])).toEqual([["filesystem", "stdio"], ["remote-docs", "http"]]);
    expect(p.servers[0].connection.sandbox).toMatchObject({ enabled: true, network: false });
    expect(p.agent).toMatchObject({ name: "Page Summarizer!", systemPrompt: "Be brief.", maxSteps: 7, toolSettingsByName: { "filesystem:write_file": { requireApproval: true } } });
    expect(p.problems).toEqual([]);
  });

  it("reads_a_plain_third_party_plugin_and_expands_plugin_root", () => {
    const dir = tmp("plug-");
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify({ $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", name: "acme.tools", homepage: "x", oddField: 1 }));
    fs.writeFileSync(path.join(dir, "mcp.json"), JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
      mcpServers: {
        local: { type: "stdio", command: "node", args: ["${PLUGIN_ROOT}/server.js"] },
        bad: { type: "stdio", command: "node", env: { PLUGIN_ROOT: "/x" } },
        plain: { type: "streamable-http", url: "http://evil.example.com/mcp" },
      },
    }));
    fs.mkdirSync(path.join(dir, "skills/hello"), { recursive: true });
    fs.writeFileSync(path.join(dir, "skills/hello/SKILL.md"), "---\nname: hello\ndescription: Says hi\n---\nSay hi.");
    fs.mkdirSync(path.join(dir, "skills/broken"), { recursive: true });
    fs.writeFileSync(path.join(dir, "skills/broken/SKILL.md"), "no frontmatter");

    const p = readPlugin(dir);
    expect(p.name).toBe("acme.tools");
    expect(p.agent).toBeNull();
    expect(p.skills.map((s) => s.name)).toEqual(["hello"]);
    expect(p.servers.map((s) => s.name)).toEqual(["local"]);
    expect(p.servers[0].connection.args).toEqual([`${dir}/server.js`]);
    expect(p.problems.join("\n")).toMatch(/oddField/);
    expect(p.problems.join("\n")).toMatch(/broken/);
    expect(p.problems.join("\n")).toMatch(/bad.*PLUGIN_ROOT/);
    expect(p.problems.join("\n")).toMatch(/plain.*HTTPS/);
  });

  it("rejects_a_plugin_with_an_invalid_name_or_schema", () => {
    const dir = tmp("plug-");
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify({ $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json", name: "Bad--Name" }));
    expect(() => readPlugin(dir)).toThrow(/name/);
    fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify({ $schema: "https://example.com/other.json", name: "ok" }));
    expect(() => readPlugin(dir)).toThrow(/\$schema/);
    fs.rmSync(path.join(dir, "plugin.json"));
    expect(() => readPlugin(dir)).toThrow(/plugin\.json/);
  });
});
